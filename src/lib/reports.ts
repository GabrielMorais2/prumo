import { cents } from "./money.ts";
import { percentage } from "./investments.ts";
import type { Category } from "./types";

export type DateRange={start:string;end:string};
export type ReportFilters={account:string;card:string;category:string;kind:string;status:string;timing:"actual"|"forecast"|"all"};
export const defaultReportFilters:ReportFilters={account:"all",card:"all",category:"all",kind:"all",status:"all",timing:"actual"};
export type ReportMonth={
  month:string;income:string;expenses:string;contributions:string;redemptions:string;returns:string;incorporated:string;transfers:string;
  fixed:string;variable:string;unclassified:string;available_income:string;available_expenses:string;available_investment:string;
};
export type ReportData={months:ReportMonth[];ranks:{group_type:"category"|"account"|"card";id:string|null;amount:string}[]};
export type WealthPoint={observed_on:string;gross:string;net:string;available:string};
export type BudgetPoint={month:string;planned:string;actual:string;committed:string};

export function monthAt(anchor:string,offset=0){
  const date=new Date(anchor.slice(0,7)+"-01T12:00:00Z");
  date.setUTCMonth(date.getUTCMonth()+offset);
  return date.toISOString().slice(0,10);
}
export function monthEnd(anchor:string){
  const date=new Date(monthAt(anchor,1)+"T12:00:00Z");
  date.setUTCDate(0);
  return date.toISOString().slice(0,10);
}
export function reportRange(anchor:string,span:string):DateRange{
  return {start:span==="year"?anchor.slice(0,4)+"-01-01":monthAt(anchor,-(Number(span)-1)),end:monthEnd(anchor)};
}
export function previousReportRange(range:DateRange):DateRange{
  const end=new Date(range.start+"T12:00:00Z");
  if(range.start.endsWith("-01")&&range.end===monthEnd(range.end)){
    const size=monthDistance(range.start,range.end)+1;
    return {start:monthAt(range.start,-size),end:monthEnd(monthAt(range.start,-1))};
  }
  const start=new Date(end.getTime()-(new Date(range.end+"T12:00:00Z").getTime()-end.getTime())-86400000);
  end.setUTCDate(end.getUTCDate()-1);
  return {start:start.toISOString().slice(0,10),end:end.toISOString().slice(0,10)};
}
export function monthDistance(from:string,to:string){
  return (Number(to.slice(0,4))-Number(from.slice(0,4)))*12+Number(to.slice(5,7))-Number(from.slice(5,7));
}
export function validReportRange(range:DateRange){
  const dates=[range.start,range.end].map((value)=>new Date(value+"T00:00:00Z"));
  if(!dates.every((date,index)=>Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===[range.start,range.end][index]))return false;
  const days=(dates[1].getTime()-dates[0].getTime())/86400000;
  return days>=0&&days<=365;
}

export const shortMonth=new Intl.DateTimeFormat("pt-BR",{month:"short",year:"2-digit",timeZone:"UTC"});
export const fullMonth=new Intl.DateTimeFormat("pt-BR",{month:"long",year:"numeric",timeZone:"UTC"});
export const monthLabel=(day:string)=>shortMonth.format(new Date(day+"T12:00:00Z"));
export const longMonth=(day:string)=>fullMonth.format(new Date(day+"T12:00:00Z"));

export function reportTotals(rows:ReportMonth[]){
  return rows.reduce((sum,row)=>({
    income:sum.income+cents(row.income),expenses:sum.expenses+cents(row.expenses),
    netInvestment:sum.netInvestment+cents(row.contributions)-cents(row.redemptions),
    contributions:sum.contributions+cents(row.contributions),redemptions:sum.redemptions+cents(row.redemptions),
    returns:sum.returns+cents(row.returns),incorporated:sum.incorporated+cents(row.incorporated),transfers:sum.transfers+cents(row.transfers),
    fixed:sum.fixed+cents(row.fixed),variable:sum.variable+cents(row.variable),unclassified:sum.unclassified+cents(row.unclassified),
    freeIncome:sum.freeIncome+cents(row.available_income),freeExpenses:sum.freeExpenses+cents(row.available_expenses),
    freeInvestment:sum.freeInvestment+cents(row.available_investment),
  }),{income:0n,expenses:0n,netInvestment:0n,contributions:0n,redemptions:0n,returns:0n,incorporated:0n,transfers:0n,
    fixed:0n,variable:0n,unclassified:0n,freeIncome:0n,freeExpenses:0n,freeInvestment:0n});
}

export function periodComparison(current:bigint,previous?:bigint){
  if(previous===undefined)return null;
  const difference=current-previous;
  return {difference, rate: previous>0n?percentage(difference,previous):null};
}
export function incomeAllocation(income:bigint,expenses:bigint,investment:bigint){
  const free=income-expenses-investment;
  return {free,apportion:income>0n&&expenses>=0n&&investment>=0n&&free>=0n};
}
export type Rank={id:string;label:string;amount:bigint;color?:string};

export function expenseRanking(data:ReportData,categories:Category[],leaves=false,filter?:string):Rank[]{
  const map=new Map(categories.map((row)=>[row.id,row]));
  const totals=new Map<string,Rank>();
  for(const row of data.ranks){
    if(row.group_type!=="category")continue;
    const category=map.get(row.id??"");
    const parent=category?.parent_id?map.get(category.parent_id):undefined;
    const scope=leaves||filter&&filter===category?.id?category:parent??category;
    const id=scope?.id??"uncategorized";
    const existing=totals.get(id);
    totals.set(id,{id,label:leaves&&parent?`${parent.name} / ${scope?.name}`:scope?.name??"Sem categoria",
      color:scope?.color,amount:(existing?.amount??0n)+cents(row.amount)});
  }
  return [...totals.values()].sort(compareRank);
}
export function compareRank(a:Rank,b:Rank){
  return a.amount===b.amount?a.label.localeCompare(b.label,"pt-BR"):a.amount>b.amount?-1:1;
}
export function compactCategoryRank(rows:Rank[],max=5){
  const positive=rows.filter((row)=>row.amount>0n);
  const rest=positive.slice(max);
  return {head:rest.length?[...positive.slice(0,max),{id:"other",label:"Outros",amount:rest.reduce((sum,row)=>sum+row.amount,0n)}]:positive,rest};
}
export function reportTransactionsUrl(range:DateRange,filters:Partial<ReportFilters>={},category?:Pick<Category,"id"|"parent_id">){
  const query=new URLSearchParams({aba:"transactions",de:range.start,ate:range.end});
  if(filters.kind&&filters.kind!=="all")query.set("tipo",filters.kind);
  if(filters.account&&filters.account!=="all")query.set("conta",filters.account);
  if(filters.card&&filters.card!=="all")query.set("cartao",filters.card);
  if(filters.status&&filters.status!=="all")query.set("status",filters.status);
  if(filters.timing&&filters.timing!=="all")query.set("momento",filters.timing);
  if(category){
    query.set("categoria",category.parent_id??category.id);
    if(category.parent_id)query.set("subcategoria",category.id);
  }else if(filters.category&&filters.category!=="all"){
    query.set("categoria",filters.category);
  }
  return `/?${query}`;
}
