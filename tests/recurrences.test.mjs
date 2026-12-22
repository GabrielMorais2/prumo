import assert from "node:assert/strict";
import { readFile,readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("lançamentos unificados e recorrências em PostgreSQL",async(t)=>{
  const db=new PGlite();
  t.after(()=>db.close());
  const rows=async(sql,args=[])=>(await db.query(sql,args)).rows;
  await db.exec(`
    create role authenticated; create role anon; create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated,anon;
  `);
  await db.exec(await readFile(new URL("../supabase/schema.sql",import.meta.url),"utf8"));
  const migrations=new URL("../supabase/migrations/",import.meta.url);
  const files=(await readdir(migrations)).filter((file) => file.endsWith(".sql")).sort();
  const recurrenceMigration=files.findIndex((file)=>file.endsWith("_unified_recurring.sql"));
  for(const file of files.slice(0,recurrenceMigration))await db.exec(await readFile(new URL(file,migrations),"utf8"));
  const first=randomUUID(),second=randomUUID();
  await rows("insert into auth.users values ($1),($2)",[first,second]);
  const authenticate=async(id)=>{
    await db.exec("reset role;set role authenticated");
    await rows("select set_config('request.jwt.claim.sub',$1,false)",[id]);
  };
  await authenticate(second);
  const [{id:foreignAccount}]=await rows("select id from accounts");
  await authenticate(first);
  const [{id:account}]=await rows("update accounts set initial_balance=1000 returning id");
  const [{id:destination}]=await rows("insert into accounts(name) values('Reserva') returning id");
  const [{id:card}]=await rows("insert into credit_cards(name,credit_limit,closing_day,due_day) values('Azul',500,20,5) returning id");
  const [{id:expense}]=await rows("select id from categories where kind='expense' limit 1");
  const [{id:income}]=await rows("select id from categories where kind='income' limit 1");
  const installment=async({method="pix",id=randomUUID(),next=1,date="2024-01-01",firstDate="2024-01-20"}={})=>{
    await rows("select installment_create($1,'Parcelado',100,3,$2,$3,$4,null,$5,$6,$7,$8,'')",
      [id,date,firstDate,next,method,method==="card"?null:account,method==="card"?card:null,expense]);
    return id;
  };
  const oldPlan=await installment({next:2,firstDate:"2024-02-20"});
  const prior=await rows("select id,remaining,state from (select id,remaining,status as state,number from installment_schedule where plan_id=$1) s order by number",[oldPlan]);
  await db.exec("reset role");
  for(const file of files.slice(recurrenceMigration))await db.exec(await readFile(new URL(file,migrations),"utf8"));
  await authenticate(first);

  const create=async({id=randomUUID(),kind="expense",value="42.50",start="2024-01-31",count=4,frequency="monthly",every=1,unit="days",variable=false,credit=false,bank=account,name="Série"}={})=>{
    await rows("select recurring_create($1,$2,$3,$4,$5,null,$6,$7,$8,$9,$10,$11,$12,$13,'Nota',null)",
      [id,kind,name,value,start,count,frequency,every,unit,variable,credit?null:bank,credit?card:null,kind==="income"?income:expense]);
    return id;
  };
  const list=(id)=>rows("select id,due_on::text,amount,state,invoice_id,transaction_id from recurring_occurrence_feed where rule_id=$1 order by position",[id]);
  const control=(id,action,occurrence=null)=>rows("select recurring_control($1,$2,$3)",[id,action,occurrence]);
  const limits=async()=> (await rows("select used from credit_card_totals where card_id=$1",[card]))[0].used;
  const post=(id,amount,date="2024-02-01")=>rows("select recurring_post($1,$2,$3)",[id,amount,date]);
  const edit=(rule,id,scope,amount)=>rows("select recurring_edit($1,$2,$3,'Editada',$4,$5,'Nova nota',null)",[id,rule,scope,amount,expense]);

  await t.test("receita, despesa, transferência, compra única e parcelas continuam no núcleo existente",async()=>{
    assert.deepEqual(await rows("select id,remaining,state from (select id,remaining,status as state,number from installment_schedule where plan_id=$1) s order by number",[oldPlan]),prior);
    await rows("insert into transactions(description,amount,kind,date,status,settled_date,account_id,category_id,notes) values('Receita única',50,'income','2024-02-01','received','2024-02-01',$1,$2,'Nota')",[account,income]);
    await rows("insert into transactions(description,amount,kind,date,status,settled_date,account_id,category_id,payment_method) values('Despesa única',20,'expense','2024-02-01','paid','2024-02-01',$1,$2,'pix')",[account,expense]);
    await rows("insert into transfers(source_account_id,destination_account_id,amount,date,notes) values($1,$2,15,'2024-02-01','Nota')",[account,destination]);
    const purchase=randomUUID();
    await rows("select credit_record_single($1,$2,'Compra única',11,'2024-02-01',$3,null,'Nota')",[purchase,card,expense]);
    assert.equal((await rows("select notes from financial_entries where id=$1",[purchase]))[0].notes,"Nota");
    const bankPlan=await installment({method:"cash"});
    const cardPlan=await installment({method:"card",firstDate:"2024-02-01"});
    for(const plan of [bankPlan,cardPlan])assert.deepEqual(
      (await rows("select amount from installment_schedule where plan_id=$1 order by number",[plan])).map((row)=>row.amount),["33.34","33.33","33.33"]);
  });

  await t.test("receita recorrente, dia 31 em ano bissexto, mensalidade, previsão e idempotência",async()=>{
    const id=randomUUID();
    await create({id,kind:"income",value:"100"});
    await create({id,kind:"income",value:"100"});
    await rows("select recurring_generate('2025-12-31')");
    assert.deepEqual((await list(id)).map((item)=>item.due_on),["2024-01-31","2024-02-29","2024-03-31","2024-04-30"]);
    const projected=async()=> (await rows("select accumulated,forecast from finance_balances('2024-01-01','2024-01-31') where account_id=$1",[account]))[0];
    const before=await projected();
    assert.ok(Number(before.forecast)>Number(before.accumulated));
    const [entry]=await list(id);
    await post(entry.id,"100","2024-01-31");
    assert.equal((await list(id))[0].state,"posted");
    assert.equal((await rows("select status from transactions where id=$1",[entry.transaction_id]))[0].status,"received");
    await post(entry.id,"100","2024-02-01");
    assert.equal((await rows("select settled_date::text from transactions where id=$1",[entry.transaction_id]))[0].settled_date,"2024-02-01");
    await assert.rejects(post(entry.id,"120","2024-02-01"),{code:"22023"});
  });

  await t.test("valor variável, edição individual e futura, exclusão lógica e histórico liquidado",async()=>{
    const id=await create({variable:true});
    const [a,b,c,d]=await list(id);
    await edit(id,b.id,"one","49.32");
    await post(a.id,"51.17");
    await edit(id,c.id,"future","59.99");
    await control(id,"skip",d.id);
    await rows("select recurring_generate('2025-12-31')");
    assert.deepEqual((await list(id)).map(({amount,state})=>[amount,state]),[
      ["51.17","posted"],["49.32","scheduled"],["59.99","scheduled"],["59.99","skipped"],
    ]);
    await edit(id,null,"all","22");
    assert.deepEqual((await list(id)).map((item)=>item.amount),["51.17","49.32","22.00","59.99"]);
    assert.equal((await rows("select status from transactions where id=$1",[a.transaction_id]))[0].status,"paid");
    assert.deepEqual(await rows("update transactions set amount=3 where id=$1 returning id",[b.transaction_id]),[]);
    assert.deepEqual(await rows("select id from financial_entries where recurring_occurrence_id=$1",[d.id]),[]);
  });

  await t.test("cartão prevê na fatura sem usar limite, confirma uma vez e paga sem repetir despesa",async()=>{
    const before=await limits();
    const id=await create({credit:true,start:"2024-02-25",count:1,value:"70.70"});
    const [forecast]=await list(id);
    assert.equal(await limits(),before);
    assert.equal((await rows("select cycle_month::text from credit_invoices where id=$1",[forecast.invoice_id]))[0].cycle_month,"2024-03-01");
    assert.equal((await rows("select projected from credit_invoice_activity where invoice_id=$1",[forecast.invoice_id]))[0].projected,"70.70");
    await post(forecast.id,"69.75","2024-02-25");
    await post(forecast.id,"69.75","2024-02-25");
    const [actual]=await list(id);
    assert.equal((await rows("select entry_source from financial_entries where recurring_occurrence_id=$1",[forecast.id]))[0].entry_source,"card_purchase");
    assert.equal(Math.round((Number(await limits())-Number(before))*100),6975);
    const [{remaining}]=await rows("select remaining from credit_invoice_statements where id=$1",[actual.invoice_id]);
    await rows("select credit_pay_invoice($1,$2,$3,$4,'2024-03-06')",[randomUUID(),actual.invoice_id,account,remaining]);
    assert.equal((await rows("select count(*)::int as n from financial_entries where kind='expense' and recurring_occurrence_id=$1",[forecast.id]))[0].n,1);
    assert.equal((await rows("select status from credit_invoice_statements where id=$1",[actual.invoice_id]))[0].status,"paid");
  });

  await t.test("reconcilia cobranças vencidas do cartão automaticamente e com idempotência",async()=>{
    const id=await create({credit:true,start:"2024-05-15",count:2,value:"55.90"});
    const [first,second]=await list(id);
    assert.equal(first.state,"scheduled");
    assert.equal(second.state,"scheduled");
    const usedBefore=await limits();
    assert.equal((await rows("select projected from credit_invoice_activity where invoice_id=$1",[first.invoice_id]))[0].projected,"55.90");
    assert.equal((await rows("select recurring_reconcile_cards('2024-05-15') as count"))[0].count,1);
    assert.equal((await list(id))[0].state,"posted");
    assert.equal((await list(id))[1].state,"scheduled");
    assert.equal((await rows("select purchased_on::text from credit_purchases where id=$1",[first.id]))[0].purchased_on,"2024-05-15");
    await Promise.all([rows("select recurring_reconcile_cards('2024-06-15')"),rows("select recurring_reconcile_cards('2024-06-15')")]);
    assert.deepEqual((await list(id)).map((item)=>item.state),["posted","posted"]);
    assert.equal((await rows("select count(*)::int n from credit_purchases where id in($1,$2)",[first.id,second.id]))[0].n,2);
    assert.equal(Math.round(Number(await limits())*100),Math.round(Number(usedBefore)*100)+11180);
  });

  await t.test("quatro frequências, pausa, reativação, encerramento e estender horizonte",async()=>{
    for(const [frequency,every,unit,expected] of [
      ["weekly",2,"days","2024-02-14"],["fortnightly",1,"days","2024-02-14"],["annual",1,"days","2025-01-31"],
      ["bimonthly",1,"days","2024-03-31"],["quarterly",1,"days","2024-04-30"],["semiannual",1,"days","2024-07-31"],
      ["custom",10,"days","2024-02-10"],
    ]){
      const id=await create({frequency,every,unit,count:2});
      assert.equal((await list(id))[1].due_on,expected);
    }
    const [{today,next}]=await rows("select current_date::text today,(current_date+interval '13 months')::date::text next");
    const id=await create({start:today,count:null});
    const initially=(await list(id)).length;
    await control(id,"pause");
    assert.ok((await list(id)).every((row)=>row.state==="paused"));
    await control(id,"resume");
    assert.ok((await list(id)).every((row)=>row.state==="scheduled"));
    await rows("select recurring_generate($1)",[next]);
    assert.ok((await list(id)).length>initially);
    await control(id,"end");
    await rows("select recurring_generate($1)",[next]);
    assert.ok((await list(id)).every((row)=>row.state==="cancelled"));
    assert.equal((await rows("select state from recurring_series where id=$1",[id]))[0].state,"ended");
    const bounded=await create({count:1});
    const [last]=await list(bounded);
    await control(bounded,"skip",last.id);
    assert.equal((await rows("select state from recurring_series where id=$1",[bounded]))[0].state,"ended");
  });

  await t.test("isolamento entre usuários e privilégios explícitos",async()=>{
    const id=await create();
    const [occurrence]=await list(id);
    await assert.rejects(create({bank:foreignAccount}),{code:"42501"});
    await assert.rejects(rows("update credit_cards set payment_account_id=$1 where id=$2",[foreignAccount,card]),{code:"23503"});
    await assert.rejects(rows("delete from recurring_occurrences where id=$1",[occurrence.id]),{code:"42501"});
    await authenticate(second);
    assert.deepEqual(await list(id),[]);
    await assert.rejects(post(occurrence.id,"10"),{code:"42501"});
    await assert.rejects(control(id,"end"),{code:"42501"});
    await db.exec("reset role;set role anon");
    await assert.rejects(rows("select * from recurring_series"),{code:"42501"});
    await assert.rejects(rows("select recurring_generate(current_date)"),{code:"42501"});
  });
});
