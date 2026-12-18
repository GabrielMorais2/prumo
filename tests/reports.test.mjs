import assert from "node:assert/strict";
import { readFile,readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  compactCategoryRank,expenseRanking,incomeAllocation,periodComparison,previousReportRange,reportRange,reportTotals,reportTransactionsUrl,validReportRange,
} from "../src/lib/reports.ts";

test("comparação, distribuição, navegação e meses históricos",()=>{
  assert.deepEqual(reportRange("2025-02-01","6"),{start:"2024-09-01",end:"2025-02-28"});
  assert.deepEqual(reportRange("2025-02-01","year"),{start:"2025-01-01",end:"2025-02-28"});
  assert.deepEqual(previousReportRange({start:"2025-01-01",end:"2025-03-31"}),{start:"2024-10-01",end:"2024-12-31"});
  assert.deepEqual(previousReportRange({start:"2025-03-02",end:"2025-03-04"}),{start:"2025-02-27",end:"2025-03-01"});
  assert.equal(validReportRange({start:"2024-01-01",end:"2024-12-31"}),true);
  assert.equal(validReportRange({start:"2024-01-01",end:"2025-01-01"}),false);
  assert.equal(periodComparison(10n),null);
  assert.deepEqual(periodComparison(10n,0n),{difference:10n,rate:null});
  assert.deepEqual(periodComparison(900n,1000n),{difference:-100n,rate:"−10,0%"});
  assert.deepEqual(periodComparison(-100n,-200n),{difference:100n,rate:null});
  assert.equal(incomeAllocation(0n,10n,0n).apportion,false);
  assert.equal(incomeAllocation(100n,150n,0n).apportion,false);
  assert.equal(incomeAllocation(100n,10n,-5n).apportion,false);
  assert.deepEqual(incomeAllocation(100n,40n,20n),{free:40n,apportion:true});
  assert.equal(reportTransactionsUrl({start:"2025-02-01",end:"2025-02-28"},{account:"a",card:"c",kind:"expense",timing:"actual"},{id:"leaf",parent_id:"root"}),
    "/?aba=transactions&de=2025-02-01&ate=2025-02-28&tipo=expense&conta=a&cartao=c&momento=actual&categoria=root&subcategoria=leaf");
  const ranks=expenseRanking({ranks:[{group_type:"category",id:"a",amount:"15"},{group_type:"category",id:"b",amount:"-5"},
    {group_type:"category",id:"c",amount:"10"},{group_type:"account",id:"account",amount:"100"}]},
  [{id:"a",name:"Comida"},{id:"b",name:"Restaurante",parent_id:"a"},{id:"c",name:"Outros gastos"}]);
  assert.deepEqual(ranks.map((row)=>row.amount),[1000n,1000n]);
  assert.equal(compactCategoryRank(ranks,1).rest.length,1);
});

test("relatórios e painel compartilham o livro financeiro autenticado em PostgreSQL",async(t)=>{
  const db=new PGlite();
  t.after(()=>db.close());
  const rows=async(sql,args=[])=>(await db.query(sql,args)).rows;
  await db.exec(`create role authenticated; create role anon; create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated,anon;`);
  await db.exec(await readFile(new URL("../supabase/schema.sql",import.meta.url),"utf8"));
  const base=new URL("../supabase/migrations/",import.meta.url);
  for(const file of (await readdir(base)).filter((value)=>value.endsWith(".sql")).sort())await db.exec(await readFile(new URL(file,base),"utf8"));
  const owner=randomUUID(),other=randomUUID();
  await rows("insert into auth.users values($1),($2)",[owner,other]);
  const login=async(id)=>{
    await db.exec("reset role;set role authenticated");
    await rows("select set_config('request.jwt.claim.sub',$1,false)",[id]);
  };
  await login(owner);
  const [{id:bank}]=await rows("update accounts set initial_balance=1000,initial_on='2025-01-01' returning id");
  const [{id:wallet}]=await rows("insert into accounts(name,type,include_available) values('Patrimônio','investment',false) returning id");
  const [{id:restricted}]=await rows("insert into accounts(name,type) values('Benefício','meal_voucher') returning id");
  const [{id:food}]=await rows("insert into categories(name,kind) values('Refeições','expense') returning id");
  const [{id:market}]=await rows("insert into categories(name,kind,parent_id) values('Mercado','expense',$1) returning id",[food]);
  const [{id:card}]=await rows("insert into credit_cards(name,credit_limit,closing_day,due_day) values('Cartão',1000,20,5) returning id");
  const report=async({start="2025-02-01",end="2025-02-28",asOf="2025-02-28",account=null,credit=null,category=null,kind=null,status=null,timing="actual"}={})=>
    (await rows("select finance_report($1,$2,$3,$4,$5,$6,$7,$8,$9) as report",[start,end,asOf,account,credit,category,kind,status,timing]))[0].report;
  const wealth=(start="2025-01-01",end="2025-02-28")=>rows("select observed_on::text,gross,net,available from finance_wealth_history($1,$2)",[start,end]);

  await t.test("usuário novo, período sem movimentos e abertura patrimonial observada",async()=>{
    await login(other);
    assert.deepEqual(await report(),{months:[],ranks:[]});
    assert.deepEqual(await wealth(),[]);
    await login(owner);
    assert.deepEqual(await wealth(),[{observed_on:"2025-01-01",gross:"1000.00",net:"1000.00",available:"1000.00"}]);
  });

  let purchase;
  await t.test("realização e filtros financeiros com conta, categoria, subcategoria, cartão e status",async()=>{
    await rows(`insert into transactions(description,kind,amount,date,status,settled_date,due_date,account_id,category_id) values
      ('Salário','income',1200,'2025-02-02','received','2025-02-02',null,$1,null),
      ('Benefício','income',80,'2025-02-03','received','2025-02-03',null,$2,null),
      ('Compras','expense',200,'2025-02-04','paid','2025-02-04',null,$1,$3),
      ('Mercado futuro','expense',150,'2025-02-23','pending',null,'2025-02-23',$1,$3)`,[bank,restricted,market]);
    purchase=randomUUID();
    await rows("select credit_record_purchase($1,$2,'Compra em cartão',90,'2025-02-05',$3,null)",[purchase,card,market]);
    const result=reportTotals((await report()).months);
    assert.equal(result.income,128000n);
    assert.equal(result.expenses,29000n);
    assert.equal(result.freeIncome,120000n);
    assert.equal(reportTotals((await report({timing:"forecast",category:food})).months).expenses,15000n);
    assert.equal(reportTotals((await report({account:bank,category:market,status:"paid"})).months).expenses,20000n);
    assert.equal(reportTotals((await report({credit:card,kind:"expense"})).months).expenses,9000n);
  });

  await t.test("fatura parcialmente paga não duplica gasto, estorno reduz e parcela usa o ciclo",async()=>{
    const [{invoice_id}]=await rows("select invoice_id from financial_entries where id=$1",[purchase]);
    await rows("select credit_pay_invoice($1,$2,$3,30,'2025-02-08')",[randomUUID(),invoice_id,bank]);
    assert.equal(reportTotals((await report({credit:card})).months).expenses,9000n);
    await rows("select credit_refund_purchase($1,$2,10,'2025-02-09')",[randomUUID(),purchase]);
    assert.equal(reportTotals((await report({credit:card})).months).expenses,8000n);
    const [point]=await wealth("2025-02-01","2025-02-09");
    assert.equal(point.observed_on,"2025-02-09");
    assert.equal(Number(point.gross)-Number(point.net),50);
    await rows("select installment_create($1,'Notebook',180,3,'2025-03-01','2025-03-01',1,null,'card',null,$2,$3,'')",[randomUUID(),card,market]);
    const after=await report({start:"2025-03-01",end:"2025-04-30",asOf:"2025-03-05"});
    assert.equal(reportTotals(after.months).expenses,6000n);
    const forecast=await report({start:"2025-03-01",end:"2025-04-30",asOf:"2025-03-05",timing:"forecast"});
    assert.equal(reportTotals(forecast.months).expenses,6000n);
  });

  await t.test("aportes, resgates, rendimentos e alocações preservam o patrimônio e os totais",async()=>{
    const create={name:"Reserva",kind:"other",target:"300",starts_on:"2025-02-01",priority:2,color:"#abcdef",icon:"target"};
    const goal=randomUUID();
    await rows("select financial_goal_mutate($1,'create',$2::jsonb)",[goal,JSON.stringify(create)]);
    await rows("select financial_goal_transfer($1,$2,$3,150,'2025-02-10','Aporte','',null,$4::jsonb)",
      [randomUUID(),bank,wallet,JSON.stringify([{goal_id:goal,amount:"40"}])]);
    await rows("select finance_save_transfer($1,false,$2,$3,30,'2025-02-11','Resgate','',false,0,null,null)",[randomUUID(),wallet,bank]);
    await rows("select investment_value($1,$2,null,'2025-02-12',130,'incorporated_return','')",[randomUUID(),wallet]);
    const data=reportTotals((await report()).months);
    assert.equal(data.income,128000n);
    assert.equal(data.expenses,28000n);
    assert.equal(data.netInvestment,12000n);
    assert.equal(data.incorporated,1000n);
    const history=await wealth("2025-02-01","2025-02-12");
    assert.equal(history[0].observed_on,"2025-02-12");
    const before=history[0];
    await rows("select financial_goal_mutate($1,'reserve',$2::jsonb)",
      [randomUUID(),JSON.stringify({goal_id:goal,account_id:wallet,amount:"10"})]);
    assert.deepEqual((await wealth("2025-02-01","2025-02-12"))[0],before);
  });

  await t.test("recorrências futuras, vencimentos e orçamento preservam origem e não duplicam faturas",async()=>{
    const rule=randomUUID(), cardRule=randomUUID();
    await rows("select recurring_create($1,'expense','Conta fixa',50,'2025-02-25',null,2,'monthly',1,'days',false,$2,null,$3,'',null)",[rule,bank,food]);
    await rows("select recurring_create($1,'expense','Assinatura',45,'2025-02-26',null,1,'monthly',1,'days',false,null,$2,$3,'',null)",[cardRule,card,food]);
    await rows("select budget_manage('2025-02-01',null,'create',false,'fixed',400)");
    const [budget]=await rows("select planned,actual,committed from finance_report_budgets('2025-02-01','2025-02-28','2025-02-18')");
    const recognized=reportTotals((await report({asOf:"2025-02-18"})).months);
    const projected=reportTotals((await report({asOf:"2025-02-18",timing:"all"})).months);
    assert.equal(Number(budget.actual)*100,Number(recognized.expenses));
    assert.equal(Number(budget.committed)*100,Number(projected.expenses));
    const planned=reportTotals((await report({asOf:"2025-02-18",timing:"forecast"})).months);
    assert.equal(planned.fixed,9500n);
    const [{data}]=await rows("select finance_report_commitments('2025-02-20') as data");
    assert.ok(data.next.some((item)=>item.kind==="invoice"));
    assert.ok(data.next.some((item)=>item.description==="Conta fixa"&&item.kind==="expense"));
    assert.ok(data.next.every((item)=>item.description!=="Assinatura"));
  });

  await t.test("isolamento, dados desconhecidos e posição negativa válida",async()=>{
    await rows("update accounts set initial_balance=-5000 where id=$1",[bank]);
    assert.ok(Number((await wealth()).at(-1).net)<0);
    await rows("update accounts set initial_on=null where id=$1",[bank]);
    assert.deepEqual(await wealth(),[]);
    await login(other);
    assert.deepEqual(await report(),{months:[],ranks:[]});
    assert.deepEqual(await wealth(),[]);
    assert.deepEqual((await rows("select finance_report_commitments('2025-02-20') as data"))[0].data,{months:[],next:[]});
  });
});
