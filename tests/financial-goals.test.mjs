import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { goalAccountTotals, goalFundingSeries, goalMetrics } from "../src/lib/financial-goals.ts";

test("planejamento, excedente, prazo e reserva de emergência em centavos",()=>{
  const goal={target:"6000",starts_on:"2025-01-01",deadline:null,plan_mode:"percentage",plan_value:"12.50",
    status:"active",emergency_cost:"1000"};
  const event={kind:"reserve",delta:"1000",happened_on:"2025-02-03"};
  const today="2025-02-04";
  const result=goalMetrics(goal,[event],"2025-02-01",400000n,today);
  assert.equal(result.planned,50000n);
  assert.equal(result.contributed,100000n);
  assert.equal(result.estimate,"2025-11-01");
  assert.equal(result.monthsLeft,null);
  assert.equal(result.coveredTenths,10n);
  const overdue=goalMetrics({...goal,deadline:"2025-02-03"},[event],"2025-02-01",400000n,today);
  assert.equal(overdue.expired,true);
  assert.equal(overdue.needed,null);
  const inTime=goalMetrics({...goal,deadline:"2025-04-02",plan_mode:"fixed",plan_value:"300"},[event],"2025-02-01",0n,today);
  assert.equal(inTime.needed,166667n);
  assert.equal(inTime.planned,30000n);
  const over=goalMetrics(goal,[{...event,delta:"7000"}],"2025-02-01",0n,today);
  assert.equal(over.surplus,100000n);
  assert.equal(over.remaining,0n);
  assert.equal(over.estimate,null);
  const links=[{goal_id:"a",rule_id:"r",amount:"12"},{goal_id:"b",rule_id:"r",amount:"14"}];
  assert.equal(goalFundingSeries(links,[{rule_id:"r",state:"scheduled",due_on:today,amount:"25"}],"2025-02-01").overbooked,1);
});

test("histórico das metas e integridade financeira em PostgreSQL",async(t)=>{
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
  const first=randomUUID(),second=randomUUID();
  await rows("insert into auth.users values($1),($2)",[first,second]);
  const login=async(id)=>{
    await db.exec("reset role;set role authenticated");
    await rows("select set_config('request.jwt.claim.sub',$1,false)",[id]);
  };
  await login(second);
  const [{id:foreignAccount}]=await rows("select id from accounts");
  await login(first);
  const [{today,month}]=await rows("select current_date::text as today,date_trunc('month',current_date)::date::text as month");
  const [{id:bank}]=await rows("update accounts set initial_balance=1000 returning id");
  const [{id:wallet}]=await rows("insert into accounts(name,type,investment_mode,initial_balance,include_available) values('Carteira','investment','positions',50,false) returning id");
  const [{id:concurrencyBank}]=await rows("insert into accounts(name,initial_balance) values('Em disputa',100) returning id");
  const mutate=(action,data,id=randomUUID())=>rows("select financial_goal_mutate($1,$2,$3::jsonb)",[id,action,JSON.stringify(data)]);
  const settings={kind:"other",target:"300",starts_on:today,plan_mode:"fixed",plan_value:"50",priority:2,color:"#abcdef",icon:"target"};
  const create=async(name,extra={},id=randomUUID())=>{
    await mutate("create",{...settings,...extra,name},id);
    return id;
  };
  const account=async(id)=>(await rows("select * from financial_goal_availability(current_date) where account_id=$1",[id]))[0];
  const goalReserved=async(id)=>(await rows("select coalesce(sum(delta),0)::text as value from financial_goal_events where goal_id=$1",[id]))[0].value;
  const assets=async()=>(await rows("select sum(accumulated::numeric)::text total from finance_balances(current_date,current_date)"))[0].total;
  const saveTransfer=(id,destination,amount)=>rows("select finance_save_transfer($1,false,$2,$3,$4,current_date,'Aporte anterior','',false,0,null,null)",[id,bank,destination,amount]);
  const contribute=(id,amount,allocations)=>rows("select financial_goal_transfer($1,$2,$3,$4,current_date,'Aporte novo','',null,$5::jsonb)",
    [id,bank,wallet,amount,JSON.stringify(allocations)]);
  const events=()=>rows("select sequence,goal_id,account_id,transfer_id,expense_id,purchase_id,related_goal_id,kind,delta::text,happened_on::text from financial_goal_events order by sequence");
  let home,travel;

  await t.test("cadastro, alocação inicial atômica, reserva de emergência e idempotência",async()=>{
    home=await create("Casa",{account_id:bank,amount:"120"});
    await create("Casa",{account_id:bank,amount:"120"},home);
    travel=await create("Viagem");
    assert.equal(await goalReserved(home),"120.00");
    assert.equal(await goalReserved(travel),"0");
    const emergency=await create("Reserva",{kind:"emergency",target:null,emergency_cost:"400",emergency_months:6});
    assert.equal((await rows("select target::text from financial_goals where id=$1",[emergency]))[0].target,"2400.00");
    const invalid=randomUUID();
    await assert.rejects(create("Excesso",{account_id:bank,amount:"1000"},invalid),{code:"22023"});
    assert.equal((await rows("select id from financial_goals where id=$1",[invalid])).length,0);
    assert.equal((await account(bank)).balance,"1000.00");
  });

  await t.test("reservas concorrentes e limite do mesmo recurso em carteira detalhada",async()=>{
    const competing=await Promise.allSettled([
      mutate("reserve",{goal_id:home,account_id:concurrencyBank,amount:"75"}),
      mutate("reserve",{goal_id:travel,account_id:concurrencyBank,amount:"75"}),
    ]);
    assert.equal(competing.filter((row)=>row.status==="fulfilled").length,1);
    assert.equal(competing.find((row)=>row.status==="rejected").reason.code,"22023");
    assert.equal((await account(concurrencyBank)).available,"25.00");
    await rows("select investment_create_position($1,$2,'Posição','cdb',150,150,current_date,null,'','')",[randomUUID(),wallet]);
    const before=await assets();
    await mutate("reserve",{goal_id:travel,account_id:wallet,amount:"160"});
    await assert.rejects(mutate("reserve",{goal_id:home,account_id:wallet,amount:"41"}),{code:"22023"});
    assert.equal((await account(wallet)).balance,"200.00");
    assert.equal(await assets(),before);
  });

  let prior;
  await t.test("aporte existente dividido entre metas e limites de atribuição",async()=>{
    prior=randomUUID();
    await saveTransfer(prior,wallet,"100");
    await mutate("reserve",{goal_id:home,transfer_id:prior,amount:"30"});
    await mutate("reserve",{goal_id:travel,transfer_id:prior,amount:"60"});
    await assert.rejects(mutate("reserve",{goal_id:home,transfer_id:prior,amount:"11"}),{code:"22023"});
    assert.equal((await rows("select available from financial_goal_funding(current_date) where id=$1",[prior]))[0].available,"10.00");
    assert.equal((await rows("select count(*)::int n from financial_entries where id=$1",[prior]))[0].n,1);
    await assert.rejects(rows("select finance_cancel_transfer($1)",[prior]),{code:"22023"});
  });

  await t.test("novo aporte atômico com divisão, falha parcial e nova tentativa",async()=>{
    const id=randomUUID();
    const allocations=[{goal_id:home,amount:"25"},{goal_id:travel,amount:"35"}];
    const before=await account(bank);
    const total=await assets();
    await contribute(id,"60",allocations);
    await contribute(id,"60",allocations);
    assert.equal((await account(bank)).balance,String(Number(before.balance)-60)+".00");
    assert.equal(await assets(),total);
    assert.equal((await rows("select count(*)::int n from financial_goal_events where transfer_id=$1",[id]))[0].n,2);
    const bad=randomUUID();
    const bankBefore=await account(bank);
    await assert.rejects(contribute(bad,"10",allocations),{code:"22023"});
    assert.equal((await rows("select id from transfers where id=$1",[bad])).length,0);
    assert.deepEqual(await account(bank),bankBefore);
    await assert.rejects(contribute(randomUUID(),"900",[allocations[0]]),{code:"22023"});
  });

  await t.test("liberação, realocação, despesa realizada e redução posterior do saldo",async()=>{
    const value=await assets();
    await mutate("release",{goal_id:home,account_id:bank,amount:"20"});
    await mutate("move",{goal_id:travel,account_id:wallet,amount:"20",destination_id:home});
    assert.equal((await rows("select sum(delta)::text total from financial_goal_events where kind='move'"))[0].total,"0.00");
    assert.equal(await assets(),value);
    const [{id:expense}]=await rows("insert into transactions(kind,description,amount,date,status,settled_date,account_id) values('expense','Uso',760,current_date,'paid',current_date,$1) returning id",[bank]);
    assert.ok(Number((await account(bank)).shortfall)>0);
    const withExpense=await assets();
    await mutate("use",{goal_id:home,account_id:bank,amount:"10",expense_id:expense});
    assert.equal(await assets(),withExpense);
    assert.equal((await rows("select sum(delta)::text total from financial_goal_events where expense_id=$1",[expense]))[0].total,"-10.00");
    const [{id:card}]=await rows("insert into credit_cards(name,credit_limit,closing_day,due_day) values('Cartão',500,20,5) returning id");
    const [{id:category}]=await rows("select id from categories where kind='expense' limit 1");
    const purchase=randomUUID();
    await rows("select credit_record_purchase($1,$2,'Compra',30,current_date,$3,null)",[purchase,card,category]);
    await mutate("use",{goal_id:home,account_id:bank,amount:"15",purchase_id:purchase});
    assert.equal((await rows("select available from financial_goal_expenses(current_date) where id=$1",[purchase]))[0].available,"15.00");
  });

  await t.test("recorrência em previsão não reserva e confirmação é atômica",async()=>{
    await rows("update accounts set initial_balance=2000 where id=$1",[bank]);
    const rule=randomUUID();
    await rows("select recurring_create_contribution($1,'Mensal',40,current_date,null,1,'monthly',1,'days',false,$2,$3,'')",[rule,bank,wallet]);
    await mutate("series",{goal_id:home,rule_id:rule,amount:"20"});
    await mutate("series",{goal_id:travel,rule_id:rule,amount:"25"});
    const [{id:occurrence}]=await rows("select id from recurring_occurrence_feed where rule_id=$1",[rule]);
    assert.equal((await rows("select id from transfers where id=$1",[occurrence])).length,0);
    await assert.rejects(rows("select recurring_post($1,40,current_date)",[occurrence]),{code:"22023"});
    assert.equal((await rows("select state from recurring_occurrence_feed where id=$1",[occurrence]))[0].state,"scheduled");
    assert.equal((await rows("select id from transfers where id=$1",[occurrence])).length,0);
    await mutate("series",{goal_id:travel,rule_id:rule,amount:"15"});
    await rows("select recurring_post($1,40,current_date)",[occurrence]);
    await rows("select recurring_post($1,40,current_date)",[occurrence]);
    assert.equal((await rows("select sum(delta)::text total from financial_goal_events where transfer_id=$1",[occurrence]))[0].total,"35.00");
  });

  await t.test("conclusão, arquivamento, cancelamento e caixa livre sem dupla dedução",async()=>{
    const history=await events();
    const amountBefore=await goalReserved(home);
    await mutate("status",{goal_id:home,status:"completed"});
    assert.equal(await goalReserved(home),amountBefore);
    assert.ok(goalMetrics({...settings,status:"completed"},history.filter((row)=>row.goal_id===home),month,0n,today).used>0n);
    await assert.rejects(mutate("status",{goal_id:home,status:"archived"}),{code:"22023"});
    await mutate("status",{goal_id:home,status:"archived",disposition:"keep"});
    assert.equal(await goalReserved(home),amountBefore);
    const cash=goalAccountTotals(await rows("select * from financial_goal_availability(current_date)"));
    const stock=Number((await account(bank)).balance)+Number((await account(concurrencyBank)).balance);
    assert.equal(cash.availableCash,BigInt(stock*100)-cash.reservedFromCash);
    assert.ok(cash.reserved>cash.reservedFromCash);
    await mutate("status",{goal_id:home,status:"cancelled",disposition:"move",destination_id:travel});
    assert.equal(await goalReserved(home),"0.00");
    await mutate("status",{goal_id:travel,status:"cancelled",disposition:"release"});
    assert.equal(await goalReserved(travel),"0.00");
    assert.ok((await events()).length>history.length);
  });

  await t.test("RLS e chaves compostas isolam objetivos, contas, despesas e aportes",async()=>{
    await assert.rejects(create("Alheia",{account_id:foreignAccount}),{code:"22023"});
    await assert.rejects(rows("update financial_goals set target=999 where id=$1",[home]),{code:"42501"});
    await login(second);
    assert.deepEqual(await rows("select id from financial_goals"),[]);
    assert.deepEqual(await events(),[]);
    await assert.rejects(mutate("reserve",{goal_id:home,account_id:foreignAccount,amount:"1"}),{code:"42501"});
    const mine=await create("Só minha");
    await assert.rejects(mutate("reserve",{goal_id:mine,transfer_id:prior,amount:"1"}),{code:"22023"});
  });
});
