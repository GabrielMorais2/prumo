"use client";

import { useState, type ComponentProps, type FormEvent } from "react";
import { ArrowRight, Wallet } from "lucide-react";
import { CategoryIcon } from "@/components/CategoryManager";
import { EntryActions,EntryForm,EntryNotes,EntryOptions,EntryPicker,FinancialEntryFrame } from "@/components/FinancialEntryForm";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { budgetMetrics, type BudgetLimit, type BudgetMonth, type BudgetUsage, type budgetPlanning } from "@/lib/budgets";
import { cents, decimalInput, formatCents } from "@/lib/money";
import { supabase } from "@/lib/supabase";
import type { Category } from "@/lib/types";

const statusLabels={normal:"Normal",attention:"Atenção",reached:"Limite atingido",exceeded:"Excedido"};
const tones={normal:"text-income",attention:"text-amber-700 dark:text-amber-300",reached:"text-expense",exceeded:"text-expense"};
type Task={action:"create"|"edit"|"remove"|"replicate";limit?:BudgetLimit};
type Props={ data:BudgetMonth; categories:Category[]; month:string; planning:ReturnType<typeof budgetPlanning>;
  onTransactions:(id:string|null)=>void; onSaved:(message:string)=>void };

function saveError(error:unknown){
  const issue=error as {code?:string;message?:string};
  return ["22023","23505","42501"].includes(issue.code??"")&&issue.message?issue.message:"Não foi possível salvar o orçamento.";
}

export default function BudgetsWorkspace({data,categories,month,planning,onTransactions,onSaved}:Props){
  const [task,setTask]=useState<Task>();
  const [copying,setCopying]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const metrics=budgetMetrics(data,categories);
  const categoriesById=new Map(categories.map((row)=>[row.id,row]));
  const rowsById=new Map(metrics.rows.map((row)=>[row.rule.category_id,row]));
  const groups=new Map<string,BudgetUsage[]>();
  for(const row of metrics.rows){
    const category=categoriesById.get(row.rule.category_id??"");
    if(!category)continue;
    const group=category.parent_id??category.id;
    groups.set(group,[...(groups.get(group)??[]),row]);
  }

  async function copy(){
    setCopying(true);setError("");
    try{
      const response=await supabase.rpc("budget_manage",{p_month:month,p_category:null,p_action:"previous",p_future:false});
      if(response.error)throw response.error;
      onSaved(response.data?`${response.data} limite(s) copiado(s) do mês anterior.`:"Nenhum limite novo para copiar.");
    }catch(issue){setError(saveError(issue))}
    finally{setCopying(false)}
  }

  const {general}=metrics;
  const total=metrics.spending.actual+metrics.spending.future;
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">Defina limites de despesas e acompanhe o que já foi gasto e o que está comprometido.</p>
      <div className="flex flex-wrap gap-2"><Button onClick={()=>setTask({action:"create"})}>Novo orçamento</Button>
        <Button variant="outline" loading={copying} onClick={copy}>Copiar mês anterior</Button>
        <Button variant="outline" disabled={!data.limits.length} onClick={()=>setTask({action:"replicate"})}>Replicar para próximos meses</Button></div>
    </div>
    {error&&<Notice tone="error">{error}</Notice>}
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-section">Orçamento geral</h2>
        {general?<Actions rule={general.rule} onTask={setTask} />:<Button variant="outline" size="sm" onClick={()=>setTask({action:"create"})}>Definir limite</Button>}</div>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        <Fact label="Receita elegível realizada" value={metrics.actualIncome} />
        <Fact label="Receita elegível prevista" value={metrics.income} />
        <Fact label="Orçamento total" value={general?.cap} />
        <Fact label="Despesas realizadas" value={metrics.spending.actual} />
        <Fact label="Compromissos a realizar" value={metrics.spending.future} />
        <Fact label="Total comprometido" value={total} />
        <Fact label="Restante após realizado" value={general?.remainingActual} />
        <Fact label="Restante após compromissos" value={general?.remainingCommitted} />
      </dl>
      {general&&<Progress usage={general} />}
      {!general&&<p className="text-sm text-muted-foreground">Defina o limite geral para comparar as despesas do mês com o seu planejamento.</p>}
      <Button variant="ghost" size="sm" onClick={()=>onTransactions(null)}>Ver despesas em Transações <ArrowRight /></Button>
    </Card>
    <Card className="space-y-3 p-5">
      <h2 className="text-section">Distribuição e planejamento</h2>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Fact label="Distribuído entre categorias" value={metrics.allocated} />
        <Fact label="Ainda não distribuído" value={general?(general.cap>metrics.allocated?general.cap-metrics.allocated:0n):undefined} />
        <Fact label="Gastos sem limite específico" value={metrics.unbudgeted} />
        <Fact label="Aportes planejados ou já conhecidos" value={planning.investment} />
        <Fact label="Reservas adicionais para metas" value={planning.additionalReserves} />
        <Fact label="Margem planejada" value={general?planning.margin:undefined} />
      </dl>
      {general&&metrics.allocated>general.cap&&<Notice>Os limites por categoria superam o orçamento geral em {formatCents(metrics.allocated-general.cap)}.</Notice>}
      {general&&planning.margin<0n&&<Notice tone="error">Despesas planejadas, aportes e reservas adicionais superam a receita prevista em {formatCents(-planning.margin)}.</Notice>}
      {metrics.hierarchyAlerts.map(({parent,excess})=><Notice key={parent}>Os limites das subcategorias de {categoriesById.get(parent)?.name} superam o limite principal em {formatCents(excess)}.</Notice>)}
    </Card>
    <section className="space-y-3" aria-label="Orçamentos por categoria">
      <h2 className="text-section">Categorias e subcategorias</h2>
      {groups.size===0&&<Card className="p-5 text-sm text-muted-foreground">Você pode definir limites só para as categorias que deseja acompanhar.</Card>}
      {[...groups].sort(([a],[b])=>(categoriesById.get(a)?.name??"").localeCompare(categoriesById.get(b)?.name??"","pt-BR")).map(([id,rows])=>{
        const parent=categoriesById.get(id);
        if(!parent)return null;
        const main=rowsById.get(id);
        const children=rows.filter((row)=>row.rule.category_id!==id);
        const withoutLimit=categories.filter((row)=>row.parent_id===id&&!rowsById.has(row.id)
          && (!row.archived_at||metrics.scopedSpending.has(row.id)));
        return <Card key={id} className="space-y-3 p-5">
          {main?<CategoryBudget category={parent} usage={main} onTask={setTask} onTransactions={onTransactions} />:
            <h3 className="flex items-center gap-2 font-semibold"><CategoryIcon category={parent} />{parent.name}</h3>}
          {(children.length>0||withoutLimit.length>0)&&<details className="space-y-4 border-t pt-3" open={!main}>
            <summary className="cursor-pointer text-sm font-medium">Subcategorias ({children.length+withoutLimit.length})</summary>
            {children.map((row)=>{
              const category=categoriesById.get(row.rule.category_id??"");
              return category&&<div key={category.id} className="border-s ps-4"><CategoryBudget category={category} usage={row} onTask={setTask} onTransactions={onTransactions} /></div>;
            })}
            {withoutLimit.map((row)=>{
              const spending=metrics.scopedSpending.get(row.id);
              return <Button key={row.id} variant="ghost" size="sm" className="h-auto flex-wrap justify-start" onClick={()=>onTransactions(row.id)}>
                <CategoryIcon category={row} />{row.name} · {formatCents((spending?.actual??0n)+(spending?.future??0n))} comprometido · Sem limite próprio <ArrowRight />
              </Button>;
            })}
          </details>}
          {!main&&<Button variant="ghost" size="sm" onClick={()=>onTransactions(id)}>Ver despesas de {parent.name} <ArrowRight /></Button>}
        </Card>;
      })}
    </section>
    <Dialog open={Boolean(task)} onOpenChange={(open)=>{if(!open&&!busy)setTask(undefined)}}>
      {task&&<BudgetForm task={task} month={month} categories={categories} configured={data.limits}
        onBusy={setBusy} onClose={()=>setTask(undefined)} onSaved={(message)=>{setTask(undefined);onSaved(message)}} />}
    </Dialog>
  </div>;
}

function CategoryBudget({category,usage,onTask,onTransactions}:{category:Category;usage:BudgetUsage;onTask:(task:Task)=>void;onTransactions:(id:string)=>void}){
  return <div tabIndex={-1} id={"categoria-"+category.id} className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 font-semibold"><CategoryIcon category={category} />{category.name}</h3>
      <Actions rule={usage.rule} onTask={onTask} /></div>
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      <Fact label="Limite" value={usage.cap} /><Fact label="Realizado" value={usage.actual} /><Fact label="Total comprometido" value={usage.committed} />
      <Fact label="Restante após realizado" value={usage.remainingActual} /><Fact label="Restante após compromissos" value={usage.remainingCommitted} />
    </dl>
    <Progress usage={usage} />
    {usage.rule.notes&&<p className="text-sm text-muted-foreground">{usage.rule.notes}</p>}
    <Button variant="ghost" size="sm" onClick={()=>onTransactions(category.id)}>Ver despesas <ArrowRight /></Button>
  </div>;
}

function Actions({rule,onTask}:{rule:BudgetLimit;onTask:(task:Task)=>void}){
  return <div className="flex flex-wrap gap-1">
    {rule.repeats&&<span className="self-center text-xs text-muted-foreground">Recorrente</span>}
    <Button variant="ghost" size="sm" onClick={()=>onTask({action:"edit",limit:rule})}>Editar</Button>
    <Button variant="ghost" size="sm" onClick={()=>onTask({action:"remove",limit:rule})}>Excluir</Button>
  </div>;
}

function Fact({label,value}:{label:string;value?:bigint}){
  return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{value!==undefined?formatCents(value):"—"}</dd></div>;
}

function Progress({usage}:{usage:BudgetUsage}){
  const bar=(value:bigint)=>usage.cap<=0n?value>0n?100:0:value<=0n?0:value>=usage.cap?100:Number(value*10000n/usage.cap)/100;
  const actual=bar(usage.actual);
  const committed=Math.max(actual,bar(usage.committed));
  return <div className="space-y-2">
    <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Orçamento comprometido"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(committed)} aria-valuetext={`${usage.used} realizado, ${usage.committedPercent} comprometido`}>
      <div className="relative h-full">
        <div aria-hidden className="absolute inset-y-0 start-0 bg-primary/35" style={{width:`${committed}%`}} />
        <div aria-hidden className="absolute inset-y-0 start-0 bg-primary" style={{width:`${actual}%`}} />
      </div>
    </div>
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      <span>Realizado {usage.used}</span><span>Comprometido {usage.committedPercent}</span>
      <strong className={tones[usage.state]}>{statusLabels[usage.state]}
        {usage.state==="exceeded"?` em ${formatCents(-usage.remainingCommitted)}`:""}</strong>
    </div>
  </div>;
}

export function BudgetDashboard({data,categories,onOpen}:{data:BudgetMonth;categories:Category[];onOpen:()=>void}){
  const {general,attention}=budgetMetrics(data,categories);
  const names=new Map(categories.map((category)=>[category.id,category.name]));
  return <Card className="space-y-3 p-4" aria-label="Orçamento mensal">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-semibold"><Wallet size={18} aria-hidden />Orçamento mensal</h2>
      <Button variant="outline" size="sm" onClick={onOpen}>Ver orçamentos</Button></div>
    {general?<p className="text-sm">{general.used} utilizado · {formatCents(general.remainingCommitted)} disponível após compromissos
      {general.state!=="normal"&&<strong className={`ms-2 ${tones[general.state]}`}>{statusLabels[general.state]}</strong>}</p>:
      <p className="text-sm text-muted-foreground">Sem limite geral neste mês.</p>}
    {attention.length>0&&<ul className="grid gap-1 text-sm sm:grid-cols-2">{attention.slice(0,4).map((row)=><li key={row.rule.category_id}>
      {names.get(row.rule.category_id??"")} · <strong className={tones[row.state]}>{statusLabels[row.state]}</strong></li>)}</ul>}
  </Card>;
}

function BudgetForm({task,month,categories,configured,onBusy,onClose,onSaved}:{
  task:Task;month:string;categories:Category[];configured:BudgetLimit[];
  onBusy:(busy:boolean)=>void;onClose:()=>void;onSaved:(message:string)=>void;
}){
  const {action,limit}=task;
  const [scope,setScope]=useState(limit?.category_id??"general");
  const [mode,setMode]=useState(limit?.mode??"fixed");
  const [future,setFuture]=useState(false);
  const [selectedIncome,setSelectedIncome]=useState(limit?.income_categories!=null);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const edit=action==="edit"||action==="create";
  const general=scope==="general";
  const used=new Set(configured.map((row)=>row.category_id??"general"));
  const names=new Map(categories.map((row)=>[row.id,row.name]));
  const categoryOptions=[
    ...(!used.has("general")?[{value:"general",label:"Orçamento geral"}]:[]),
    ...categories.filter((row)=>row.kind==="expense"&&!row.archived_at&&!used.has(row.id)&&(!row.parent_id||!categories.find((c)=>c.id===row.parent_id)?.archived_at))
      .map((row)=>({value:row.id,label:row.parent_id?`${names.get(row.parent_id)} / ${row.name}`:row.name})),
  ];
  const selectedScope=action==="create"&&!categoryOptions.some((row)=>row.value===scope)?categoryOptions[0]?.value??"":scope;
  const title={create:"Novo orçamento",edit:"Editar orçamento",remove:"Excluir orçamento",replicate:"Replicar orçamento"}[action];

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(saving)return;
    const fields=new FormData(event.currentTarget);
    const read=(key:string)=>String(fields.get(key)??"").trim();
    const amount=decimalInput(read("amount"));
    const alert=decimalInput(read("alert"));
    if(edit&&(!selectedScope||amount===null||cents(amount)<0n||mode==="percentage"&&cents(amount)>10000n
      ||alert===null||cents(alert)<100n||cents(alert)>10000n)){
      setError("Confira o limite e escolha um alerta entre 1% e 100%.");return;
    }
    setSaving(true);onBusy(true);setError("");
    try{
      const {data,error:issue}=await supabase.rpc("budget_manage",{
        p_month:month,p_category:selectedScope==="general"?null:selectedScope||null,p_action:action,p_future:future,
        p_mode:edit?mode:null,p_value:edit?amount:null,p_alert:edit?alert:"80",
        p_income:edit&&selectedScope==="general"&&selectedIncome?fields.getAll("income"):null,
        p_notes:read("notes"),p_count:action==="replicate"?Number(read("count")):1,
      });
      if(issue)throw issue;
      onSaved(action==="replicate"?data?`${data} limite(s) replicado(s).`:"Nenhum limite novo para replicar."
        :action==="remove"?"Limite excluído.":"Orçamento salvo.");
    }catch(issue){setError(saveError(issue))}
    finally{setSaving(false);onBusy(false)}
  }

  return <FinancialEntryFrame title={title} onClose={onClose} description="Configure os limites do mês selecionado." saving={saving}>
    <EntryForm onSubmit={submit}>
      <fieldset disabled={saving} className="grid gap-4">
        {action==="create"&&<EntryPicker id="budget-scope" label="Escopo" value={selectedScope} onChange={setScope} options={categoryOptions} />}
        {action!=="create"&&action!=="replicate"&&<p className="text-sm font-medium">{limit?.category_id?names.get(limit.category_id):"Orçamento geral"}</p>}
        {edit&&<>
          <EntryPicker id="budget-mode" label="Tipo de limite" value={mode} onChange={(value)=>setMode(value as typeof mode)}
            options={[{value:"fixed",label:"Valor fixo"},{value:"percentage",label:"Percentual da receita elegível"}]} />
          <Field name="amount" label={mode==="fixed"?"Limite (R$)":"Percentual da receita prevista (%)"} inputMode="decimal" defaultValue={limit?.value} required />
          <Field name="alert" label="Alertar a partir de (%)" inputMode="decimal" defaultValue={limit?.alert_percent??"80"} required />
          {(action==="create"?selectedScope==="general":general)&&<>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selectedIncome} onChange={(event)=>setSelectedIncome(event.target.checked)} /> Selecionar categorias de receita elegíveis</label>
            {selectedIncome&&<div className="max-h-36 space-y-1 overflow-auto rounded-control border p-2">
              {categories.filter((row)=>row.kind==="income").map((row)=><label key={row.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="income" value={row.id} defaultChecked={limit?.income_categories?.includes(row.id)} />
                {row.parent_id?`${names.get(row.parent_id)} / `:""}{row.name}</label>)}
              {!categories.some((row)=>row.kind==="income")&&<p className="text-sm text-muted-foreground">Nenhuma categoria de receita cadastrada.</p>}
            </div>}
          </>}
          <EntryOptions><EntryNotes id="budget-notes" defaultValue={limit?.notes} /></EntryOptions>
        </>}
        {action==="remove"&&<p className="text-sm text-muted-foreground">Confirme a retirada deste limite do orçamento.</p>}
        {action==="replicate"?<>
          <Field name="count" label="Quantidade de meses seguintes" type="number" min={1} max={12} defaultValue={3} required />
          <p className="text-sm text-muted-foreground">A réplica preenche apenas os escopos sem limite já configurado.</p>
        </>:<EntryPicker id="budget-effective" label="Aplicar a" value={future?"future":"month"} onChange={(value)=>setFuture(value==="future")}
          options={[{value:"month",label:"Somente este mês"},{value:"future",label:"Este mês e os próximos"}]} />}
        {future&&<p className="text-xs text-muted-foreground">A alteração substitui configurações posteriores do mesmo escopo. Os meses anteriores são preservados.</p>}
      </fieldset>
      {error&&<Notice tone="error">{error}</Notice>}
      <EntryActions saving={saving} destructive={action==="remove"} submitDisabled={action==="create"&&!categoryOptions.length} label={action==="remove"?"Excluir orçamento":"Salvar orçamento"} />
    </EntryForm>
  </FinancialEntryFrame>;
}

function Field({name,label,...props}:ComponentProps<typeof Input>&{name:string;label:string}){
  return <div className="space-y-1"><Label htmlFor={`budget-field-${name}`}>{label}</Label><Input {...props} id={`budget-field-${name}`} name={name} /></div>;
}
