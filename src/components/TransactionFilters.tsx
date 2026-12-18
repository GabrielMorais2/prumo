"use client";

import { useState } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { FinanceSelect } from "@/components/FinanceSelect";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { shortDate, type CreditCard } from "@/lib/credit";
import { investmentLabels } from "@/lib/investments";
import { statusLabels, type Account, type Category } from "@/lib/types";

export const emptyTransactionFilters = {
  status: "all", card: "all", timing: "all", account: "all", category: "all", subcategory: "all", from: "", to: "",
};
type Filters = typeof emptyTransactionFilters;

const types = [
  { value: "all", label: "Todos os tipos" }, { value: "income", label: "Receitas" }, { value: "expense", label: "Despesas" },
  { value: "transfer", label: "Transferências" },
  ...Object.entries(investmentLabels).filter(([value]) => value !== "transfer").map(([value, label]) => ({ value, label })),
  { value: "card_purchase", label: "Compras no cartão" }, { value: "card_refund", label: "Estornos no cartão" },
  { value: "card_payment", label: "Pagamentos de fatura" }, { value: "installment", label: "Parcelamentos" },
  { value: "recurring", label: "Recorrentes" }, { value: "card_forecast", label: "Cobranças previstas" },
];
const all = { value: "all", label: "Todos" };

export function TransactionFilters({ query, onQuery, kind, onKind, value, onApply, onClear, accounts, cards, categories }: {
  query: string; onQuery: (value: string) => void; kind: string; onKind: (value: string) => void;
  value: Filters; onApply: (value: Filters) => void; onClear: () => void;
  accounts: Account[]; cards: CreditCard[]; categories: Category[];
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const fields = [
    { key: "category", label: "Categoria", options: [all, {value:"none",label:"Sem categoria"}, ...categories.filter((row)=>!row.parent_id).map((row)=>({value:row.id,label:row.name}))] },
    { key: "subcategory", label: "Subcategoria", options: [all, ...categories.filter((row)=>row.parent_id&&(draft.category==="all"||row.parent_id===draft.category)).map((row)=>({value:row.id,label:row.name}))] },
    { key: "account", label: "Conta", options: [all, {value:"none",label:"Sem conta bancária"}, ...accounts.map((row)=>({value:row.id,label:row.name}))] },
    { key: "card", label: "Cartão", options: [all, ...cards.map((row)=>({value:row.id,label:row.name}))] },
    { key: "status", label: "Status", options: [all, {value:"overdue",label:"Atrasados"}, ...Object.entries(statusLabels).map(([value,label])=>({value,label}))] },
    { key: "timing", label: "Realização", options: [all, {value:"actual",label:"Realizadas"}, {value:"forecast",label:"A realizar"}] },
  ] as const;
  const tags = fields.flatMap(({key,label,options}) => value[key]==="all" ? [] : [{
    key, label:`${label}: ${(key==="subcategory"?categories.find((row)=>row.id===value[key])?.name:options.find((row)=>row.value===value[key])?.label)??"Selecionada"}`,
    remove:()=>onApply({...value,[key]:"all",...(key==="category"?{subcategory:"all"}:{})}),
  }]);
  const dateActive = Boolean(value.from || value.to);
  const count = tags.length + Number(dateActive);
  const invalid = Boolean(draft.from)!==Boolean(draft.to) || Boolean(draft.from && draft.to && draft.from>draft.to);

  return <Card className="space-y-3 border-border p-3 sm:p-4" aria-label="Filtros de transações">
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-full sm:w-auto sm:min-w-48 sm:flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-icon" aria-hidden />
        <Input aria-label="Buscar transações" placeholder="Buscar transações" value={query} onChange={(event)=>onQuery(event.target.value)} className="pl-9" />
      </div>
      <div className="min-w-36 flex-1 sm:flex-none"><FinanceSelect id="transaction-type" label="Tipo de movimentação" hideLabel value={kind} onChange={onKind} options={types} /></div>
      <Dialog open={open} onOpenChange={(next)=>{if(next)setDraft(value);setOpen(next)}}>
        <DialogTrigger asChild>
          <Button variant={count?"secondary":"outline"}><SlidersHorizontal aria-hidden /> Filtros
            {count>0&&<span className="rounded-full bg-surface px-1.5 text-caption tabular-nums">{count}</span>}</Button>
        </DialogTrigger>
        <DialogContent className="max-w-lg">
          <DialogTitle>Filtros de transações</DialogTitle>
          <DialogDescription className="sr-only">Escolha os filtros e aplique para atualizar a lista.</DialogDescription>
          <form className="mt-4 space-y-4" onSubmit={(event)=>{event.preventDefault();if(!invalid){onApply(draft);setOpen(false)}}}>
            <div className="grid gap-3 sm:grid-cols-2">
              {fields.map(({key,label,options})=><FinanceSelect key={key} id={`transaction-filter-${key}`} label={label}
                options={[...options]} value={draft[key]} onChange={(next)=>setDraft((previous)=>({
                  ...previous,[key]:next,...(key==="category"?{subcategory:"all"}:{}),
                }))} />)}
            </div>
            <fieldset className="min-w-0 rounded-control border border-divider p-3">
              <legend className="px-1 text-label font-medium">Período personalizado por competência</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-2"><Label htmlFor="transaction-filter-from">De</Label>
                  <Input id="transaction-filter-from" type="date" value={draft.from}
                    onChange={(event)=>setDraft((previous)=>({...previous,from:event.target.value}))} /></div>
                <div className="min-w-0 space-y-2"><Label htmlFor="transaction-filter-to">Até</Label>
                  <Input id="transaction-filter-to" type="date" value={draft.to}
                    onChange={(event)=>setDraft((previous)=>({...previous,to:event.target.value}))} /></div>
              </div>
              {invalid&&<p role="status" className="mt-2 text-sm text-expense">Informe as duas datas em ordem.</p>}
            </fieldset>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button type="button" variant="ghost" onClick={()=>setDraft(emptyTransactionFilters)}>Limpar seleção</Button>
              <Button type="submit" disabled={invalid}>Aplicar filtros</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
    {(count>0||kind!=="all"||query.trim())&&<div className="flex flex-wrap items-center gap-1.5" aria-label="Filtros ativos">
      {tags.map((tag)=><FilterTag key={tag.key} text={tag.label} onRemove={tag.remove} />)}
      {dateActive&&<FilterTag text={value.from&&value.to?`${shortDate(value.from)} a ${shortDate(value.to)}`:"Período personalizado"}
        onRemove={()=>onApply({...value,from:"",to:""})} />}
      <Button variant="ghost" size="sm" onClick={onClear}>Limpar tudo</Button>
    </div>}
  </Card>;
}

function FilterTag({text,onRemove}:{text:string;onRemove:()=>void}){
  return <button type="button" onClick={onRemove} aria-label={`Remover filtro ${text}`}
    className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-primary-subtle px-2.5 py-1.5 text-caption text-primary-ink hover:bg-surface-hover">
    <span className="min-w-0 break-words">{text}</span><X aria-hidden className="size-3.5 shrink-0" />
  </button>;
}
