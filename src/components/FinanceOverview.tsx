"use client";

import { useState,type ReactNode } from "react";
import { ArrowDownLeft,ArrowUpRight,ChartNoAxesCombined,CreditCard,Wallet } from "lucide-react";
import { CategoryIcon } from "@/components/CategoryManager";
import { BudgetDashboard } from "@/components/BudgetsWorkspace";
import { ChartCard, ChartEmpty, ChartLink, ExpenseDonut, IncomeDistribution, TimelineChart, WealthChart,seriesColors } from "@/components/ReportCharts";
import { FinancialSummaryCard,FinancialValue } from "@/components/FinancialPresentation";
import { FinanceSelect } from "@/components/FinanceSelect";
import { LoadingSkeleton,Notice,StatusBadge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { cents,formatCents } from "@/lib/money";
import { currentCycle,shortDate,type CreditCard as CreditCardRow,type CreditTotals,type Invoice } from "@/lib/credit";
import { expenseRanking,longMonth,monthAt,monthEnd,periodComparison,reportRange,reportTotals,type DateRange,type ReportData,type WealthPoint } from "@/lib/reports";
import { freeBalance,percentage,type InvestmentMonth,investmentMetrics } from "@/lib/investments";
import { reportParams,useReportQuery,type Commitment,type CommitmentData } from "@/lib/report-client";
import { defaultReportFilters } from "@/lib/reports";
import type { BudgetMonth } from "@/lib/budgets";
import { statusLabels,type Account,type AccountBalance,type Category,type Transaction } from "@/lib/types";
import { investmentLabels } from "@/lib/investments";

export const flowSeries=[
  {id:"income",label:"Receitas",color:seriesColors.income},
  {id:"expenses",label:"Despesas",color:seriesColors.expense},
  {id:"investment",label:"Aportes líquidos",color:seriesColors.investment},
];

export type Recent=Pick<Transaction,"id"|"entry_source"|"description"|"date"|"amount"|"kind"|"status"|"account_id"|"destination_account_id"|"card_id"|"category_id"|"investment_nature">;
type GoalSummary={id:string;name:string;reserved:bigint;target:bigint};
type Props={
  month:string;today:string;asOf:string;revision:number;categories:Category[];accounts:Account[];balances:AccountBalance[];
  cards:CreditCardRow[];limits:CreditTotals[];invoices:Invoice[];recent:Recent[];budget?:BudgetMonth;
  available:bigint;net:bigint;monthInvestment?:InvestmentMonth;
  goals:GoalSummary[];reserved:bigint;availableAfterGoals:bigint;goalAlerts:boolean;
  go:(tab:"accounts"|"cards"|"budgets"|"goals"|"investments"|"reports",id?:string)=>void;
  onEntries:(range:DateRange,category?:string)=>void;
};

export function Comparison({current,previous,caption="mês anterior"}:{current:bigint;previous?:bigint;caption?:string}){
  const change=periodComparison(current,previous);
  if(!change)return null;
  const sign=change.difference>0n?"+":"";
  return <span className="text-caption text-muted-foreground">
    <span className="font-medium text-foreground">{change.difference>0n?"↑ ":change.difference<0n?"↓ ":""}
      {sign}{change.rate??formatCents(change.difference)}</span> vs. {caption}
  </span>;
}

export function ReportState({state,children}:{state:{error?:boolean;loading:boolean;retry:()=>void};children:ReactNode}){
  if(state.error)return <div className="space-y-2"><Notice tone="error">Não foi possível carregar esta visualização.</Notice>
    <Button variant="outline" size="sm" onClick={state.retry}>Tentar novamente</Button></div>;
  if(state.loading)return <LoadingSkeleton label="Carregando visualização financeira" />;
  return children;
}

export function flowPoints(data:ReportData|undefined,range:DateRange){
  const byMonth=new Map(data?.months.map((row)=>[row.month,row]));
  const points=[];
  for(let date=monthAt(range.start);date<=range.end;date=monthAt(date,1)){
    const row=byMonth.get(date);
    points.push({key:date,label:longMonth(date),values:row?[cents(row.income),cents(row.expenses),cents(row.contributions)-cents(row.redemptions)]:[null,null,null]});
  }
  return points;
}

function monthView(data:ReportData|undefined,month:string){
  return data?.months.find((row)=>row.month===month);
}

export default function FinanceOverview(props:Props & {hidden?:string[]}){
 const show=(key:string)=>!props.hidden?.includes(key);
  const {month,today,asOf,revision,categories,accounts,balances,cards,limits,invoices,recent,budget,available,net,
    monthInvestment,goals,reserved,availableAfterGoals,goalAlerts,go,onEntries}=props;
  const [window,setWindow]=useState("6");
  const range=reportRange(month,window);
  const full=reportRange(month,"12");
  const currentRange={start:month,end:monthEnd(month)};
  const trend=useReportQuery<ReportData>("finance_report",show("charts")?reportParams(full,asOf,defaultReportFilters):null,revision);
  const spending=useReportQuery<ReportData>("finance_report",reportParams(currentRange,asOf,defaultReportFilters),revision);
  const history=useReportQuery<WealthPoint[]>("finance_wealth_history",{
    p_start:full.start,p_end:asOf<full.start?full.start:asOf,
  },revision);
  const commitments=useReportQuery<CommitmentData>("finance_report_commitments",show("due")?{p_today:today}:null,revision);
  const current=reportTotals(spending.data?.months??[]);
  const free=freeBalance(current.income-current.expenses,monthInvestment);
  const previous=monthView(trend.data,monthAt(month,-1));
  const previousWealth=history.data?.find((row)=>row.observed_on.slice(0,7)===monthAt(month,-1).slice(0,7));
  const points=history.data?.filter((point)=>point.observed_on>=range.start)??[];
  const activePoint=points.find((point)=>point.observed_on.slice(0,7)===month.slice(0,7));
  const shownNet=asOf===today&&month===monthAt(today)?net:activePoint?cents(activePoint.net):null;
  const before=points.at(-2);
  const latest=points.at(-1);
  const accountMap=new Map(accounts.map((row)=>[row.id,row]));
  const cardMap=new Map(cards.map((row)=>[row.id,row]));
  const categoryMap=new Map(categories.map((row)=>[row.id,row]));
  const balanceMap=new Map(balances.map((row)=>[row.account_id,cents(row.accumulated)]));
  const orderedAccounts=accounts.filter((row)=>!row.archived_at).sort((a,b)=>{
    const left=balanceMap.get(a.id)??0n,right=balanceMap.get(b.id)??0n;
    return left===right?a.name.localeCompare(b.name):left>right?-1:1;
  }).slice(0,4);
  const investment=investmentMetrics(monthInvestment);
  return <div className="space-y-5">
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Indicadores principais">
      <FinancialSummaryCard label="Saldo disponível" value={available} icon={Wallet} tone="balance">
        <p>Contas disponíveis · {shortDate(asOf)}</p><Comparison current={available} previous={previousWealth?cents(previousWealth.available):undefined} caption={previousWealth?shortDate(previousWealth.observed_on):undefined} />
      </FinancialSummaryCard>
      <ReportState state={spending}><FinancialSummaryCard label="Receitas do mês" value={current.income} icon={ArrowUpRight} tone="income">
        <p>Receitas reconhecidas</p><Comparison current={current.income} previous={previous?cents(previous.income):undefined} />
      </FinancialSummaryCard>
      </ReportState>
      <ReportState state={spending}><FinancialSummaryCard label="Despesas do mês" value={current.expenses} icon={ArrowDownLeft} tone="expense">
        <p>Despesas líquidas de estornos</p><Comparison current={current.expenses} previous={previous?cents(previous.expenses):undefined} />
      </FinancialSummaryCard>
      </ReportState>
      <FinancialSummaryCard label="Investimentos do mês" value={investment.net} icon={ChartNoAxesCombined} tone="brand">
        <p>Aportes menos resgates realizados</p><Comparison current={investment.net} previous={previous?cents(previous.contributions)-cents(previous.redemptions):undefined} />
      </FinancialSummaryCard>
    </section>
    {!show("charts")&&<div className="grid gap-3 sm:grid-cols-2"><ChartCard title="Patrimônio líquido">{shownNet===null?"Sem posição neste mês":formatCents(shownNet)}</ChartCard><ChartCard title="Saldo livre mensal"><ReportState state={spending}>{formatCents(free)}</ReportState></ChartCard></div>}
    {show("charts")&&<><section className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
      <ChartCard title="Fluxo financeiro" description="Receitas, despesas e aportes líquidos por competência."
        action={<FinanceSelect id="overview-history" label="Janela do gráfico" value={window} onChange={setWindow}
          options={[{value:"3",label:"Últimos 3 meses"},{value:"6",label:"Últimos 6 meses"},{value:"12",label:"Últimos 12 meses"},{value:"year",label:"Ano do período"}]} />}>
        <ReportState state={trend}><TimelineChart points={flowPoints(trend.data,range)} series={flowSeries}
          onPoint={(point)=>onEntries({start:point.key,end:monthEnd(point.key)})} /></ReportState>
      </ChartCard>
      <ChartCard title="Despesas por categoria" description="Despesas realizadas no mês selecionado.">
        <ReportState state={spending}><ExpenseDonut rows={spending.data?expenseRanking(spending.data,categories):[]}
          onCategory={(id)=>onEntries(currentRange,id)} /></ReportState>
      </ChartCard>
    </section>
    <section className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
      <ChartCard title="Evolução patrimonial" description="Patrimônio líquido nas datas com registros suficientes."
        action={<ChartLink onClick={()=>go("reports","wealth")}>Ver relatório</ChartLink>}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">{shownNet===null?<p className="text-sm text-muted-foreground">Sem posição consolidada neste mês.</p>:<FinancialValue value={shownNet} />}
          {latest&&before&&<Comparison current={cents(latest.net)} previous={cents(before.net)} caption={shortDate(before.observed_on)} />}</div>
        <ReportState state={history}><WealthChart points={points}/></ReportState>
      </ChartCard>
      <ChartCard title="Distribuição da renda">
        <ReportState state={spending}><IncomeDistribution income={current.freeIncome} expenses={current.freeExpenses} investment={current.freeInvestment} /></ReportState>
        {spending.data&&<div className="border-t border-divider pt-3 text-sm"><span className="text-muted-foreground">Saldo livre mensal </span><strong className="tabular-nums">{formatCents(free)}</strong></div>}
      </ChartCard>
    </section>
    </>}<section className="grid items-start gap-4 lg:grid-cols-2">
      {(show("accounts")||show("cards"))&&<ChartCard title="Contas e cartões" description="Posição atual" action={<ChartLink onClick={()=>go("accounts")}>Contas</ChartLink>}>
        {!orderedAccounts.length&&!cards.some((card)=>!card.archived_at)&&<ChartEmpty>Cadastre contas e cartões para acompanhar os saldos aqui.</ChartEmpty>}
        <ul className="divide-y divide-divider">
          {show("accounts")&&orderedAccounts.map((row)=><li key={row.id}><button type="button" onClick={()=>go("accounts",row.id)}
            className="flex w-full items-center gap-2 rounded-control py-2 text-left text-sm hover:bg-surface-hover">
            <Wallet className="size-4 shrink-0 text-primary-ink" aria-hidden /><span className="flex-1">{row.name}</span>
            <strong className="tabular-nums">{formatCents(balanceMap.get(row.id)??0n)}</strong>
          </button></li>)}
          {show("cards")&&cards.filter((row)=>!row.archived_at).slice(0,3).map((row)=>{
            const invoice=invoices.find((item)=>item.card_id===row.id&&item.cycle_month===currentCycle(row,today,invoices));
            const limit=limits.find((item)=>item.card_id===row.id);
            return <li key={row.id}><button type="button" onClick={()=>go("cards",row.id)}
              className="flex w-full items-start gap-2 rounded-control py-2 text-left text-sm hover:bg-surface-hover">
              <CreditCard className="mt-0.5 size-4 shrink-0 text-primary-ink" aria-hidden /><span className="min-w-0 flex-1">{row.name}
                {limit&&<span className="block text-caption text-muted-foreground">Disponível {formatCents(cents(limit.available))}</span>}</span>
              <span className="shrink-0 text-right"><strong className="block tabular-nums">{formatCents(cents(invoice?.remaining??"0"))}</strong><span className="text-caption text-muted-foreground">Fatura atual</span></span>
            </button></li>;
          })}
        </ul>
      </ChartCard>}
      {(show("due"))&&<ChartCard title="Próximos compromissos" description="Próximos 30 dias" action={<ChartLink onClick={()=>go("reports","cards")}>Ver projeção</ChartLink>}>
        <ReportState state={commitments}><CommitmentList rows={commitments.data?.next??[]} /></ReportState>
      </ChartCard>}
    </section>
    <section className="grid items-start gap-4 lg:grid-cols-2">
      {show("budget")&&budget&&<BudgetDashboard data={budget} categories={categories} onOpen={()=>go("budgets")} />}
      {(show("goals")||show("investment"))&&<ChartCard title="Metas e investimentos" action={<ChartLink onClick={()=>go("goals")}>Ver metas</ChartLink>}>
        {show("goals")&&<><div className="grid grid-cols-2 gap-3 text-sm"><div><p className="text-caption text-muted-foreground">Reservado hoje</p><FinancialValue value={reserved} /></div>
          <div><p className="text-caption text-muted-foreground">Caixa livre hoje</p><FinancialValue value={availableAfterGoals} /></div></div>
        {goals.length>0&&<ul className="divide-y divide-divider">{goals.map((goal)=><li className="flex justify-between gap-2 py-2 text-sm" key={goal.id}>
          <span>{goal.name}</span><strong>{percentage(goal.reserved,goal.target)}</strong></li>)}</ul>}
        {goalAlerts&&<p className="text-sm text-expense">Há reservas ou destinações que precisam de revisão.</p>}
        </>}{show("investment")&&<div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider pt-2 text-sm">
          <span>Meta mensal de investimento <strong>{monthInvestment?.goal_mode?investment.completion:"Sem meta"}</strong></span>
          <ChartLink onClick={()=>go("investments")}>Investimentos</ChartLink>
        </div>}
      </ChartCard>}
    </section>
    {(show("recent"))&&<ChartCard title="Últimas transações" description={`Registros até ${shortDate(asOf)}`}
      action={<ChartLink onClick={()=>onEntries(currentRange)}>Ver transações do mês</ChartLink>}>
      {!recent.length?<ChartEmpty>As movimentações recentes aparecerão aqui após os primeiros lançamentos.</ChartEmpty>:
        <ul className="divide-y divide-divider">{recent.map((row)=>{
          const category=categoryMap.get(row.category_id??"");
          const place=accountMap.get(row.account_id??"")?.name??cardMap.get(row.card_id??"")?.name;
          const amount=cents(row.amount);
          const movement=row.investment_nature?investmentLabels[row.investment_nature]:null;
          return <li key={`${row.id}:${row.entry_source}`} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-3 text-sm">
            <span className="grid size-9 place-items-center rounded-control bg-surface-secondary">{category?<CategoryIcon category={category} />:
              <Wallet className="size-4 text-primary-ink" aria-hidden />}</span>
            <div className="min-w-0"><p className="break-words font-medium">{row.description}</p>
              <p className="text-caption text-muted-foreground">{[shortDate(row.date),place,movement??category?.name].filter(Boolean).join(" · ")}</p></div>
            <div className="text-right"><strong className={`block tabular-nums ${row.kind==="income"?"text-income":row.kind==="expense"&&amount>0n?"text-expense":"text-foreground"}`}>
              {row.kind==="expense"?formatCents(-amount):formatCents(amount)}</strong>
              {(row.status==="pending"||row.status==="forecast"||row.status==="refunded")&&<StatusBadge status={row.status} label={statusLabels[row.status]} />}</div>
          </li>;
        })}</ul>}
    </ChartCard>}
  </div>;
}

const commitmentLabels={income:"Receita prevista",expense:"Despesa prevista",installment:"Parcela",investment:"Aporte planejado",invoice:"Fatura"};
export function CommitmentList({rows}:{rows:Commitment[]}){
  return rows.length?<ul className="divide-y divide-divider">{rows.map((row)=><li key={row.id} className="flex justify-between gap-2 py-3 text-sm">
    <div><p className="break-words font-medium">{row.description}</p><p className="text-caption text-muted-foreground">{shortDate(row.due_on)} · {commitmentLabels[row.kind]}</p></div>
    <strong className={`shrink-0 tabular-nums ${row.kind==="income"?"text-income":row.kind==="investment"?"text-primary-ink":"text-expense"}`}>{formatCents(cents(row.amount))}</strong>
  </li>)}</ul>:<ChartEmpty>Sem vencimentos conhecidos nos próximos 30 dias.</ChartEmpty>;
}
