import { cents, formatCents } from "./money.ts";
import { percentage } from "./investments.ts";
import type { Category } from "./types";

export type BudgetLimit = {
  month:string; category_id:string|null; repeats:boolean; mode:"fixed"|"percentage"; value:string;
  alert_percent:string; income_categories:string[]|null; notes:string;
};
export type BudgetMonth = {
  income_actual:string; income_forecast:string; limits:BudgetLimit[];
  spending:{category_id:string|null;actual:string;future:string}[];
};
export type BudgetAlert = {month:string;category_id:string|null;category_name:string|null;excess:string};
export type BudgetEntry = {id:string;source:"entry"|"installment"|"recurring"};

export function budgetMetrics(data:BudgetMonth,categories:Pick<Category,"id"|"parent_id"|"name">[]) {
  const categoryMap=new Map(categories.map((row)=>[row.id,row]));
  const income=cents(data.income_forecast);
  const configured=new Map(data.limits.map((row)=>[row.category_id,row]));
  const spending=new Map<string|null,{actual:bigint;future:bigint}>();
  let unbudgeted=0n;
  for(const row of data.spending){
    const actual=cents(row.actual);
    const future=cents(row.future);
    const parent=row.category_id?categoryMap.get(row.category_id)?.parent_id:null;
    const scopes=new Set([null,row.category_id,parent??row.category_id]);
    for(const scope of scopes){
      const previous=spending.get(scope);
      spending.set(scope,{actual:(previous?.actual??0n)+actual,future:(previous?.future??0n)+future});
    }
    if(row.category_id===null||(!configured.has(row.category_id)&&(!parent||!configured.has(parent))))unbudgeted+=actual+future;
  }
  const usage=(rule:BudgetLimit)=>{
    const value=cents(rule.value);
    const cap=rule.mode==="percentage"?(income*value+5000n)/10000n:value;
    const {actual,future}=spending.get(rule.category_id)??{actual:0n,future:0n};
    const committed=actual+future;
    const alert=cents(rule.alert_percent);
    const state:"normal"|"attention"|"reached"|"exceeded"=committed>cap?"exceeded":committed===cap&&cap>0n?"reached"
      :cap>0n&&committed*10000n>=cap*alert?"attention":"normal";
    return {rule,cap,actual,future,committed,state,remainingActual:cap-actual,remainingCommitted:cap-committed,
      used:budgetPercentage(actual,cap),committedPercent:budgetPercentage(committed,cap)};
  };
  const rows=data.limits.map(usage);
  const byCategory=new Map(rows.map((row)=>[row.rule.category_id,row]));
  const general=byCategory.get(null);
  const allocated=rows.reduce((sum,row)=>{
    const id=row.rule.category_id;
    const parent=id?categoryMap.get(id)?.parent_id:null;
    return id&&(!parent||!byCategory.has(parent))?sum+row.cap:sum;
  },0n);
  const childLimits=new Map<string,bigint>();
  for(const row of rows){
    const parent=row.rule.category_id?categoryMap.get(row.rule.category_id)?.parent_id:null;
    if(parent)childLimits.set(parent,(childLimits.get(parent)??0n)+row.cap);
  }
  const hierarchyAlerts=[...childLimits].flatMap(([parent,cap])=>{
    const budget=byCategory.get(parent);
    return budget&&cap>budget.cap?[{parent,excess:cap-budget.cap}]:[];
  });
  return {income,actualIncome:cents(data.income_actual),general,rows:rows.filter((row)=>row.rule.category_id!==null),
    spending:spending.get(null)??{actual:0n,future:0n},scopedSpending:spending,allocated,unbudgeted,hierarchyAlerts,
    attention:rows.filter((row)=>row.rule.category_id!==null&&row.state!=="normal")};
}
export type BudgetUsage=ReturnType<typeof budgetMetrics>["rows"][number];

function budgetPercentage(amount:bigint,cap:bigint){
  return cap===0n&&amount>0n?"Acima de zero":percentage(amount,cap);
}

export function budgetPlanning(income:bigint,expenseCap:bigint,investmentGoal:bigint,knownInvestment:bigint,additionalReserves:bigint){
  const investment=investmentGoal>knownInvestment?investmentGoal:knownInvestment;
  return {investment,additionalReserves,margin:income-expenseCap-investment-additionalReserves};
}

export function budgetReserves(month:string,events:{goal_id:string;account_id:string;transfer_id:string|null;kind:string;delta:string;happened_on:string}[],
  goals:{goal:{id:string;account_id:string|null};metrics:{planned:bigint}}[],bankAccounts:ReadonlySet<string>,
  walletAccounts:ReadonlySet<string>,scheduled:ReadonlyMap<string,bigint>){
  const virtualCash=new Map<string,bigint>();
  const investmentDestined=new Map<string,bigint>();
  for(const event of events){
    if(event.happened_on.slice(0,7)!==month.slice(0,7))continue;
    if(!event.transfer_id&&bankAccounts.has(event.account_id)&&event.kind!=="move")
      virtualCash.set(event.goal_id,(virtualCash.get(event.goal_id)??0n)+cents(event.delta));
    if(event.kind==="contribution"&&walletAccounts.has(event.account_id))
      investmentDestined.set(event.goal_id,(investmentDestined.get(event.goal_id)??0n)+cents(event.delta));
  }
  return goals.reduce((sum,{goal,metrics})=>{
    const cash=virtualCash.get(goal.id)??0n;
    const planned=goal.account_id&&bankAccounts.has(goal.account_id)
      ?metrics.planned-(scheduled.get(goal.id)??0n)-(investmentDestined.get(goal.id)??0n):0n;
    const additional=planned>cash?planned:cash;
    return sum+(additional>0n?additional:0n);
  },0n);
}

export function budgetTransactionUrl(month:string,category?:Pick<Category,"id"|"parent_id">){
  const query=new URLSearchParams({aba:"transactions",mes:month.slice(0,7),tipo:"expense"});
  if(category){
    query.set("categoria",category.parent_id??category.id);
    if(category.parent_id)query.set("subcategoria",category.id);
  }
  return `/?${query}`;
}

export function budgetAlertText(rows:BudgetAlert[]){
  if(!rows.length)return "";
  const first=rows[0];
  const month=first.month.slice(0,7).split("-").reverse().join("/");
  return `${first.category_name??"Orçamento geral"} acima do limite em ${formatCents(cents(first.excess))} (${month}).${rows.length>1?` Mais ${rows.length-1} limite(s) excedido(s).`:""}`;
}
