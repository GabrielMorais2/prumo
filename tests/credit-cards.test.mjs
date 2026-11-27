import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("núcleo de cartões e faturas em PostgreSQL", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
  const authenticate = async (user) => {
    await db.exec("reset role; set role authenticated");
    await rows("select set_config('request.jwt.claim.sub', $1, false)", [user]);
  };
  const owner = randomUUID();
  const other = randomUUID();
  await db.exec(`
    create role authenticated;
    create role anon;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon;
  `);
  for (const file of ["schema.sql", "migrations/202611260001_financial_core.sql", "migrations/202611260002_credit_cards.sql", "migrations/202611260003_installments.sql", "migrations/202611260004_unified_recurring.sql"]) {
    await db.exec(await readFile(new URL(`../supabase/${file}`, import.meta.url), "utf8"));
  }
  await rows("insert into auth.users values ($1), ($2)", [owner, other]);
  const [{ id: foreignAccount }] = await rows("select id from accounts where user_id=$1", [other]);
  const [{ id: foreignCategory }] = await rows("select id from categories where user_id=$1 and name='Compras'", [other]);
  await authenticate(owner);
  const [{ id: account }] = await rows("update accounts set initial_balance=500 returning id");
  const [{ id: category }] = await rows("select id from categories where name='Compras'");
  const createCard = async (name, close, due) => (await rows(
    "insert into credit_cards(name, credit_limit, closing_day, due_day) values ($1, 500, $2, $3) returning id",
    [name, close, due],
  ))[0].id;
  const card = await createCard("Principal", 20, 5);
  const purchase = async (cardId, date, amount, options = {}) => {
    const { id = randomUUID(), name = "Compra", categoryId = category, cycle = null } = options;
    await rows("select credit_record_purchase($1,$2,$3,$4,$5,$6,$7)", [id, cardId, name, amount, date, categoryId, cycle]);
    return id;
  };
  const invoice = async (id) => (await rows(`
    select s.id, s.cycle_month::text, s.closes_on::text, s.due_on::text, s.purchases, s.refunds, s.payments,
           s.remaining, s.carry_credit, s.status
    from credit_purchases p join credit_invoice_statements s on s.id=p.invoice_id where p.id=$1
  `, [id]))[0];
  const balance = async () => (await rows(
    "select accumulated from finance_balances('2025-12-31','2025-12-31') where account_id=$1",
    [account],
  ))[0].accumulated;
  const cardLimit = async () => (await rows("select used, available, net_credit from credit_card_totals where card_id=$1", [card]))[0];

  await t.test("fechamento inclusivo, virada de ano, ano bissexto e snapshot", async () => {
    const december = await purchase(card, "2024-12-20", "0.11");
    const january = await purchase(card, "2024-12-21", "0.12");
    assert.deepEqual(
      (({ cycle_month, closes_on, due_on }) => ({ cycle_month, closes_on, due_on }))(await invoice(december)),
      { cycle_month: "2024-12-01", closes_on: "2024-12-20", due_on: "2025-01-05" },
    );
    assert.equal((await invoice(january)).cycle_month, "2025-01-01");
    await rows("update credit_cards set closing_day=10 where id=$1", [card]);
    assert.equal((await invoice(await purchase(card, "2024-12-19", "0.10"))).id, (await invoice(december)).id);
    await rows("update credit_cards set closing_day=20 where id=$1", [card]);

    const leapCard = await createCard("Bissexto", 31, 30);
    const leap = await invoice(await purchase(leapCard, "2024-02-29", "1.01"));
    assert.equal(leap.closes_on, "2024-02-29");
    assert.equal(leap.due_on, "2024-03-30");
    const shortDueCard = await createCard("Vencimento curto", 28, 31);
    assert.equal((await invoice(await purchase(shortDueCard, "2025-02-28", "0.01"))).due_on, "2025-03-31");
  });

  let order;
  let statement;
  await t.test("associa manualmente, preserva competência e calcula comprometimento exato", async () => {
    const id = randomUUID();
    order = await purchase(card, "2025-04-18", "100.10", { id });
    await purchase(card, "2025-04-18", "100.10", { id });
    await assert.rejects(purchase(card, "2025-04-18", "99.10", { id }), { code: "23505" });
    await rows("select credit_move_purchase($1,'2025-05-01')", [order]);
    statement = await invoice(order);
    assert.equal(statement.cycle_month, "2025-05-01");
    assert.equal(statement.purchases, "100.10");
    assert.equal(statement.status, "overdue");
    assert.equal((await rows("select date::text, kind, amount from financial_entries where id=$1", [order]))[0].date, "2025-04-18");
    assert.equal((await cardLimit()).used, "100.43");
    assert.equal((await cardLimit()).available, "399.57");
    assert.equal(await balance(), "500.00");
  });

  await t.test("pagamento parcial e total baixam caixa sem repetir a despesa", async () => {
    const payment = randomUUID();
    const pay = (id, amount, payAccount = account) => rows(
      "select credit_pay_invoice($1,$2,$3,$4,'2025-05-20')", [id, statement.id, payAccount, amount],
    );
    await assert.rejects(pay(randomUUID(), "101.00"), { code: "22023" });
    await assert.rejects(pay(randomUUID(), "50", foreignAccount), { code: "42501" });
    assert.equal(await balance(), "500.00");
    await pay(payment, "30.15");
    await pay(payment, "30.15");
    assert.equal((await invoice(order)).payments, "30.15");
    assert.equal((await invoice(order)).remaining, "69.95");
    assert.equal(await balance(), "469.85");
    assert.equal((await cardLimit()).used, "70.28");
    await pay(randomUUID(), "69.95");
    assert.equal((await invoice(order)).status, "paid");
    assert.equal(await balance(), "399.90");
    assert.equal((await rows("select kind from financial_entries where id=$1", [payment]))[0].kind, "card_payment");
    assert.equal((await rows("select sum(amount::numeric)::text total from financial_entries where card_id=$1 and kind='expense' and date > '2025-01-01'", [card]))[0].total, "100.10");
    await assert.rejects(rows("select credit_move_purchase($1,'2025-06-01')", [order]), { code: "22023" });
  });

  await t.test("estornos abatem fatura em aberto e carregam crédito sem reescrever a quitada", async () => {
    const unpaid = await purchase(card, "2025-06-15", "10.30");
    const refund = (id, orderId, amount) => rows("select credit_refund_purchase($1,$2,$3,'2025-07-01')", [id, orderId, amount]);
    await refund(randomUUID(), unpaid, "4.20");
    assert.equal((await invoice(unpaid)).remaining, "6.10");
    const id = randomUUID();
    await refund(id, order, "20");
    await refund(id, order, "20");
    await assert.rejects(refund(randomUUID(), order, "80.11"), { code: "22023" });
    assert.equal((await invoice(order)).payments, "100.10");
    assert.equal((await invoice(order)).refunds, "0.00");
    assert.equal((await invoice(order)).status, "paid");
    assert.equal((await cardLimit()).used, "0");
    assert.equal((await cardLimit()).net_credit, "13.57");
    assert.equal((await rows("select amount from financial_entries where id=$1", [id]))[0].amount, "-20.00");
    const next = await purchase(card, "2025-08-01", "25");
    assert.equal((await invoice(next)).remaining, "5.00");
    assert.equal(await balance(), "399.90");
    const future = await invoice(next);
    await rows("select credit_pay_invoice($1,$2,$3,5,'2025-08-05')", [randomUUID(), future.id, account]);
    assert.equal((await invoice(next)).status, "paid");
    await assert.rejects(purchase(card, "2025-07-04", "0.01"), { code: "22023" });
    assert.equal((await invoice(next)).status, "paid");
  });

  await t.test("separa fatura aberta, fechada, parcial e atrasada", async () => {
    const currentCard = await createCard("Atual", 31, 31);
    const current = await invoice(await purchase(currentCard, (await rows("select current_date::text as day"))[0].day, "5"));
    assert.equal(current.status, "open");
    const historical = await createCard("Status controlado", 15, 25);
    const pid = await purchase(historical, "2025-01-03", "8");
    const { id } = await invoice(pid);
    await db.exec("reset role");
    await rows("update credit_invoices set closes_on=current_date-1, due_on=current_date+1 where id=$1", [id]);
    await authenticate(owner);
    assert.equal((await invoice(pid)).status, "closed");
    await rows("select credit_pay_invoice($1,$2,$3,3,current_date)", [randomUUID(), id, account]);
    assert.equal((await invoice(pid)).status, "partial");
  });

  await t.test("estorno total em cartão arquivado quita a compra e restaura o limite", async () => {
    const archived = await createCard("Arquivo", 12, 24);
    const pid = await purchase(archived, "2025-04-10", "10.01");
    await rows("update credit_cards set archived_at=now() where id=$1", [archived]);
    await rows("select credit_refund_purchase($1,$2,10.01,'2025-04-12')", [randomUUID(), pid]);
    const statement = await invoice(pid);
    assert.equal(statement.remaining, "0.00");
    assert.equal(statement.status, "paid");
    const [limit] = await rows("select used, available from credit_card_totals where card_id=$1", [archived]);
    assert.equal(Number(limit.used), 0);
    assert.equal(limit.available, "500.00");
  });

  await t.test("bloqueia usuário alheio, categoria cruzada, alterações diretas e compra em cartão arquivado", async () => {
    await assert.rejects(purchase(card, "2025-09-01", "1.00", { categoryId: foreignCategory }), { code: "22023" });
    await assert.rejects(rows("update credit_purchases set amount=1 where id=$1", [order]), { code: "42501" });
    await rows("update credit_cards set archived_at=now() where id=$1", [card]);
    await assert.rejects(purchase(card, "2025-10-01", "1.00"), { code: "22023" });
    await authenticate(other);
    assert.deepEqual(await rows("select * from credit_invoice_statements"), []);
    assert.deepEqual(await rows("select * from credit_card_totals"), []);
    assert.deepEqual(await rows("select id from financial_entries where card_id=$1", [card]), []);
    await assert.rejects(purchase(card, "2025-09-01", "1.00", { categoryId: null }), { code: "42501" });
    await assert.rejects(rows("select credit_pay_invoice($1,$2,$3,1,current_date)", [randomUUID(), statement.id, foreignAccount]), { code: "42501" });
    await assert.rejects(rows("select credit_refund_purchase($1,$2,1,current_date)", [randomUUID(), order]), { code: "42501" });
    await assert.rejects(rows("select credit_move_purchase($1,'2025-07-01')", [order]), { code: "42501" });
    await db.exec("reset role; set role anon");
    await assert.rejects(rows("select * from credit_cards"), { code: "42501" });
    await assert.rejects(rows("select credit_move_purchase($1,'2025-07-01')", [order]), { code: "42501" });
  });
});
