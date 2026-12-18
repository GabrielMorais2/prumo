"use client";

import { useState } from "react";
import { ChartNoAxesCombined,CreditCard,DollarSign,Wallet } from "lucide-react";
import { ChartCard,ChartEmpty,ChartLink,ExpenseDonut,Ranking,TimelineChart,WealthChart,seriesColors } from "@/components/ReportCharts";
import { CommitmentList,Comparison,ReportState,flowPoints,flowSeries } from "@/components/FinanceOverview";
import { FinanceSelect } from "@/components/FinanceSelect";
import { FinancialSummaryCard,FinancialValue } from "@/components/FinancialPresentation";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cents } from "@/lib/money";
import { percentage } from "@/lib/investments";
import { shortDate,type CreditCard as CreditCardRow,type CreditTotals,type Invoice } from "@/lib/credit";
import { type Goal, type GoalEvent } from "@/lib/financial-goals";
import {
  compareRank,defaultReportFilters,expenseRanking,longMonth,monthAt,monthEnd,previousReportRange,reportRange,reportTotals,validReportRange,
  type BudgetPoint,type DateRange,type Rank,type ReportData,type ReportFilters,type WealthPoint,
} from "@/lib/reports";
import { reportParams,useReportQuery,type CommitmentData } from "@/lib/report-client";
import { statusLabels,type Account,type AccountBalance,type Category } from "@/lib/types";

const tabs=[{id:"summary",label:"Visão geral"},{id:"income",label:"Receitas e despesas"},
  {id:"wealth",label:"Patrimônio e investimentos"},{id:"cards",label:"Cartões e compromissos"}] as const;
type ReportTab=(typeof tabs)[number]["id"];
const periods=[{value:"1",label:"Mensal"},{value:"3",label:"Trimestral"},{value:"6",label:"Semestral"},
  {value:"12",label:"12 meses"},{value:"year",label:"Ano do período"},{value:"custom",label:"Personalizado"}];

type Props={
  selected:string;onTab:(tab:ReportTab)=>void;month:string;today:string;revision:number;
  accounts:Account[];categories:Category[];cards:CreditCardRow[];limits:CreditTotals[];invoices:Invoice[];
  goals:Goal[];events:GoalEvent[];obligations:bigint;activePlans:{id:string;cardId:string|null;amount:bigint}[];
  onEntries:(range:DateRange,filter:ReportFilters,category?:string,cutoff?:string)=>void;
  onInvestments:()=>void;onCards:()=>void;
};

export default function ReportsWorkspace(props:Props){
  const {selected,onTab,month,today,revision,accounts,categories,cards,limits,invoices,goals,events,obligations,activePlans,
    onEntries,onInvestments,onCards}=props;
  const tab=tabs.find((item)=>item.id===selected)?.id??"summary";
  const [span,setSpan]=useState("6");
  const [custom,setCustom]=useState<DateRange>(()=>reportRange(month,"3"));
  const [filters,setFilters]=useState(defaultReportFilters);
  const [goalId,setGoalId]=useState("all");
  const range=span==="custom"?custom:reportRange(month,span);
  const valid=validReportRange(range);
  const cutoff=range.end<today?range.end:today;
  const effective=tab==="wealth"?defaultReportFilters:tab==="cards"?{...defaultReportFilters,card:filters.card,timing:filters.timing}:filters;
  const prior=valid?previousReportRange(range):range;
  const report=useReportQuery<ReportData>("finance_report",valid?reportParams(range,cutoff,effective):null,revision);
  const comparison=useReportQuery<ReportData>("finance_report",valid&&tab==="summary"?reportParams(prior,cutoff,effective):null,revision);
  const history=useReportQuery<WealthPoint[]>("finance_wealth_history",valid&&tab==="wealth"?{p_start:range.start,p_end:range.end<today?range.end:today}:null,revision);
  const budgets=useReportQuery<BudgetPoint[]>("finance_report_budgets",valid&&tab==="income"?{p_start:range.start,p_end:range.end,p_as_of:cutoff}:null,revision);
  const commitments=useReportQuery<CommitmentData>("finance_report_commitments",tab==="cards"?{p_today:today,p_card:effective.card==="all"?null:effective.card}:null,revision);
  const latest=history.data?.at(-1);
  const walletBalances=useReportQuery<AccountBalance[]>("finance_balances",latest?{p_as_of:latest.observed_on,p_horizon:latest.observed_on}:null,revision);
  const data=report.data??{months:[],ranks:[]};
  const amounts=reportTotals(data.months);
  const previous=reportTotals(comparison.data?.months??[]);
  const hasPrevious=Boolean(comparison.data?.months.length);
  const result=amounts.income-amounts.expenses;
  const previousResult=previous.income-previous.expenses;
  const categoryRanking=expenseRanking(data,categories,false,effective.category==="all"?undefined:effective.category);
  const categoryLeaves=expenseRanking(data,categories,true).filter((row)=>categories.find((item)=>item.id===row.id)?.parent_id);
  const accountRank=dimensionRank(data,"account",accounts);
  const cardRank=dimensionRank(data,"card",cards);
  const currentPlans=activePlans.filter((row)=>effective.card==="all"||row.cardId===effective.card);
  const used=limits.reduce((sum,row)=>sum+(effective.card==="all"||row.card_id===effective.card?cents(row.used):0n),0n);
  const creditLimit=cards.reduce((sum,row)=>sum+(!row.archived_at&&(effective.card==="all"||row.id===effective.card)?cents(row.credit_limit):0n),0n);
  const invoiceSeries=new Map<string,[bigint,bigint,bigint]>();
  const firstCycle=valid?monthAt(range.start):null;
  if(tab==="cards"&&firstCycle)for(const invoice of invoices){
    if(invoice.cycle_month<firstCycle||invoice.cycle_month>range.end
      ||effective.card!=="all"&&invoice.card_id!==effective.card)continue;
    const total=invoiceSeries.get(invoice.cycle_month)??[0n,0n,0n];
    invoiceSeries.set(invoice.cycle_month,[total[0]+cents(invoice.purchases)-cents(invoice.refunds),
      total[1]+cents(invoice.payments),total[2]+cents(invoice.remaining)]);
  }
  const goalPoints=goalTimeline(events,range,goalId);
  const goCategory=(id:string)=>onEntries(range,{...effective,kind:"expense"},id,cutoff);
  const update=(field:keyof ReportFilters,value:string)=>setFilters((state)=>({...state,[field]:value}));

  return <div className="space-y-5">
    <p className="text-sm text-muted-foreground">Compare períodos e explore receitas, gastos, patrimônio e compromissos.</p>
    <nav aria-label="Relatórios financeiros" className="flex flex-wrap gap-1 border-b border-divider pb-2">
      {tabs.map((item)=><Button key={item.id} type="button" variant="ghost" aria-current={tab===item.id?"page":undefined}
        className={tab===item.id?"bg-primary-subtle text-primary-ink":undefined} onClick={()=>onTab(item.id)}>{item.label}</Button>)}
    </nav>
    <Card className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
      <FinanceSelect id="report-period" label="Período" value={span} onChange={setSpan} options={periods} />
      {span==="custom"&&<>
        <div className="space-y-2"><Label htmlFor="report-start">De</Label><Input type="date" id="report-start" value={custom.start}
          onChange={(event)=>setCustom((value)=>({...value,start:event.target.value}))} /></div>
        <div className="space-y-2"><Label htmlFor="report-end">Até</Label><Input type="date" id="report-end" value={custom.end}
          onChange={(event)=>setCustom((value)=>({...value,end:event.target.value}))} /></div>
      </>}
      {tab!=="wealth"&&<FinanceSelect id="report-timing" label="Movimentações" value={filters.timing} onChange={(value)=>update("timing",value)}
        options={[{value:"actual",label:"Realizadas"},{value:"forecast",label:"A realizar"},{value:"all",label:"Realizadas e a realizar"}]} />}
      {tab!=="wealth"&&<FinanceSelect id="report-card" label="Cartão" value={filters.card} onChange={(value)=>update("card",value)}
        options={[{value:"all",label:"Todos"},...cards.map((row)=>({value:row.id,label:row.name}))]} />}
      {(tab==="summary"||tab==="income")&&<>
        <FinanceSelect id="report-account" label="Conta financeira" value={filters.account} onChange={(value)=>update("account",value)}
          options={[{value:"all",label:"Todas"},...accounts.map((row)=>({value:row.id,label:row.name}))]} />
        <FinanceSelect id="report-category" label="Categoria ou subcategoria" value={filters.category} onChange={(value)=>update("category",value)}
          options={[{value:"all",label:"Todas"},...categories.map((row)=>({value:row.id,
            label:row.parent_id?`${categories.find((parent)=>parent.id===row.parent_id)?.name} / ${row.name}`:row.name}))]} />
        <FinanceSelect id="report-kind" label="Tipo" value={filters.kind} onChange={(value)=>update("kind",value)}
          options={[{value:"all",label:"Todos"},{value:"income",label:"Receitas"},{value:"expense",label:"Despesas"},
            {value:"transfer",label:"Transferências"},{value:"contribution",label:"Aportes"},{value:"redemption",label:"Resgates"},
            {value:"investment_return",label:"Rendimentos"}]} />
        <FinanceSelect id="report-status" label="Status" value={filters.status} onChange={(value)=>update("status",value)}
          options={[{value:"all",label:"Todos"},...Object.entries(statusLabels).map(([value,label])=>({value,label}))]} />
      </>}
    </Card>
    {valid?<div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <p className="text-muted-foreground">{shortDate(range.start)} a {shortDate(range.end)}</p>
      <ChartLink onClick={()=>onEntries(range,effective,undefined,cutoff)}>Abrir período em Transações</ChartLink>
    </div>:<Notice tone="error">Escolha um período válido de até 366 dias.</Notice>}
    {valid&&tab==="summary"&&<ReportState state={report}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <FinancialSummaryCard label="Receitas acumuladas" value={amounts.income} icon={DollarSign} tone="income">
          <Comparison current={amounts.income} previous={hasPrevious?previous.income:undefined} caption="período anterior" />
        </FinancialSummaryCard>
        <FinancialSummaryCard label="Despesas acumuladas" value={amounts.expenses} icon={Wallet} tone="expense">
          <Comparison current={amounts.expenses} previous={hasPrevious?previous.expenses:undefined} caption="período anterior" />
        </FinancialSummaryCard>
        <FinancialSummaryCard label="Aportes líquidos" value={amounts.netInvestment} icon={ChartNoAxesCombined}>
          <Comparison current={amounts.netInvestment} previous={hasPrevious?previous.netInvestment:undefined} caption="período anterior" />
        </FinancialSummaryCard>
        <FinancialSummaryCard label="Resultado financeiro" value={result} icon={Wallet} tone="balance">
          <p>Taxa de economia {percentage(result,amounts.income)}</p>
          <Comparison current={result} previous={hasPrevious?previousResult:undefined} caption="período anterior" />
        </FinancialSummaryCard>
      </div>
      <ChartCard title="Evolução financeira mensal" description="Despesas líquidas de estornos e aportes líquidos de resgates.">
        <TimelineChart points={flowPoints(data,range)} series={flowSeries} onPoint={(point)=>onEntries(withinMonth(range,point.key),effective,undefined,cutoff)} />
      </ChartCard>
      <ChartCard title="Comparação entre períodos" description={`Período anterior · ${shortDate(prior.start)} a ${shortDate(prior.end)}`}>
        <ReportState state={comparison}>{hasPrevious?<div className="grid gap-3 sm:grid-cols-3">
          <Fact label="Receitas anteriores" value={previous.income} /><Fact label="Despesas anteriores" value={previous.expenses} />
          <Fact label="Resultado anterior" value={previousResult} />
        </div>:<ChartEmpty>Sem movimentações comparáveis no período anterior.</ChartEmpty>}</ReportState>
        {effective.kind==="transfer"&&<Fact label="Transferências patrimoniais e comuns" value={amounts.transfers} />}
      </ChartCard>
    </ReportState>}
    {valid&&tab==="income"&&<ReportState state={report}>
      <ChartCard title="Evolução de receitas e despesas">
        <TimelineChart points={flowPoints(data,range).map((point)=>({...point,values:point.values.slice(0,2)}))} series={flowSeries.slice(0,2)}
          onPoint={(point)=>onEntries(withinMonth(range,point.key),effective)} />
      </ChartCard>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <ChartCard title="Despesas por categoria"><ExpenseDonut rows={categoryRanking} onCategory={goCategory}/></ChartCard>
        <ChartCard title="Ranking de gastos"><Ranking rows={categoryRanking} onRow={goCategory}/></ChartCard>
        <ChartCard title="Gastos por subcategoria"><Ranking rows={categoryLeaves} onRow={goCategory}/></ChartCard>
        <ChartCard title="Gastos por conta"><Ranking rows={accountRank} onRow={(id)=>onEntries(range,{...effective,kind:"expense",account:id},undefined,cutoff)}/></ChartCard>
      </div>
      <ChartCard title="Despesas fixas e variáveis" description="Classificação das séries recorrentes registradas.">
        <div className="grid gap-3 sm:grid-cols-3"><Fact label="Fixas identificadas" value={amounts.fixed} />
          <Fact label="Variáveis identificadas" value={amounts.variable} /><Fact label="Sem classificação" value={amounts.unclassified} /></div>
      </ChartCard>
      <ChartCard title="Orçamento planejado e realizado" description="Totais dos meses completos, considerando o orçamento geral.">
        <ReportState state={budgets}><TimelineChart points={(budgets.data??[]).map((row)=>({key:row.month,label:longMonth(row.month),
          values:[cents(row.planned),cents(row.actual),cents(row.committed)]}))}
          series={[{id:"planned",label:"Planejado",color:seriesColors.neutral},{id:"actual",label:"Realizado",color:seriesColors.expense},
            {id:"committed",label:"Comprometido",color:seriesColors.investment}]} /></ReportState>
      </ChartCard>
    </ReportState>}
    {valid&&tab==="wealth"&&<>
      <ChartCard title="Patrimônio bruto e líquido" description={latest?`Posição em ${shortDate(latest.observed_on)}`:"Posições em datas com saldos e obrigações conhecidos."}>
        <ReportState state={history}>
          {latest&&<div className="grid gap-3 sm:grid-cols-2"><Fact label="Patrimônio bruto" value={cents(latest.gross)} />
            <Fact label="Patrimônio líquido" value={cents(latest.net)} /></div>}
          <WealthChart points={history.data??[]}/>
        </ReportState>
      </ChartCard>
      <ReportState state={report}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Fact label="Aportes" value={amounts.contributions}/><Fact label="Resgates" value={amounts.redemptions}/>
          <Fact label="Rendimentos como receita" value={amounts.returns}/><Fact label="Rendimentos incorporados ao saldo" value={amounts.incorporated}/><div><p className="text-sm text-muted-foreground">Taxa de investimento no período</p>
            <strong>{percentage(amounts.netInvestment,amounts.income)}</strong></div>
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <ChartCard title="Aportes e resgates mensais">
            <TimelineChart points={data.months.map((row)=>({key:row.month,label:`${longMonth(row.month)} · taxa ${percentage(cents(row.contributions)-cents(row.redemptions),cents(row.income))}`,
              values:[cents(row.contributions),cents(row.redemptions),cents(row.returns)]}))}
              series={[{id:"in",label:"Aportes",color:seriesColors.investment},{id:"out",label:"Resgates",color:seriesColors.expense},
                {id:"return",label:"Rendimentos",color:seriesColors.income}]} />
          </ChartCard>
          <ChartCard title="Distribuição dos investimentos" action={<ChartLink onClick={onInvestments}>Investimentos</ChartLink>}>
            <ReportState state={walletBalances}><Ranking rows={portfolioRank(walletBalances.data??[],accounts)} /></ReportState>
          </ChartCard>
        </div>
      </ReportState>
      <ChartCard title="Evolução das metas" description="Saldos virtuais em meses com movimentação registrada."
        action={<FinanceSelect id="report-goal" label="Objetivo" value={goalId} onChange={setGoalId} options={[
          {value:"all",label:"Todas as metas"},...goals.map((goal)=>({value:goal.id,label:goal.name}))]} />}>
        <TimelineChart mode="area" points={goalPoints} series={[{id:"reserved",label:"Valor reservado",color:seriesColors.wealth}]} />
      </ChartCard>
    </>}
    {valid&&tab==="cards"&&<>
      <div className="grid gap-3 sm:grid-cols-3">
        <FinancialSummaryCard label="Limite utilizado hoje" value={used} icon={CreditCard} tone="credit"><p>{percentage(used,creditLimit)} do limite cadastrado</p></FinancialSummaryCard>
        <FinancialSummaryCard label="Obrigações existentes hoje" value={effective.card==="all"?obligations:used} icon={Wallet} />
        <FinancialSummaryCard label="Saldo dos parcelamentos ativos" value={currentPlans.reduce((sum,row)=>sum+row.amount,0n)} icon={CreditCard}>
          <p>{currentPlans.length} parcelamento(s) com saldo</p></FinancialSummaryCard>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <ChartCard title="Evolução das faturas" description="Valores por ciclo. Pago e em aberto refletem a posição atual."
          action={<ChartLink onClick={onCards}>Cartões</ChartLink>}>
          <TimelineChart points={[...invoiceSeries].sort(([a],[b])=>a.localeCompare(b)).map(([key,values])=>({key,label:longMonth(key),values}))}
            series={[{id:"net",label:"Compras líquidas",color:seriesColors.expense},{id:"paid",label:"Pago",color:seriesColors.income},
              {id:"due",label:"Em aberto",color:seriesColors.investment}]} />
        </ChartCard>
        <ChartCard title="Gastos por cartão">
          <ReportState state={report}><Ranking rows={cardRank} onRow={(id)=>onEntries(range,{...effective,card:id,kind:"expense"},undefined,cutoff)} /></ReportState>
        </ChartCard>
      </div>
      <ChartCard title="Compromissos dos próximos 12 meses" description="Vencimentos registrados a partir de hoje, incluindo faturas previstas e parcelas bancárias.">
        <ReportState state={commitments}>
          <TimelineChart points={(commitments.data?.months??[]).map((row)=>({key:row.month,label:longMonth(row.month),
            values:[cents(row.invoices),cents(row.expenses),cents(row.investments),cents(row.income)]}))}
            series={[{id:"invoice",label:"Faturas",color:seriesColors.investment},{id:"expense",label:"Despesas e parcelas",color:seriesColors.expense},
              {id:"investment",label:"Aportes",color:seriesColors.secondary},{id:"income",label:"Receitas",color:seriesColors.income}]} />
        </ReportState>
      </ChartCard>
      <ChartCard title="Vencimentos mais próximos"><ReportState state={commitments}><CommitmentList rows={commitments.data?.next??[]} /></ReportState></ChartCard>
    </>}
  </div>;
}

function Fact({label,value}:{label:string;value:bigint}){
  return <div className="rounded-control bg-surface-secondary p-3"><p className="text-caption text-muted-foreground">{label}</p><FinancialValue value={value} /></div>;
}
function withinMonth(range:DateRange,month:string):DateRange{
  const end=monthEnd(month);
  return {start:month<range.start?range.start:month,end:end>range.end?range.end:end};
}
function dimensionRank(data:ReportData,type:"account"|"card",rows:{id:string;name:string;color?:string}[]):Rank[]{
  const names=new Map(rows.map((row)=>[row.id,row]));
  return data.ranks.filter((row)=>row.group_type===type).map((row)=>{
    const item=names.get(row.id??"");
    return {id:row.id??"none",label:item?.name??"Sem conta bancária",color:item?.color,amount:cents(row.amount)};
  }).sort(compareRank);
}
function portfolioRank(balances:AccountBalance[],accounts:Account[]):Rank[]{
  const map=new Map(balances.map((row)=>[row.account_id,cents(row.accumulated)]));
  return accounts.filter((account)=>account.type==="investment"&&map.has(account.id)).map((account)=>({
    id:account.id,label:account.name,color:account.color,amount:map.get(account.id)??0n,
  })).sort(compareRank);
}
function goalTimeline(events:GoalEvent[],range:DateRange,goal:string){
  let total=0n;
  const points=new Map<string,{key:string;label:string;values:[bigint]}>();
  for(const event of events){
    if((goal!=="all"&&event.goal_id!==goal)||event.happened_on>range.end)continue;
    total+=cents(event.delta);
    if(event.happened_on<range.start)continue;
    const key=monthAt(event.happened_on);
    points.set(key,{key,label:shortDate(event.happened_on),values:[total]});
  }
  return [...points.values()];
}
