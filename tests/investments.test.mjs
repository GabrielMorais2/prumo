import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { decimalInput } from "../src/lib/money.ts";
import { freeBalance, investmentMetrics } from "../src/lib/investments.ts";

test("metas e saldo livre usam centavos inteiros", () => {
  assert.equal(decimalInput("R$ 1.234,56"),"1234.56");
  const row = { income:"7100", contributions:"1500", redemptions:"80", goal_mode:"percentage", goal_target:"20",
    available_flow:"1420", projected_available_flow:"1600", restricted_result:"50", projected_restricted_result:"70" };
  const result = investmentMetrics(row);
  assert.equal(result.net, 142000n);
  assert.equal(result.planned, 142000n);
  assert.equal(result.completion, "100,0%");
  assert.equal(result.remaining, 0n);
  assert.equal(investmentMetrics({ ...row, income:"0" }).planned, 0n);
  assert.equal(investmentMetrics({ ...row, income:"0" }).share, "—");
  assert.equal(investmentMetrics({ ...row, income:"0", goal_mode:"fixed", goal_target:"1600" }).remaining, 18000n);
  assert.equal(freeBalance(262000n,{ ...row, restricted_result:"0" }),120000n);
  assert.equal(freeBalance(267000n,row),120000n);
  assert.equal(freeBalance(267000n,row,true),100000n);
});

test("investimentos no PostgreSQL com todas as migrations", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const rows = async (sql,args=[]) => (await db.query(sql,args)).rows;
  await db.exec(`
    create role authenticated; create role anon; create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated,anon;
  `);
  await db.exec(await readFile(new URL("../supabase/schema.sql",import.meta.url),"utf8"));
  const base = new URL("../supabase/migrations/",import.meta.url);
  const files=(await readdir(base)).filter((file)=>file.endsWith(".sql")).sort();
  const investmentMigration=files.findIndex((file)=>file.endsWith("_investments.sql"));
  for (const file of files.slice(0,investmentMigration)) await db.exec(await readFile(new URL(file,base),"utf8"));
  const owner=randomUUID(), other=randomUUID();
  await rows("insert into auth.users values($1),($2)",[owner,other]);
  const authenticate=async (id)=>{
    await db.exec("reset role;set role authenticated");
    await rows("select set_config('request.jwt.claim.sub',$1,false)",[id]);
  };
  await authenticate(other);
  const [{id:foreignAccount}]=await rows("select id from accounts");
  await authenticate(owner);
  const [{id:bank}]=await rows("update accounts set initial_balance=1000 returning id");
  const [{id:legacyWallet}]=await rows("insert into accounts(name,type) values('Legada','investment') returning id");
  const [{id:legacyTransfer}]=await rows("insert into transfers(source_account_id,destination_account_id,amount,date) values($1,$2,10,'2024-01-01') returning id",[bank,legacyWallet]);
  await db.exec("reset role");
  for (const file of files.slice(investmentMigration)) await db.exec(await readFile(new URL(file,base),"utf8"));
  await authenticate(owner);

  const wallet=async (name,mode,initial=0,restricted=false)=>(await rows(
    "insert into accounts(name,type,initial_balance,initial_on,investment_mode,restricted) values($1,'investment',$2,'2025-01-01',$3,$4) returning id",
    [name,initial,mode,restricted]))[0].id;
  const balance=async (id,asOf="2025-02-28",horizon=asOf)=>(await rows(
    "select accumulated,forecast from finance_balances($2,$3) where account_id=$1",[id,asOf,horizon]))[0];
  const transfer=async ({ id=randomUUID(), edit=false, source=bank, destination, amount="100", date="2025-02-05",
    planned=false, fee="0", sourcePosition=null, destinationPosition=null, version=null, realizedReturn="0" })=>{
    await rows("select finance_save_transfer($1,$2,$3,$4,$5,$6,'Movimentação','Nota',$7,$8,$9,$10,$11,$12)",
      [id,edit,source,destination,amount,date,planned,fee,sourcePosition,destinationPosition,version,realizedReturn]);
    return id;
  };
  const valuation=async (id,account,position,date,value,kind="valuation")=>rows(
    "select investment_value($1,$2,$3,$4,$5,$6,'Avaliação')",[id,account,position,date,value,kind]);
  const consolidated=await wallet("FGTS","consolidated",500,true);
  const detailed=await wallet("Corretora","positions",50);
  const position=randomUUID();

  await t.test("saldo inicial, patrimônio restrito, dados legados e posição opcional",async ()=>{
    assert.equal((await balance(consolidated)).accumulated,"500.00");
    assert.equal((await balance(consolidated,"2024-12-31")).accumulated,"0");
    assert.equal((await rows("select include_available from accounts where id=$1",[consolidated]))[0].include_available,false);
    assert.equal((await balance(bank)).accumulated,"990.00");
    assert.equal((await rows("select investment_nature from financial_entries where id=$1",[legacyTransfer]))[0].investment_nature,"contribution");
    const args=[position,detailed];
    const sql="select investment_create_position($1,$2,'Tesouro','treasury',200,210,'2025-01-01',null,'D+1','')";
    await rows(sql,args);
    await rows(sql,args);
    assert.equal((await balance(detailed)).accumulated,"260.00");
    assert.equal((await rows("select count(*)::int n from investment_positions"))[0].n,1);
    assert.equal((await rows("select * from investment_history('2024-12-31')")).length,0);
  });

  await t.test("aporte realizado, planejamento, edição e cancelamento com as duas pernas",async ()=>{
    const id=await transfer({destination:detailed,destinationPosition:position});
    await transfer({id,destination:detailed,destinationPosition:position});
    assert.equal((await balance(bank)).accumulated,"890.00");
    assert.equal((await balance(detailed)).accumulated,"360.00");
    const [entry]=await rows("select investment_nature,transfer_version,kind from financial_entries where id=$1",[id]);
    assert.equal(entry.investment_nature,"contribution");
    assert.equal(entry.kind,"transfer");
    await transfer({id,edit:true,destination:detailed,destinationPosition:position,amount:"125",version:entry.transfer_version});
    await assert.rejects(transfer({id,edit:true,destination:detailed,version:entry.transfer_version}),{code:"22023"});
    assert.equal((await balance(detailed)).accumulated,"385.00");
    await rows("select finance_cancel_transfer($1)",[id]);
    assert.equal((await balance(bank)).accumulated,"990.00");
    assert.equal((await balance(detailed)).accumulated,"260.00");
    assert.equal((await rows("select cancelled_at is not null as cancelled from transfers where id=$1",[id]))[0].cancelled,true);
    const planned=await transfer({destination:detailed,planned:true});
    assert.deepEqual(await balance(bank),{accumulated:"990.00",forecast:"890.00"});
    await rows("select finance_cancel_transfer($1)",[planned]);
  });

  await t.test("resgate parcial com taxa, resgate total e transferência patrimonial",async ()=>{
    const id=await transfer({source:detailed,sourcePosition:position,destination:bank,amount:"50",fee:"3"});
    assert.equal((await balance(bank)).accumulated,"1037.00");
    assert.equal((await balance(detailed)).accumulated,"210.00");
    assert.deepEqual((await rows("select kind,amount,investment_nature from financial_entries where id=$1 order by kind",[id])).map(Object.values),
      [["expense","3.00","investment_fee"],["transfer","50.00","redemption"]]);
    await transfer({source:detailed,sourcePosition:position,destination:consolidated,amount:"10"});
    assert.equal((await balance(consolidated)).accumulated,"510.00");
    await transfer({source:detailed,sourcePosition:position,destination:bank,amount:"150",date:"2025-02-06"});
    assert.equal((await balance(detailed)).accumulated,"50.00");
    await assert.rejects(transfer({source:detailed,sourcePosition:position,destination:bank,amount:"1"}),{code:"22023"});
    assert.equal((await balance(detailed)).accumulated,"50.00");
    const [metric]=await rows("select * from investment_monthly('2025-02-01','2025-02-28') where month='2025-02-01'");
    assert.deepEqual([metric.contributions,metric.redemptions,metric.income],["0","200.00","0"]);
  });

  await t.test("rendimento creditado, incorporado e avaliações de alta e baixa",async ()=>{
    const id=randomUUID();
    const tx="select investment_save_return($1,'Dividendo',25,'2025-02-07',null,'2025-02-07','received',$2,null,'',false)";
    await rows(tx,[id,bank]);
    await rows(tx,[id,bank]);
    assert.equal((await balance(bank)).accumulated,"1212.00");
    assert.equal((await rows("select investment_nature from financial_entries where id=$1",[id]))[0].investment_nature,"investment_return");
    const up=randomUUID();
    await valuation(up,consolidated,null,"2025-02-10",550,"incorporated_return");
    await valuation(up,consolidated,null,"2025-02-10",550,"incorporated_return");
    await valuation(randomUUID(),consolidated,null,"2025-02-11",540);
    assert.equal((await balance(consolidated,"2025-02-10")).accumulated,"550.00");
    assert.equal((await balance(consolidated)).accumulated,"540.00");
    assert.equal((await balance(bank)).accumulated,"1212.00");
    assert.equal((await rows("select amount from investment_history('2025-02-28') order by observed_on desc limit 1"))[0].amount,"590.00");
  });

  await t.test("série prevista reutiliza ocorrência, pausa e confirmação idempotente",async ()=>{
    const series=randomUUID();
    await rows("select recurring_create_contribution($1,'Mensal',100,'2025-02-20',null,2,'monthly',1,'days',false,$2,$3,'')",
      [series,bank,consolidated]);
    const [occurrence]=await rows("select id from recurring_occurrence_feed where rule_id=$1 order by position",[series]);
    assert.deepEqual(await balance(bank),{accumulated:"1212.00",forecast:"1112.00"});
    const [before]=await rows("select planned_contributions from investment_monthly('2025-02-01','2025-02-28') where month='2025-02-01'");
    assert.equal(before.planned_contributions,"100.00");
    await rows("select recurring_post($1,100,'2025-02-20')",[occurrence.id]);
    await rows("select recurring_post($1,100,'2025-02-20')",[occurrence.id]);
    assert.deepEqual(await balance(bank),{accumulated:"1112.00",forecast:"1112.00"});
    assert.equal((await rows("select count(*)::int n from financial_entries where id=$1",[occurrence.id]))[0].n,1);
    const [next]=await rows("select id from recurring_occurrence_feed where rule_id=$1 and position=1",[series]);
    await rows("select recurring_control($1,'skip',$2)",[series,next.id]);
    assert.equal((await balance(bank,"2025-02-28","2025-03-31")).forecast,"1112.00");
  });

  await t.test("metas por valor e percentual, base elegível e mês sem receita",async ()=>{
    const [{id:category}]=await rows("select id from categories where kind='income' limit 1");
    await rows("insert into transactions(description,kind,amount,date,status,settled_date,category_id,account_id) values('Salário','income',7100,'2025-02-04','received','2025-02-04',$1,$2),('Restrito','income',500,'2025-02-04','received','2025-02-04',$1,$3)",
      [category,bank,consolidated]);
    await rows("insert into investment_goals(month,mode,target,income_categories) values('2025-02-01','percentage',20,array[$1]::uuid[]),('2025-01-01','fixed',100,null)",[category]);
    const [jan,feb]=await rows("select * from investment_monthly('2025-02-01','2025-02-28') where month>='2025-01-01' order by month");
    assert.equal(feb.income,"7100.00");
    assert.equal(investmentMetrics(feb).planned,142000n);
    assert.equal(investmentMetrics(jan).planned,10000n);
    assert.equal(investmentMetrics(jan).share,"—");
  });

  await t.test("rendimento incluído no resgate é reconhecido uma vez",async ()=>{
    const before=await balance(bank);
    const id=await transfer({source:consolidated,destination:bank,amount:"70",fee:"2",realizedReturn:"10"});
    assert.equal(Number((await balance(bank)).accumulated)-Number(before.accumulated),68);
    const feed=await rows("select kind,amount from financial_entries where id=$1 order by kind",[id]);
    assert.deepEqual(feed.map(Object.values),[["expense","2.00"],["income","10.00"],["transfer","70.00"]]);
    await rows("select finance_cancel_transfer($1)",[id]);
    assert.deepEqual(await balance(bank),before);
  });

  await t.test("patrimônio líquido deduz compromissos incorridos e preserva previsões futuras",async ()=>{
    const [{id:expense}]=await rows("select id from categories where kind='expense' limit 1");
    await rows("insert into transactions(description,kind,amount,date,status,due_date,account_id) values('Incorrida','expense',100,'2025-02-01','pending','2025-03-01',$1),('Futura','expense',200,'2025-03-01','pending','2025-03-01',$1)",[bank]);
    await rows("select recurring_create($1,'expense','Prevista',50,'2025-02-01',null,2,'monthly',1,'days',false,$2,null,$3,'',null)",[randomUUID(),bank,expense]);
    const [{id:card}]=await rows("insert into credit_cards(name,credit_limit,closing_day,due_day) values('Cartão',1000,20,5) returning id");
    await rows("select credit_record_purchase($1,$2,'Compra',99,'2025-02-10',$3,null)",[randomUUID(),card,expense]);
    assert.deepEqual((await rows("select * from finance_recognized_obligations('2025-02-28')"))[0],
      {card_debt:"99.00",card_credit:"0",other_debt:"100.00"});
  });

  await t.test("falha atômica e isolamento entre usuários",async ()=>{
    const id=randomUUID();
    const before=await balance(bank);
    await assert.rejects(transfer({id,destination:consolidated,destinationPosition:position}),{code:"23503"});
    assert.deepEqual(await balance(bank),before);
    assert.equal((await rows("select id from transfers where id=$1",[id])).length,0);
    await assert.rejects(transfer({destination:foreignAccount}),{code:"23514"});
    await assert.rejects(transfer({destination:detailed,fee:"1"}),{code:"23514"});
    await authenticate(other);
    assert.equal((await rows("select * from investment_valuations")).length,0);
    assert.equal((await rows("select * from investment_goals")).length,0);
    assert.equal((await rows("select * from investment_positions")).length,0);
    await assert.rejects(valuation(randomUUID(),consolidated,null,"2025-02-23",999),{code:"22023"});
    await assert.rejects(rows("insert into investment_positions(id,account_id,name,kind,initial_value,reference_on) values($1,$2,'X','cdb',0,'2025-01-01')",[randomUUID(),consolidated]),{code:"42501"});
  });
});
