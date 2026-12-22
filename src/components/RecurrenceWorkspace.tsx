"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useConfirmation } from "@/components/ui/confirm-dialog";
import { EmptyState, Notice, StatusBadge } from "@/components/ui/feedback";
import { FinanceSelect } from "@/components/FinanceSelect";
import { frequencies, occurrenceStates, recurrenceError, recurrenceStates, type Occurrence, type Series } from "@/lib/recurrences";
import { money, shortDate, type CreditCard } from "@/lib/credit";
import { cents, formatCents } from "@/lib/money";
import { supabase } from "@/lib/supabase";
import type { Account } from "@/lib/types";
import type { RecurrenceAction } from "@/components/RecurrenceDialog";

export default function RecurrenceWorkspace({series,occurrences,accounts,cards,start,end,today,horizon,selectedOccurrence,onExtend,onNew,onAction,onChange}:{
  series:Series[];occurrences:Occurrence[];accounts:Account[];cards:CreditCard[];start:string;end:string;today:string;horizon:string;
  selectedOccurrence:string|null;onExtend:(date:string)=>void;onNew:()=>void;onAction:(action:RecurrenceAction)=>void;onChange:()=>void;
}) {
  const [status,setStatus]=useState("all");
  const confirm=useConfirmation();
  const [selected,setSelected]=useState("");
  const [query,setQuery]=useState("");
  const [date,setDate]=useState(horizon);
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState("");
  const [problem,setProblem]=useState("");
  const selectedId=selected||occurrences.find((item)=>item.id===selectedOccurrence)?.rule_id;
  const groups=new Map<string,Occurrence[]>();
  for(const item of occurrences){
    const group=groups.get(item.rule_id);
    if(group)group.push(item);else groups.set(item.rule_id,[item]);
  }
  const feeds=occurrences.filter((item)=>item.due_on>=start&&item.due_on<=end&&(item.state==="scheduled"||item.state==="posted"));
  const amount=(kind:Series["kind"],state:Occurrence["state"])=>formatCents(feeds.reduce((total,item)=>
    total+(item.kind===kind&&item.state===state?cents(item.amount):0n),0n));

  async function control(row:Series,action:string,occurrence?:Occurrence){
    if(busy)return;
    const title=action==="skip"?"Ignorar esta ocorrência?":action==="resume"?"Reativar esta recorrência?":
      action==="pause"?"Pausar as próximas ocorrências?":"Cancelar os compromissos futuros?";
    if(!await confirm({title,destructive:action==="end"||action==="cancel_future"}))return;
    setBusy(true);setProblem("");setFeedback("");
    try{
      const{error}=await supabase.rpc("recurring_control",{p_rule:row.id,p_action:action,p_occurrence:occurrence?.id??null});
      if(error)setProblem(recurrenceError(error));else{setFeedback("Recorrência atualizada.");onChange();}
    }catch{setProblem("Não foi possível atualizar a recorrência.");}finally{setBusy(false);}
  }

  const visible=series.filter((row)=>(status==="all"||status===row.state)&&row.description.toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR")));
  return <section className="space-y-4">
    <div className="flex flex-wrap justify-between gap-3"><h2 className="font-semibold">Recorrências</h2><Button onClick={onNew}>Nova recorrência</Button></div>
    <Card className="grid gap-3 rounded-card border-border p-4 sm:grid-cols-3">
      <div><p className="font-medium">Receitas recorrentes</p><p className="text-sm text-muted-foreground">Recebidas {amount("income","posted")} · A receber {amount("income","scheduled")}</p></div>
      <div><p className="font-medium">Despesas recorrentes</p><p className="text-sm text-muted-foreground">Efetivadas {amount("expense","posted")} · A efetivar {amount("expense","scheduled")}</p></div>
      <div><p className="font-medium">Aportes recorrentes</p><p className="text-sm text-muted-foreground">Efetivados {amount("transfer","posted")} · Previstos {amount("transfer","scheduled")}</p></div>
    </Card>
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="space-y-2"><Label htmlFor="recurrence-query">Buscar recorrências</Label>
        <Input id="recurrence-query" value={query} onChange={(event)=>setQuery(event.target.value)} placeholder="Descrição"/></div>
      <FinanceSelect id="recurrence-state-filter" label="Status" value={status} onChange={setStatus}
        options={[{value:"all",label:"Todos"},...Object.entries(recurrenceStates).map(([value,label])=>({value,label}))]}/>
      <form className="space-y-2" onSubmit={(event)=>{event.preventDefault();onExtend(date);}}>
        <Label htmlFor="recurrence-horizon">Projetar até</Label>
        <div className="flex gap-2"><Input id="recurrence-horizon" type="date" min={horizon} value={date} required onChange={(event)=>setDate(event.target.value)}/>
          <Button type="submit" variant="outline" disabled={date<=horizon}>Estender</Button></div>
      </form>
    </div>
    {feedback&&<Notice tone="success">{feedback}</Notice>}
    {problem&&<Notice tone="error">{problem}</Notice>}
    {!visible.length&&<EmptyState title={series.length ? "Nenhuma recorrência corresponde à busca" : "Sem recorrências"} description={series.length ? "Ajuste a busca ou os filtros." : "Cadastre uma receita, despesa ou aporte que se repete."} />}
    {visible.map((row)=>{
      const items=groups.get(row.id)??[];
      const next=items.find((item)=>item.state==="scheduled");
      const expanded=row.id===selectedId;
      return <Card tabIndex={-1} id={"serie-"+row.id} key={row.id} className="rounded-card border-border p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="break-words font-semibold">{row.description}</h3>
            <p className="text-sm text-muted-foreground">{row.kind==="transfer"?"Aporte":row.kind==="income"?"Receita":"Despesa"} · {frequencies[row.frequency]}
              {row.frequency==="custom"?` a cada ${row.repeat_every} ${({days:"dia(s)",weeks:"semana(s)",months:"mês(es)"} as Record<string,string>)[row.custom_unit]}`
                : row.repeat_every>1?` a cada ${row.repeat_every} ciclos`:""}
              {" · "}<span className="tabular-nums">{money(row.amount)}</span>{row.variable?" estimados":""}</p>
            <div className="my-1"><StatusBadge status={row.state} label={recurrenceStates[row.state]} /></div>
            <p className="text-sm text-muted-foreground">{cards.find((item)=>item.id===row.card_id)?.name??accounts.find((item)=>item.id===row.account_id)?.name}
              {row.destination_account_id && ` → ${accounts.find((item)=>item.id===row.destination_account_id)?.name ?? "Carteira"}`}
              {next?` · Próximo vencimento ${shortDate(next.due_on)}`:" · Sem vencimento em aberto"}</p>
          </div>
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="ghost" aria-expanded={expanded} onClick={()=>setSelected(expanded?"closed":row.id)}>Ocorrências</Button>
            <Button size="sm" variant="ghost" onClick={()=>onAction({type:"edit",series:row})}>Editar série</Button>
            {row.state!=="ended"&&<><Button size="sm" variant="ghost" disabled={busy} onClick={()=>control(row,row.state==="paused"?"resume":"pause")}>{row.state==="paused"?"Reativar":"Pausar"}</Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={()=>control(row,"end")}>Encerrar</Button></>}
          </div>
        </div>
        {expanded&&<ul className="mt-3 max-h-96 divide-y divide-border overflow-y-auto">
          {items.length===0&&<li className="py-2 text-sm text-muted-foreground">Sem ocorrências geradas no horizonte.</li>}
          {items.map((item)=><li key={item.id} className={`flex flex-wrap justify-between gap-2 rounded px-2 py-2 text-sm ${item.id===selectedOccurrence?"bg-primary/15":""}`}>
            <div><p>{item.description} · <span className="tabular-nums">{money(item.amount)}</span></p>
              <p className="my-1 text-muted-foreground">{shortDate(item.due_on)}
                {item.settled_date?` · efetivada em ${shortDate(item.settled_date)}`:""}</p>
              <StatusBadge status={item.state==="scheduled"&&item.due_on<today?"overdue":item.state}
                label={item.state==="scheduled"&&item.due_on<today?"Atrasada":occurrenceStates[item.state]} /></div>
            <div className="flex flex-wrap gap-1">
              {(item.state==="scheduled"||item.state==="paused")&&<><Button size="sm" variant="ghost" onClick={()=>onAction({type:"edit",series:row,occurrence:item})}>Editar</Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={()=>control(row,"skip",item)}>Ignorar</Button>
                {row.state!=="ended"&&<Button size="sm" variant="ghost" disabled={busy} onClick={()=>control(row,"cancel_future",item)}>Cancelar desta em diante</Button>}</>}
              {item.card_id&&item.state==="posted"&&<span className="self-center text-xs text-muted-foreground">Compra registrada automaticamente</span>}
              {(item.state==="scheduled"&&!item.card_id||(item.state==="posted"&&!item.card_id))&&<Button size="sm" variant="outline" onClick={()=>onAction({type:"post",series:row,occurrence:item})}>
                {item.state==="posted"?"Alterar data":row.kind==="transfer"?"Confirmar aporte":row.kind==="income"?"Receber":"Pagar"}</Button>}
            </div>
          </li>)}
        </ul>}
      </Card>;
    })}
  </section>;
}
