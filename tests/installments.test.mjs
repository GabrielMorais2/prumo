import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("parcelamentos em PostgreSQL", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
  const owner = randomUUID();
  const outsider = randomUUID();
  await db.exec(`
    create role authenticated; create role anon;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon;
  `);
  for (const file of ["schema.sql", "migrations/202611260001_financial_core.sql", "migrations/202611260002_credit_cards.sql", "migrations/202611260003_installments.sql", "migrations/202611260004_unified_recurring.sql"]) {
    await db.exec(await readFile(new URL(`../supabase/${file}`, import.meta.url), "utf8"));
  }
  await rows("insert into auth.users values ($1),($2)", [owner, outsider]);
  const authenticate = async (id) => {
    await db.exec("reset role; set role authenticated");
    await rows("select set_config('request.jwt.claim.sub',$1,false)",[id]);
  };
  await authenticate(owner);
  const [{ id: account }] = await rows("update accounts set initial_balance=500 returning id");
  const [{ id: category }] = await rows("select id from categories where name='Compras'");
  const newCard = async () => (await rows(
    "insert into credit_cards(name,credit_limit,closing_day,due_day) values('Teste',3000,20,5) returning id",
  ))[0].id;
  const card = await newCard();
  const finance = (asOf, horizon) => rows("select accumulated,forecast from finance_balances($1,$2) where account_id=$3",[asOf,horizon,account]);
  const create = async (options = {}) => {
    const {
      id = randomUUID(), description = "Compra de teste", total = "1000.00", count = 3,
      date = "2024-12-19", first = null, next = 1, historical = null,
      method = "card", bank = method === "card" ? null : account,
      credit = method === "card" ? card : null,
    } = options;
    await rows("select installment_create($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'')",
      [id,description,total,count,date,first,next,historical,method,bank,credit,category]);
    return id;
  };
  const parts = (id) => rows(`select id,transaction_id,purchase_id,invoice_id,amount,remaining,status,
    due_on::text,competence::text from installment_schedule where plan_id=$1 order by number`,[id]);
  const manage = (plan, action, ids, date = null, discount = "0", amount = null, id = randomUUID()) =>
    rows("select installment_manage($1,$2,$3,$4,$5,$6,$7)",[id,plan,action,ids,date,discount,amount]);

  let primary;
  await t.test("R$ 1.000,00, fechamento, anos diferentes e repetição idempotente", async () => {
    const id = randomUUID();
    primary = await create({ id });
    const schedule = await parts(primary);
    assert.deepEqual(schedule.map((part) => part.amount),["333.34","333.33","333.33"]);
    assert.deepEqual(schedule.map((part) => part.competence),["2024-12-01","2025-01-01","2025-02-01"]);
    assert.deepEqual(schedule.map((part) => part.due_on),["2025-01-05","2025-02-05","2025-03-05"]);
    assert.deepEqual(await rows(`select to_char(due_on,'YYYY-MM') as month,sum(remaining::numeric)::text as committed
      from installment_schedule where plan_id=$1 group by 1 order by 1`,[primary]),[
      {month:"2025-01",committed:"333.34"},{month:"2025-02",committed:"333.33"},{month:"2025-03",committed:"333.33"},
    ]);
    await create({ id });
    await assert.rejects(create({ id, description:"Diferente" }), { code:"23505" });
    assert.equal((await parts(id)).length,3);
    const late = await create({ date:"2024-12-21", total:"20", count:2 });
    assert.deepEqual((await parts(late)).map((part) => part.competence),["2025-01-01","2025-02-01"]);
    const manual = await create({ date:"2024-12-21",first:"2025-04-01",total:"10",count:2 });
    assert.equal((await parts(manual))[0].competence,"2025-04-01");
    assert.equal((await rows("select used from credit_card_totals where card_id=$1",[card]))[0].used,"1030.00");
    assert.equal((await finance("2025-04-01","2025-04-30"))[0].accumulated,"500.00");
  });

  await t.test("parcelamento iniciado e boleto com centavos, fevereiro e previsão", async () => {
    const historical = await create({ method:"boleto",date:"2024-10-31",first:"2025-01-31",count:12,next:5,total:"2400",historical:"790" });
    const schedule = await parts(historical);
    assert.deepEqual(schedule.slice(0,4).map((part) => part.status),Array(4).fill("historical"));
    assert.ok(schedule.slice(0,4).every((part) => part.transaction_id === null));
    assert.deepEqual(schedule.slice(4,7).map((part) => part.due_on),["2025-01-31","2025-02-28","2025-03-31"]);
    assert.equal((await rows("select historical_paid::text from installment_plans where id=$1",[historical]))[0].historical_paid,"790.00");
    assert.deepEqual((await finance("2025-01-01","2025-02-28"))[0],{ accumulated:"500.00",forecast:"100.00" });
    await manage(historical,"pay",[schedule[4].id],"2025-01-31");
    assert.deepEqual((await finance("2025-02-01","2025-02-28"))[0],{ accumulated:"300.00",forecast:"100.00" });
    assert.equal((await rows("select sum(amount::numeric)::text total,count(*)::int count from financial_entries where installment_plan_id=$1",[historical]))[0].count,8);
    assert.deepEqual(await rows("update transactions set amount=1 where id=$1 returning id",[schedule[5].transaction_id]),[]);
    await manage(historical,"cancel",[schedule[5].id]);
    assert.deepEqual((await finance("2025-02-01","2025-02-28"))[0],{ accumulated:"300.00",forecast:"300.00" });
    assert.equal((await parts(historical))[5].status,"cancelled");
    await manage(historical,"cancel_plan",[]);
    assert.equal((await parts(historical))[4].status,"paid");
    assert.ok((await parts(historical)).slice(5).every((part) => part.status==="cancelled"));
  });

  await t.test("baixa por fatura libera limite e não duplica a despesa", async () => {
    const schedule = await parts(primary);
    await rows("select credit_pay_invoice($1,$2,$3,333.34,'2025-01-05')",[randomUUID(),schedule[0].invoice_id,account]);
    assert.equal((await parts(primary))[0].status,"paid");
    assert.equal((await rows("select used from credit_card_totals where card_id=$1",[card]))[0].used,"696.66");
    assert.equal((await rows("select sum(amount::numeric)::text total from financial_entries where installment_plan_id=$1 and kind='expense'",[primary]))[0].total,"1000.00");
    await assert.rejects(manage(primary,"cancel",[schedule[0].id]),{code:"22023"});
    await manage(primary,"cancel",[schedule[1].id]);
    assert.equal((await parts(primary))[1].remaining,"0");
    assert.equal((await rows("select used from credit_card_totals where card_id=$1",[card]))[0].used,"363.33");
  });

  await t.test("antecipação com desconto em boleto e cartão, com histórico", async () => {
    const [{ today, next_month }] = await rows(`select current_date::text today,
      (date_trunc('month',current_date::timestamp)+interval '3 months')::date::text next_month`);
    const bank = await create({ method:"pix",date:today,first:next_month,total:"90",count:2 });
    const bankParts = await parts(bank);
    const event = randomUUID();
    await manage(bank,"advance",bankParts.map((part)=>part.id),today,"10.01",null,event);
    await manage(bank,"advance",bankParts.map((part)=>part.id),today,"10.01",null,event);
    assert.deepEqual((await parts(bank)).map((part)=>[part.amount,part.status]),[["39.99","paid"],["40.00","paid"]]);
    assert.equal((await rows("select count(*)::int count from installment_events where plan_id=$1",[bank]))[0].count,1);

    const advanceCard = await newCard();
    const plan = await create({ date:today,first:next_month,total:"90",count:2,credit:advanceCard });
    const [head,last] = await parts(plan);
    await manage(plan,"edit",[head.id],next_month,"0","41");
    await manage(plan,"advance",[last.id],today,"5.50");
    const updated = (await parts(plan))[1];
    assert.equal(updated.amount,"39.50");
    assert.ok(updated.competence<last.competence);
    assert.equal((await rows("select used from credit_card_totals where card_id=$1",[advanceCard]))[0].used,"80.50");
    assert.ok(["pending","overdue"].includes(updated.status));
    await rows("select credit_refund_purchase($1,$2,10,$3)",[randomUUID(),updated.purchase_id,today]);
    assert.equal((await parts(plan))[1].remaining,"29.50");
  });

  await t.test("falha em parcela posterior reverte plano, lançamentos e faturas", async () => {
    const blocked = await newCard();
    await rows("select credit_record_purchase($1,$2,'Compra anterior',20,'2025-03-03',null,null)",[randomUUID(),blocked]);
    const [{ id: invoice }] = await rows("select id from credit_invoices where card_id=$1",[blocked]);
    await rows("select credit_pay_invoice($1,$2,$3,20,'2025-03-20')",[randomUUID(),invoice,account]);
    const id = randomUUID();
    await assert.rejects(create({ id,date:"2025-02-08",credit:blocked,count:3 }),{code:"22023"});
    assert.deepEqual(await parts(id),[]);
    assert.deepEqual(await rows("select id from installment_plans where id=$1",[id]),[]);
    assert.equal((await rows("select count(*)::int count from credit_invoices where card_id=$1",[blocked]))[0].count,1);
    assert.equal((await rows("select count(*)::int count from credit_purchases where card_id=$1",[blocked]))[0].count,1);
  });

  await t.test("cancelamento preserva a baixa parcial e edição geral preserva a descrição liquidada", async () => {
    const credit = await newCard();
    const plan = await create({ credit, date:"2025-07-11", total:"90", count:2 });
    const [first, second] = await parts(plan);
    await rows("select credit_pay_invoice($1,$2,$3,10,'2025-07-15')",[randomUUID(),first.invoice_id,account]);
    await manage(plan,"cancel",[first.id]);
    const [current] = await parts(plan);
    assert.equal(current.status,"cancelled");
    assert.equal(current.amount,"10.00");
    assert.equal(current.remaining,"0");
    const [{ payments, remaining }] = await rows("select payments,remaining from credit_invoice_statements where id=$1",[first.invoice_id]);
    assert.equal(payments,"10.00");
    assert.equal(Number(remaining),0);
    const updateId = randomUUID();
    await rows("select installment_update($1,$2,'Descrição nova',$3,'observação')",[updateId,plan,category]);
    await rows("select installment_update($1,$2,'Descrição nova',$3,'observação')",[updateId,plan,category]);
    assert.equal((await rows("select description from financial_entries where id=$1",[first.purchase_id]))[0].description,"Compra de teste (1/2)");
    assert.equal((await rows("select description from financial_entries where id=$1",[second.purchase_id]))[0].description,"Descrição nova (2/2)");
  });

  await t.test("RLS e propriedade bloqueiam leitura, escrita e vínculos cruzados", async () => {
    const [owned] = await parts(primary);
    await assert.rejects(rows("delete from installment_parts where id=$1",[owned.id]),{code:"42501"});
    await authenticate(outsider);
    assert.deepEqual(await parts(primary),[]);
    assert.deepEqual(await rows("select id from installment_plans"),[]);
    assert.deepEqual(await rows("select id from installment_events"),[]);
    await assert.rejects(manage(primary,"cancel",[owned.id]),{code:"42501"});
    await assert.rejects(create({credit:card}),{code:"22023"});
    const foreignBank = (await rows("select id from accounts"))[0].id;
    await authenticate(owner);
    await assert.rejects(create({method:"boleto",bank:foreignBank,first:"2025-01-31"}),{code:"42501"});
    await db.exec("reset role; set role anon");
    await assert.rejects(rows("select id from installment_plans"),{code:"42501"});
  });
});
