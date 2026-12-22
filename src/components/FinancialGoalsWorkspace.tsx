"use client";

import { useRef, useState, type ComponentProps, type FormEvent } from "react";
import { Car, GraduationCap, House, Plane, Shield, Sofa, Target, Wallet } from "lucide-react";
import { FinanceSelect } from "@/components/FinanceSelect";
import { EntryActions,EntryAmount,EntryForm,EntryNotes,EntryOptions,EntryPicker,FinancialEntryFrame } from "@/components/FinancialEntryForm";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { shortDate } from "@/lib/credit";
import { cents, decimalInput, formatCents } from "@/lib/money";
import { percentage } from "@/lib/investments";
import { financialGoalError, goalEventLabels, groupGoalEvents, goalIcons, goalKinds, goalMetrics, goalStatuses,
  type Goal, type GoalAvailability, type GoalEvent, type GoalFunding, type GoalSeries } from "@/lib/financial-goals";
import type { Series } from "@/lib/recurrences";
import type { Account } from "@/lib/types";
import { supabase } from "@/lib/supabase";

const icons = { target:Target, shield:Shield, house:House, car:Car, plane:Plane, graduation:GraduationCap, wallet:Wallet, sofa:Sofa };
const options = (values:Record<string,string>)=>Object.entries(values).map(([value,label])=>({value,label}));
const monthLabel = (value:string)=>new Intl.DateTimeFormat("pt-BR",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(value));
type Action = "create"|"edit"|"reserve"|"release"|"move"|"use"|"status"|"series";
type Task = { action:Action; goal?:Goal };

export default function FinancialGoalsWorkspace({ goals, events, availability, funding, expenses, accounts, series, links,
  scheduled, month, today, income, investmentPlan, projectedResources, overbooked, onNewContribution, onSaved }: {
  goals:Goal[]; events:GoalEvent[]; availability:GoalAvailability[]; funding:GoalFunding[]; expenses:GoalFunding[];
  accounts:Account[]; series:Series[]; links:GoalSeries[]; scheduled:Map<string,bigint>; month:string; today:string; income:bigint;
  investmentPlan:bigint|null; projectedResources:bigint; overbooked:number;
  onNewContribution:(goal:Goal)=>void; onSaved:()=>void;
}) {
  const [task,setTask]=useState<Task>();
  const [busy,setBusy]=useState(false);
  const [sort,setSort]=useState("priority");
  const [filter,setFilter]=useState("all");
  const groups = groupGoalEvents(events);
  const records = goals.map((goal)=>({ goal, events:groups.get(goal.id)??[], metrics:goalMetrics(goal,groups.get(goal.id)??[],month,income,today) }));
  const total = records.reduce((sum,row)=>({reserved:sum.reserved+row.metrics.reserved,contributed:sum.contributed+row.metrics.contributed,
    planned:sum.planned+max(row.metrics.planned,scheduled.get(row.goal.id)??0n)}),{reserved:0n,contributed:0n,planned:0n});
  const shortfalls = availability.filter((row)=>cents(row.shortfall)>0n);
  const names = new Map(accounts.map((row)=>[row.id,row.name]));
  const goalNames = new Map(goals.map((row)=>[row.id,row.name]));
  const visible = records.filter(({goal})=>filter==="all"||goal.status===filter).sort((a,b)=>{
    if(sort==="deadline")return (a.goal.deadline??"9999").localeCompare(b.goal.deadline??"9999");
    if(sort==="progress")return compare(b.metrics.reserved*a.metrics.target,a.metrics.reserved*b.metrics.target);
    if(sort==="target")return compare(b.metrics.target,a.metrics.target);
    if(sort==="remaining")return compare(b.metrics.remaining,a.metrics.remaining);
    return a.goal.priority-b.goal.priority || a.goal.name.localeCompare(b.goal.name,"pt-BR");
  });
  const canFund = accounts.some((account)=>!account.archived_at && account.type==="investment")
    && accounts.some((account)=>!account.archived_at && !["investment","meal_voucher"].includes(account.type));

  return <div className="space-y-5">
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
      <FinanceSelect id="goals-sort" label="Ordenação" value={sort} onChange={setSort}
        options={options({priority:"Prioridade",deadline:"Prazo",progress:"Progresso",target:"Valor objetivo",remaining:"Valor restante"})} />
      <FinanceSelect id="goals-filter" label="Status" value={filter} onChange={setFilter} options={options({all:"Todas",...goalStatuses})} />
      <Button className="w-full sm:w-auto" onClick={()=>setTask({action:"create"})}>Nova meta</Button>
    </div>
    <section aria-label="Resumo das metas" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      {[
        ["Total reservado",formatCents(total.reserved)],["Ativas",goals.filter((goal)=>goal.status==="active").length],
        ["Concluídas",goals.filter((goal)=>goal.status==="completed").length],["Contribuições do mês",formatCents(total.contributed)],
        ["Planejado no mês",formatCents(total.planned)],
      ].map(([label,value])=><Card key={label} className="space-y-2 p-4"><p className="text-sm text-muted-foreground">{label}</p><p className="font-semibold tabular-nums">{value}</p></Card>)}
    </section>
    {investmentPlan !== null && total.planned>investmentPlan && <Notice tone="info">O total planejado para metas supera a meta geral de investimentos em {formatCents(total.planned-investmentPlan)}.</Notice>}
    {total.planned>projectedResources && <Notice tone="info">O total planejado supera os recursos previstos livres para novas alocações, de {formatCents(projectedResources)}.</Notice>}
    {overbooked>0 && <Notice tone="error">Revise a divisão de {overbooked} aporte(s) recorrente(s). O valor destinado supera o valor previsto do aporte.</Notice>}
    {shortfalls.length>0 && <Notice tone="error">Reservas acima do saldo efetivo em {shortfalls.map((row)=>`${names.get(row.account_id)} (${formatCents(cents(row.shortfall))})`).join(", ")}.</Notice>}
    {!visible.length && <Card className="p-5 text-sm text-muted-foreground">{goals.length?"Nenhuma meta com o status selecionado.":"Crie uma meta para começar a reservar recursos."}</Card>}
    <section className="grid items-start gap-4 xl:grid-cols-2" aria-label="Objetivos financeiros">
      {visible.map(({goal,events:history,metrics})=>{
        const Icon=icons[goal.icon];
        const active=goal.status==="active"&&goal.starts_on<=today;
        const sources=balancesByAccount(history);
        const recurringPlan=scheduled.get(goal.id)??0n;
        const monthlyPlan=max(metrics.planned,recurringPlan);
        const planRemaining=max(0n,monthlyPlan-metrics.contributed);
        const progress=Number(metrics.reserved>=metrics.target ? 100n : metrics.reserved*100n/metrics.target);
        let running=0n;
        const timeline=history.map((event)=>({event,total:running+=cents(event.delta)})).reverse();
        return <Card tabIndex={-1} id={"meta-"+goal.id} key={goal.id} className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><h2 className="flex items-start gap-2 break-words text-section"><Icon size={20} className="mt-1 shrink-0" aria-hidden style={{color:goal.color}} /><span className="min-w-0 [overflow-wrap:anywhere]">{goal.name}</span></h2>
              <p className="text-sm text-muted-foreground">{goalKinds[goal.kind]} · {goalStatuses[goal.status]}</p></div>
            <span className="shrink-0 font-semibold tabular-nums">{percentage(metrics.reserved,metrics.target)}</span>
          </div>
          <progress aria-label={`Progresso de ${goal.name}`} max={100} value={progress}
            className="h-2 w-full accent-primary" />
          <p className="text-sm"><strong>{formatCents(metrics.reserved)}</strong> de {formatCents(metrics.target)} · {metrics.surplus>0n
            ? `Excedente ${formatCents(metrics.surplus)}` : `Restante ${formatCents(metrics.remaining)}`}</p>
          <p className="text-sm text-muted-foreground">{goal.deadline ? `Prazo ${shortDate(goal.deadline)}` : "Sem prazo"} · Planejado no mês {formatCents(monthlyPlan)}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 [&>button]:w-full [&>button]:min-w-0 [&>button]:whitespace-normal [&>button]:h-auto [&>button]:min-h-9 [&>button]:px-2">
            {active && <><Button size="sm" onClick={()=>setTask({action:"reserve",goal})}>Contribuir</Button>
              <Button size="sm" variant="outline" disabled={!canFund} onClick={()=>onNewContribution(goal)}>Novo aporte</Button></>}
            {!["archived","cancelled"].includes(goal.status)&&<Button size="sm" variant="ghost" onClick={()=>setTask({action:"edit",goal})}>Editar</Button>}
            <Button size="sm" variant="ghost" onClick={()=>setTask({action:"status",goal})}>Alterar status</Button>
          </div>
          <details className="space-y-3 border-t pt-3">
            <summary className="cursor-pointer font-medium">Detalhes e histórico</summary>
            {goal.description&&<div className="rounded-control bg-surface-secondary p-3"><h3 className="text-sm font-medium">Notas da meta</h3><p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">{goal.description}</p></div>}
            <p className="text-sm text-muted-foreground">Início {shortDate(goal.starts_on)}{goal.account_id?` · Conta preferida ${names.get(goal.account_id)}`:""}</p>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <Fact label="Contribuído no mês" value={formatCents(metrics.contributed)} />
              <Fact label="Restante no planejamento" value={formatCents(planRemaining)} />
              <Fact label="Cumprimento mensal" value={percentage(metrics.contributed,monthlyPlan)} />
              <Fact label="Aportes recorrentes previstos vinculados" value={formatCents(recurringPlan)} />
              <Fact label="Meses restantes" value={metrics.expired?"Prazo vencido":metrics.monthsLeft?.toString()??"Sem prazo"} />
              <Fact label="Necessário ao mês" value={metrics.needed!==null?formatCents(metrics.needed):"—"} />
              <Fact label="Conclusão estimada" value={metrics.remaining===0n?"Objetivo atingido":metrics.estimate?monthLabel(metrics.estimate):"Sem estimativa"} />
              <Fact label="Recursos já utilizados" value={formatCents(metrics.used)} />
              {metrics.coveredTenths!==null&&<Fact label="Meses de custo de vida cobertos" value={`${metrics.coveredTenths/10n},${metrics.coveredTenths%10n}`} />}
            </dl>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 [&>button]:w-full [&>button]:min-w-0 [&>button]:whitespace-normal [&>button]:h-auto [&>button]:min-h-9 [&>button]:px-2">
              <Button variant="outline" size="sm" disabled={metrics.reserved<=0n} onClick={()=>setTask({action:"release",goal})}>Liberar</Button>
              <Button variant="outline" size="sm" disabled={metrics.reserved<=0n} onClick={()=>setTask({action:"move",goal})}>Realocar</Button>
              <Button variant="outline" size="sm" disabled={metrics.reserved<=0n} onClick={()=>setTask({action:"use",goal})}>Registrar uso</Button>
              <Button variant="outline" size="sm" onClick={()=>setTask({action:"series",goal})}>Aportes recorrentes</Button>
            </div>
            <h3 className="text-sm font-semibold">Origem dos recursos reservados</h3>
            {sources.size?<ul className="text-sm">{[...sources].map(([account,amount])=><li key={account}>{names.get(account)} · {formatCents(amount)}</li>)}</ul>
              :<p className="text-sm text-muted-foreground">Sem recursos reservados.</p>}
            <h3 className="text-sm font-semibold">Evolução da reserva</h3>
            {timeline.length?<ul className="max-h-72 divide-y overflow-auto text-sm">{timeline.map(({event,total})=><li key={event.sequence} className="py-2">
              <p>{shortDate(event.happened_on)} · {goalEventLabels[event.kind]} · {formatCents(cents(event.delta))}</p>
              <p className="text-xs text-muted-foreground">{names.get(event.account_id)}{event.related_goal_id?` · ${goalNames.get(event.related_goal_id)}`:""}
                {event.expense_id||event.purchase_id?" · Despesa vinculada":""} · Reserva após operação {formatCents(total)}</p>
            </li>)}</ul>:<p className="text-sm text-muted-foreground">O histórico aparece após a primeira alocação.</p>}
          </details>
        </Card>;
      })}
    </section>
    <Dialog open={Boolean(task)} onOpenChange={(open)=>{if(!open&&!busy)setTask(undefined)}}>
      {task&&<GoalForm task={task} goals={goals} events={groups.get(task.goal?.id??"")??[]} accounts={accounts} availability={availability}
        funding={funding} expenses={expenses} today={today} series={series} links={links}
        onBusy={setBusy} onClose={()=>setTask(undefined)} onSaved={()=>{setTask(undefined);onSaved()}} />}
    </Dialog>
  </div>;
}

function compare(a:bigint,b:bigint) {return a===b?0:a>b?1:-1}
function max(a:bigint,b:bigint){return a>b?a:b}
function balancesByAccount(events:GoalEvent[]) {
  const totals=new Map<string,bigint>();
  for(const row of events)totals.set(row.account_id,(totals.get(row.account_id)??0n)+cents(row.delta));
  return new Map([...totals].filter(([,value])=>value>0n));
}
function Fact({label,value}:{label:string;value:string}) {
  return <div><dt className="text-muted-foreground">{label}</dt><dd>{value}</dd></div>;
}

function GoalForm({task,goals,events,accounts,availability,funding,expenses,today,series,links,onBusy,onClose,onSaved}:{
  task:Task;goals:Goal[];events:GoalEvent[];accounts:Account[];availability:GoalAvailability[];funding:GoalFunding[];expenses:GoalFunding[];
  today:string;series:Series[];links:GoalSeries[];onBusy:(busy:boolean)=>void;onClose:()=>void;onSaved:()=>void;
}) {
  const {action,goal}=task;
  const editing=action==="create"||action==="edit";
  const sources=balancesByAccount(events);
  const eligible=availability.filter((row)=>row.eligible);
  const names=new Map(accounts.map((row)=>[row.id,row.name]));
  const [kind,setKind]=useState<keyof typeof goalKinds>(goal?.kind??"other");
  const [planMode,setPlanMode]=useState(goal?.plan_mode??"fixed");
  const [priority,setPriority]=useState(String(goal?.priority??2));
  const [icon,setIcon]=useState(goal?.icon??"target");
  const [account,setAccount]=useState(editing ? goal?.account_id??"none" : goal?.account_id&&
    (action==="reserve"?eligible.some((row)=>row.account_id===goal.account_id):sources.has(goal.account_id))?goal.account_id
      : action==="reserve"?eligible.find((row)=>cents(row.available)>0n)?.account_id??"":sources.keys().next().value??"");
  const [transfer,setTransfer]=useState("");
  const [method,setMethod]=useState("existing");
  const [expense,setExpense]=useState("none");
  const [destination,setDestination]=useState("");
  const [status,setStatus]=useState(goal?.status??"active");
  const [disposition,setDisposition]=useState("");
  const [rule,setRule]=useState("");
  const [seriesMode,setSeriesMode]=useState("set");
  const [costInput,setCostInput]=useState(goal?.emergency_cost??"");
  const [monthsInput,setMonthsInput]=useState(String(goal?.emergency_months??6));
  const emergencyPreview=decimalInput(costInput);
  const previewMonths=/^\d{1,3}$/.test(monthsInput)?BigInt(monthsInput):0n;
  const [emergency,setEmergency]=useState(Boolean(goal?.emergency_cost));
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const request=useRef<string>(null);
  const title={create:"Nova meta",edit:"Editar meta",reserve:"Contribuir para a meta",release:"Liberar reserva",move:"Realocar reserva",
    use:"Registrar utilização",status:"Alterar status",series:"Vincular aporte recorrente"}[action];
  const moneyActions=["reserve","release","move","use"].includes(action);
  const otherGoals=goals.filter((item)=>item.id!==goal?.id&&item.status==="active"&&item.starts_on<=today)
    .map((item)=>({value:item.id,label:item.name}));
  const accountOptions=editing||action==="reserve"?eligible.map((row)=>({
    value:row.account_id,label:`${names.get(row.account_id)} · ${formatCents(cents(row.available))} livres`,
  })): [...sources].map(([id,amount])=>({value:id,label:`${names.get(id)} · ${formatCents(amount)} reservados`}));
  const closeStatus=action==="status"&&["archived","cancelled"].includes(status);
  const linked=links.find((item)=>item.goal_id===goal?.id&&item.rule_id===rule);
  const availableSeries=series.filter((item)=>item.kind==="transfer"&&(item.state!=="ended"||
    links.some((link)=>link.goal_id===goal?.id&&link.rule_id===item.id)));

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(saving)return;
    const data=new FormData(event.currentTarget);
    const get=(key:string)=>String(data.get(key)??"").trim();
    const decimal=(key:string)=>get(key)?decimalInput(get(key)):null;
    const amount=decimal("amount");
    const target=decimal("target");
    const plan=decimal("plan");
    const cost=decimal("cost");
    const usesCalculator=kind==="emergency"&&emergency;
    if ((moneyActions||(action==="series"&&seriesMode==="set")) && (!amount||cents(amount)<=0n)
      || (!moneyActions&&get("amount")&&(amount===null||cents(amount)<0n))
      || (editing && (!usesCalculator&&(!target||cents(target)<=0n) || usesCalculator&&(!cost||cents(cost)<=0n)
        || Boolean(get("plan"))&&(plan===null||cents(plan)<0n||planMode==="percentage"&&cents(plan)>10000n)))) {
      setError("Confira os valores e use até duas casas decimais.");return;
    }
    if (editing && action==="create" && amount && cents(amount)>0n && account==="none"
      || moneyActions && method!=="funding" && !account || action==="reserve" && method==="funding" && !transfer
      || action==="series" && !rule || closeStatus && !disposition
      || (action==="move"||closeStatus&&disposition==="move")&&!destination) {
      setError("Preencha a conta, a movimentação ou o destino necessário para esta operação.");return;
    }
    setSaving(true);onBusy(true);setError("");
    try {
      const selectedExpense=expenses.find((row)=>row.id===expense);
      const payload=editing?{
        name:get("name"),description:get("description"),kind,target:usesCalculator?null:target,starts_on:get("start"),
        deadline:get("deadline")||null,plan_mode:planMode,plan_value:plan,priority:Number(priority),icon,color:get("color"),
        emergency_cost:usesCalculator?cost:null,emergency_months:usesCalculator?Number(get("months")):null,
        account_id:account==="none"?null:account,amount:action==="create"?amount:null,
      }:action==="status"?{
        status,disposition:closeStatus?disposition:null,destination_id:closeStatus&&disposition==="move"?destination:null,
      }:action==="series"?{
        rule_id:rule,amount:seriesMode==="remove"?null:amount,
      }:{
        amount,account_id:action==="reserve"&&method==="funding"?null:account,
        transfer_id:action==="reserve"&&method==="funding"?transfer:null,
        destination_id:action==="move"?destination:null,expense_id:action==="use"&&selectedExpense?.source==="bank"?expense:null,
        purchase_id:action==="use"&&selectedExpense?.source==="card"?expense:null,
      };
      const response=await supabase.rpc("financial_goal_mutate",{p_request:request.current??=crypto.randomUUID(),p_action:action,
        p_data:{...payload,goal_id:goal?.id??null}});
      if(response.error)throw response.error;
      onSaved();
    } catch (problem) {setError(financialGoalError(problem))}
    finally {setSaving(false);onBusy(false)}
  }

  return <FinancialEntryFrame title={title} description="Configure seu objetivo e como deseja reservar recursos." saving={saving} onClose={onClose}>
    <EntryForm onSubmit={submit}>
      {goal&&!editing&&<p className="text-sm font-medium">{goal.name}</p>}
      <fieldset disabled={saving} className="grid gap-4">
        {editing&&<>
          <Field name="name" label="Nome" defaultValue={goal?.name} maxLength={80} required />
          
          <EntryPicker id="goal-kind" label="Tipo de objetivo" value={kind} onChange={(value)=>setKind(value as typeof kind)} options={options(goalKinds)} />
          {kind==="emergency"&&<label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={emergency} onChange={(event)=>setEmergency(event.target.checked)} /> Calcular pelo custo de vida
          </label>}
          {kind==="emergency"&&emergency?<div className="grid gap-2 sm:grid-cols-2">
            <Field name="cost" label="Custo mensal (R$)" inputMode="decimal" value={costInput} onChange={(event)=>setCostInput(event.target.value)} required />
            <Field name="months" label="Meses desejados" type="number" min={1} max={120} value={monthsInput} onChange={(event)=>setMonthsInput(event.target.value)} required />
            {emergencyPreview && cents(emergencyPreview)>0n && previewMonths>0n && previewMonths<=120n &&
              <p className="text-sm sm:col-span-2">Valor objetivo estimado {formatCents(cents(emergencyPreview)*previewMonths)}</p>}
          </div>:<EntryAmount id="goal-target" name="target" label="Valor objetivo" draftKey="target" defaultValue={goal?.target} />}
          <div className="grid gap-2 sm:grid-cols-2">
            <Field name="start" label="Início" type="date" defaultValue={goal?.starts_on??today} required />
            <Field name="deadline" label="Prazo" type="date" defaultValue={goal?.deadline??""} />
            <EntryPicker id="goal-plan-mode" label="Plano mensal" value={planMode} onChange={(value)=>setPlanMode(value as typeof planMode)}
              options={options({fixed:"Valor fixo",percentage:"Percentual da renda elegível"})} />
            <Field name="plan" label={planMode==="fixed"?"Valor mensal (R$)":"Percentual (%)"} inputMode="decimal" defaultValue={goal?.plan_value??""} />
            <EntryPicker id="goal-priority" label="Prioridade" value={priority} onChange={setPriority} options={options({"1":"Alta","2":"Normal","3":"Baixa"})} />
            <EntryPicker id="goal-icon" label="Ícone" value={icon} onChange={(value)=>setIcon(value as typeof icon)} options={options(goalIcons)} />
            <Field name="color" label="Cor" type="color" defaultValue={goal?.color??"#6366f1"} />
          </div>
          <EntryPicker id="goal-account" label="Conta preferida" value={account} onChange={setAccount}
            options={[{value:"none",label:"Sem conta preferida"},...accountOptions,
              ...(goal?.account_id&&!accountOptions.some((item)=>item.value===goal.account_id)?[{value:goal.account_id,label:names.get(goal.account_id)??"Conta arquivada"}]:[])]} />
          <EntryOptions label={action==="create"?"Notas e reserva inicial":"Notas da meta"}>
            <EntryNotes id="goal-description" label="Notas da meta" name="description" defaultValue={goal?.description} />
            {action==="create"&&<Field name="amount" label="Reserva inicial da conta selecionada (R$)" inputMode="decimal" />}
          </EntryOptions>
        </>}
        {action==="reserve"&&<EntryPicker id="goal-reserve-method" label="Origem da contribuição" value={method} onChange={setMethod}
          options={options({existing:"Reservar saldo existente",funding:"Vincular transferência ou aporte realizado"})} />}
        {moneyActions&& <>
          {action==="reserve"&&method==="funding"?<EntryPicker id="goal-funding" label="Transferência ou aporte" value={transfer} onChange={setTransfer}
            options={funding.map((row)=>({value:row.id,label:`${shortDate(row.date)} · ${row.description} · ${formatCents(cents(row.available))} livres`}))} />:
            <EntryPicker id="goal-money-account" label="Conta ou carteira" value={account} onChange={(value)=>{setAccount(value);setExpense("none")}} options={accountOptions} />}
          {action==="use"&&<EntryPicker id="goal-expense" label="Despesa realizada (opcional)" value={expense} onChange={setExpense}
            options={[{value:"none",label:"Registrar uso sem vincular despesa"},...expenses.filter((row)=>row.account_id===account||row.source==="card")
              .map((row)=>({value:row.id,label:`${shortDate(row.date)} · ${row.description}${row.source==="card"?" (cartão)":""} · ${formatCents(cents(row.available))}`}))]} />}
          <EntryAmount id="goal-action-amount" name="amount" label="Valor da movimentação" />
          <p className="text-xs text-muted-foreground">Esta ação atualiza somente a reserva da meta. Use Novo lançamento para registrar movimentações financeiras.</p>
        </>}
        {action==="status"&&<>
          <EntryPicker id="goal-status" label="Status" value={status} onChange={(value)=>{setStatus(value as typeof status);setDisposition("")}} options={options(goalStatuses)} />
          {status==="completed"&&<p className="text-sm text-muted-foreground">A conclusão mantém o valor reservado. A utilização é registrada separadamente.</p>}
          {closeStatus&&<EntryPicker id="goal-disposition" label="Destino das reservas" value={disposition} onChange={setDisposition}
            options={options({keep:"Manter reservadas",release:"Liberar para novos objetivos",move:"Realocar para outra meta"})} />}
        </>}
        {(action==="move"||closeStatus&&disposition==="move")&&<EntryPicker id="goal-destination" label="Meta de destino"
          value={destination} onChange={setDestination} options={otherGoals} />}
        {action==="series"&&<>
          <EntryPicker id="goal-rule" label="Série de aportes" value={rule} onChange={(id)=>{setRule(id);setSeriesMode("set")}}
            options={availableSeries.map((item)=>({value:item.id,label:item.description}))} />
          {linked&&<EntryPicker id="goal-rule-mode" label="Vínculo" value={seriesMode} onChange={setSeriesMode}
            options={options({set:"Atualizar valor",remove:"Remover vínculo para as próximas ocorrências"})} />}
          {seriesMode==="set"&&<Field key={rule} name="amount" label="Valor por ocorrência (R$)" defaultValue={linked?.amount} inputMode="decimal" required />}
          <p className="text-xs text-muted-foreground">A reserva é registrada quando a ocorrência financeira é confirmada.</p>
        </>}
      </fieldset>
      {error&&<Notice tone="error">{error}</Notice>}
      <EntryActions saving={saving} label={action==="create"?"Criar meta":"Salvar alterações"} />
    </EntryForm>
  </FinancialEntryFrame>;
}

function Field({name,label,...props}:ComponentProps<typeof Input>&{name:string;label:string}) {
  return <div className="space-y-1"><Label htmlFor={`goal-field-${name}`}>{label}</Label><Input {...props} id={`goal-field-${name}`} name={name} /></div>;
}
