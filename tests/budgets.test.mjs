import assert from "node:assert/strict";
import { readFile,readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { budgetAlertText,budgetMetrics,budgetPlanning,budgetReserves,budgetTransactionUrl } from "../src/lib/budgets.ts";

test("indicadores de orçamento compartilhados entre página, painel e aviso de lançamento",()=>{
  const limits=[{category_id:null,value:"1000",mode:"fixed",alert_percent:"80"},
    {category_id:"food",value:"850",mode:"fixed",alert_percent:"80"},
    {category_id:"market",value:"950",mode:"fixed",alert_percent:"80"},
    {category_id:"sub",value:"200",mode:"fixed",alert_percent:"50"}];
  const categories=[{id:"food",parent_id:null},{id:"market",parent_id:"food"},{id:"sub",parent_id:"other"}];
  const spending=[{category_id:"market",actual:"600",future:"250"},{category_id:"sub",actual:"90",future:"30"},
    {category_id:null,actual:"25",future:"0"},{category_id:"no-limit",actual:"15",future:"0"}];
  const result=budgetMetrics({limits,spending,income_forecast:"7100",income_actual:"7000"},categories);
  assert.equal(result.general.actual,73000n);
  assert.equal(result.general.committed,101000n);
  assert.equal(result.general.remainingActual,27000n);
  assert.equal(result.general.remainingCommitted,-1000n);
  assert.equal(result.general.state,"exceeded");
  assert.equal(result.rows.find((row)=>row.rule.category_id==="food").state,"reached");
  assert.equal(result.rows.find((row)=>row.rule.category_id==="sub").state,"attention");
  assert.equal(result.allocated,105000n);
  assert.equal(result.unbudgeted,4000n);
  assert.deepEqual(result.hierarchyAlerts,[{parent:"food",excess:10000n}]);
  assert.equal(budgetPlanning(710000n,450000n,142000n,80000n,0n).margin,118000n);
  assert.equal(budgetPlanning(100000n,70000n,10000n,25000n,6000n).margin,-1000n);
  const empty=budgetMetrics({limits:[{...limits[0],mode:"percentage",value:"50"}],spending:[],income_actual:"0",income_forecast:"0"},[]);
  assert.equal(empty.general.cap,0n);
  assert.equal(empty.general.remainingCommitted,0n);
  assert.equal(budgetTransactionUrl("2025-02-01",{id:"market",parent_id:"food"}),"/?aba=transactions&mes=2025-02&tipo=expense&categoria=food&subcategoria=market");
  const events=[
    {goal_id:"g",account_id:"bank",transfer_id:null,kind:"reserve",delta:"25",happened_on:"2025-02-01"},
    {goal_id:"g",account_id:"wallet",transfer_id:"transfer",kind:"contribution",delta:"75",happened_on:"2025-02-01"},
  ];
  assert.equal(budgetReserves("2025-02-01",events,[{goal:{id:"g",account_id:"bank"},metrics:{planned:15000n}}],
    new Set(["bank"]),new Set(["wallet"]),new Map([["g",5000n]])),2500n);
  assert.match(budgetAlertText([{month:"2025-02-01",category_name:"Alimentação",excess:"10"}]),/Alimentação.*10,00.*02\/2025/);
});

test("orçamento mensal usa as movimentações existentes em PostgreSQL",async(t)=>{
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
  for(const file of (await readdir(migrations)).filter((name)=>name.endsWith(".sql")).sort())
    await db.exec(await readFile(new URL(file,migrations),"utf8"));
  const owner=randomUUID(),other=randomUUID();
  await rows("insert into auth.users values($1),($2)",[owner,other]);
  const auth=async(id)=>{
    await db.exec("reset role;set role authenticated");
    await rows("select set_config('request.jwt.claim.sub',$1,false)",[id]);
  };
  const createCategory=async(name,kind,parent=null)=>(await rows("insert into categories(name,kind,parent_id) values($1,$2,$3) returning id",[name,kind,parent]))[0].id;
  await auth(other);
  const foreignExpense=await createCategory("Despesa externa","expense");
  const foreignIncome=await createCategory("Receita externa","income");
  await auth(owner);
  const [{id:bank}]=await rows("update accounts set initial_balance=6000 returning id");
  const [{id:wallet}]=await rows("insert into accounts(name,type,include_available) values('Investimento','investment',false) returning id");
  const [{id:restricted}]=await rows("insert into accounts(name,type) values('Benefício','meal_voucher') returning id");
  const food=await createCategory("Refeições","expense");
  const market=await createCategory("Feira","expense",food);
  const leisure=await createCategory("Hobbies","expense");
  const salary=await createCategory("Trabalho","income");
  const extra=await createCategory("Extra eventual","income");
  const categories=await rows("select id,parent_id,name from categories");
  const feb="2025-02-01",mar="2025-03-01",apr="2025-04-01";
  const manage=async(month,category,action="create",{repeat=false,mode="fixed",value="1000",alert="80",income=null,count=1}={})=>
    (await rows("select budget_manage($1,$2,$3,$4,$5,$6,$7,$8,'Teste',$9) as changed",[month,category,action,repeat,mode,value,alert,income,count]))[0].changed;
  const monthly=async(month=feb,asOf="2025-02-28")=>(await rows("select budget_month($1,$2) as budget",[month,asOf]))[0].budget;
  const status=async(month=feb,asOf="2025-02-28")=>budgetMetrics(await monthly(month,asOf),categories);

  await t.test("limites gerais, categorias, subcategorias, duplicatas e mês vazio",async()=>{
    await manage(feb,null,"create",{mode:"percentage",value:"60",income:[salary]});
    await manage(feb,food,"create",{value:"400"});
    await manage(feb,market,"create",{value:"340"});
    await assert.rejects(manage(feb,food),{code:"23505"});
    await assert.rejects(manage(feb,foreignExpense),{code:"22023"});
    await assert.rejects(manage(feb,null,"edit",{income:[foreignIncome]}),{code:"22023"});
    const empty=await status();
    assert.equal(empty.income,0n);
    assert.equal(empty.general.cap,0n);
    assert.equal(empty.general.committed,0n);
  });

  await t.test("receita percentual seleciona fontes, exclui benefício e separa previsto",async()=>{
    await rows(`insert into transactions(description,kind,amount,date,status,settled_date,due_date,account_id,category_id) values
      ('Salário','income',1000,'2025-02-05','received','2025-02-05',null,$1,$3),
      ('Salário a receber','income',500,'2025-02-20','pending',null,'2025-02-20',$1,$3),
      ('Benefício','income',100,'2025-02-05','received','2025-02-05',null,$2,$3),
      ('Extra','income',200,'2025-02-05','received','2025-02-05',null,$1,$4)`,[bank,restricted,salary,extra]);
    const result=await status();
    assert.equal(result.actualIncome,100000n);
    assert.equal(result.income,150000n);
    assert.equal(result.general.cap,90000n);
  });

  await t.test("despesas pagas, pendentes, canceladas e sem categoria orçada",async()=>{
    const entries=await rows(`insert into transactions(description,kind,amount,date,status,settled_date,due_date,account_id,category_id) values
      ('Feira','expense',270,'2025-02-08','paid','2025-02-08',null,$1,$2),
      ('Feira agendada','expense',90,'2025-02-21','pending',null,'2025-02-21',$1,$2),
      ('Lazer','expense',80,'2025-02-08','paid','2025-02-08',null,$1,$3),
      ('A cancelar','expense',40,'2025-02-18','pending',null,'2025-02-18',$1,$3) returning id,description`,[bank,market,leisure]);
    await rows("delete from transactions where id=$1",[entries.find((row)=>row.description==="A cancelar").id]);
    const result=await status();
    assert.equal(result.general.actual,35000n);
    assert.equal(result.general.future,9000n);
    assert.equal(result.unbudgeted,8000n);
    assert.equal(result.rows.find((row)=>row.rule.category_id===food).committed,36000n);
    const entry=entries.find((row)=>row.description==="Feira agendada");
    const alerts=await rows("select * from budget_entry_alerts($1,'entry','2025-02-28')",[entry.id]);
    assert.deepEqual(alerts.map((row)=>[row.category_id,row.excess]),[[market,"20.00"]]);
  });

  await t.test("cartão, fatura e estorno compartilham a origem da despesa",async()=>{
    const [{id:card}]=await rows("insert into credit_cards(name,credit_limit,closing_day,due_day) values('Cartão',5000,20,5) returning id");
    const purchase=randomUUID();
    await rows("select credit_record_purchase($1,$2,'Compra avulsa',100,'2025-02-09',$3,null)",[purchase,card,market]);
    const [{invoice_id}]=await rows("select invoice_id from financial_entries where id=$1",[purchase]);
    assert.equal((await status()).general.actual,45000n);
    await rows("select credit_pay_invoice($1,$2,$3,100,'2025-02-12')",[randomUUID(),invoice_id,bank]);
    assert.equal((await status()).general.actual,45000n);
    await rows("select credit_refund_purchase($1,$2,20,'2025-02-13')",[randomUUID(),purchase]);
    assert.equal((await status()).general.actual,43000n);
    const plan=randomUUID();
    await rows("select installment_create($1,'Geladeira',3000,10,'2025-03-03','2025-03-01',1,null,'card',null,$2,$3,'')",
      [plan,card,market]);
    await manage(mar,market,"create",{value:"280"});
    const installmentAlerts=await rows("select * from budget_entry_alerts($1,'installment','2025-03-31')",[plan]);
    assert.deepEqual(installmentAlerts.map((row)=>[row.category_id,row.excess]),[[market,"20.00"]]);
    assert.equal((await status(mar,"2025-03-31")).spending.actual,30000n);
    assert.equal((await status(apr,"2025-03-31")).spending.future,30000n);
  });

  await t.test("recorrências previstas, transferência, aporte e metas não duplicam despesa",async()=>{
    const rule=randomUUID();
    await rows("select recurring_create($1,'expense','Futura',60,'2025-02-19',null,2,'monthly',1,'days',false,$2,null,$3,'',null)",[rule,bank,food]);
    const [first]=await rows("select id from recurring_occurrence_feed where rule_id=$1 order by position",[rule]);
    const before=await status();
    assert.equal(before.general.future,15000n);
    const alerts=await rows("select * from budget_entry_alerts($1,'recurring','2025-02-28')",[rule]);
    assert.ok(alerts.some((row)=>row.category_id===food));
    await rows("select recurring_post($1,60,'2025-02-19')",[first.id]);
    const posted=await status();
    assert.equal(posted.general.committed,before.general.committed);
    assert.equal(posted.general.actual,before.general.actual+6000n);
    const [{id:otherBank}]=await rows("insert into accounts(name) values('Outra conta') returning id");
    await rows("insert into transfers(source_account_id,destination_account_id,amount,date) values($1,$2,20,'2025-02-20')",[bank,otherBank]);
    const goal={name:"Meta",kind:"other",target:"100",starts_on:"2025-01-01",priority:2,color:"#abcdef",icon:"target"};
    const goalId=randomUUID();
    await rows("select financial_goal_mutate($1,'create',$2::jsonb)",[goalId,JSON.stringify(goal)]);
    await rows("select financial_goal_transfer($1,$2,$3,70,'2025-02-20','Aporte','',null,$4::jsonb)",
      [randomUUID(),bank,wallet,JSON.stringify([{goal_id:goalId,amount:"20"}])]);
    assert.equal((await status()).general.committed,posted.general.committed);
    const second=(await rows("select id from recurring_occurrence_feed where rule_id=$1 and position=1",[rule]))[0];
    await rows("select recurring_control($1,'skip',$2)",[rule,second.id]);
    assert.equal((await status(mar,"2025-03-31")).spending.future,0n);
  });

  await t.test("cópia, réplica, exceção mês a mês, recorrência e preservação de histórico",async()=>{
    const jan="2025-01-01";
    await manage(jan,leisure,"create",{value:"50",repeat:true});
    await manage(feb,leisure,"edit",{value:"75"});
    assert.equal((await monthly(feb)).limits.find((row)=>row.category_id===leisure).value,"75.00");
    assert.equal((await monthly(mar)).limits.find((row)=>row.category_id===leisure).value,"50.00");
    assert.equal(await manage(mar,null,"previous"),2);
    assert.equal(await manage(mar,null,"previous"),0);
    assert.equal(await manage(mar,null,"replicate",{count:2}),6);
    await manage(apr,leisure,"edit",{value:"100",repeat:true});
    assert.equal((await monthly(jan)).limits.find((row)=>row.category_id===leisure).value,"50.00");
    assert.equal((await monthly("2025-05-01")).limits.find((row)=>row.category_id===leisure).value,"100.00");
    const count=(await rows("select count(*)::int n from financial_entries"))[0].n;
    await manage(apr,leisure,"remove");
    assert.equal((await monthly(apr)).limits.some((row)=>row.category_id===leisure),false);
    assert.equal((await monthly("2025-05-01")).limits.some((row)=>row.category_id===leisure),true);
    assert.equal((await rows("select count(*)::int n from financial_entries"))[0].n,count);
  });

  await t.test("acessos autenticados e tentativas concorrentes de duplicar o limite",async()=>{
    const requests=await Promise.allSettled([manage("2025-10-01",null),manage("2025-10-01",null)]);
    assert.equal(requests.filter((result)=>result.status==="fulfilled").length,1);
    await auth(other);
    assert.equal((await monthly()).limits.length,0);
    assert.deepEqual((await monthly()).spending,[]);
    await assert.rejects(manage(feb,food),{code:"22023"});
    await assert.rejects(rows("insert into monthly_budget_limits(user_id,month,repeats) values($1,'2025-02-01',false)",[owner]),{code:"42501"});
  });
});
