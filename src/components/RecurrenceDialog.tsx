"use client";

import { useRef, useState, type ComponentProps, type FormEvent } from "react";
import { EntryDialogFrame } from "@/components/EntryDialogFrame";
import { FinanceSelect } from "@/components/FinanceSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cents, decimalInput } from "@/lib/money";
import { frequencies, recurrenceError, type Occurrence, type Series } from "@/lib/recurrences";
import { supabase } from "@/lib/supabase";
import { bankMethods, type Account, type Category, type Kind } from "@/lib/types";

export type RecurrenceAction =
  | { type: "create"; kind: Kind; cardId?: string }
  | { type: "edit"; series: Series; occurrence?: Occurrence }
  | { type: "post"; series: Series; occurrence: Occurrence };

const options = (entries: Record<string, string>) => Object.entries(entries).map(([value,label])=>({value,label}));

export default function RecurrenceDialog({ action, accounts, categories, today, onClose, onSaved, embedded, onBusy }: {
  action: RecurrenceAction; accounts: Account[]; categories: Category[]; today: string;
  onClose: () => void; onSaved: () => void; embedded?: boolean; onBusy?: (busy:boolean)=>void;
}) {
  const create = action.type === "create";
  const post = action.type === "post";
  const source = create ? undefined : action.occurrence ?? action.series;
  const kind = create ? action.kind : action.series.kind;
  const cardId = create ? action.cardId : action.series.card_id;
  const [category,setCategory] = useState(source?.category_id ?? "none");
  const [account,setAccount] = useState(accounts.find((item)=>!item.archived_at)?.id ?? "");
  const [method,setMethod] = useState("none");
  const [frequency,setFrequency] = useState("monthly");
  const [unit,setUnit] = useState("days");
  const [ending,setEnding] = useState("unlimited");
  const [valueType,setValueType] = useState("fixed");
  const [scope,setScope] = useState(action.type === "edit" && action.occurrence ? "one" : "all");
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const request = useRef<string>(null);
  const categoryMap = new Map(categories.map((item)=>[item.id,item]));
  const categoryOptions = categories.filter((item)=>item.kind===kind && !item.archived_at && !categoryMap.get(item.parent_id??"")?.archived_at);
  const posted = post && action.occurrence.state === "posted";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const get = (key:string)=>String(data.get(key)??"").trim();
    const amount = posted ? action.occurrence.amount : decimalInput(get("amount"));
    if (!amount || cents(amount)<=0n || (create && !cardId && !account)) {
      setError("Informe um valor positivo e selecione a conta, quando aplicável.");
      return;
    }
    if (action.type === "edit" && scope !== "one" && !window.confirm("Aplicar a alteração às ocorrências elegíveis da série?")) return;
    setError(""); setSaving(true); onBusy?.(true);
    try {
      const common = { p_description:get("description"),p_amount:amount,p_category:category==="none"?null:category,p_notes:get("notes") };
      const response = create
        ? await supabase.rpc("recurring_create",{
            ...common, p_id: request.current ??= crypto.randomUUID(),p_kind:kind,p_start:get("start"),
            p_end:ending==="date"?get("end"):null,p_count:ending==="count"?Number(get("count")):null,
            p_frequency:frequency,p_interval:Number(get("interval")),p_unit:unit,p_variable:valueType==="variable",
            p_account:cardId?null:account,p_card:cardId??null,p_method:method==="none"?null:method,
          })
        : action.type==="edit"
          ? await supabase.rpc("recurring_edit",{
              ...common,p_occurrence:action.occurrence?.id??null,p_rule:action.series.id,p_scope:scope,
              p_due:scope==="one"?get("due")||null:null,
            })
          : await supabase.rpc("recurring_post",{p_occurrence:action.occurrence.id,p_amount:amount,p_date:get("effective")});
      if (response.error) setError(recurrenceError(response.error));
      else onSaved();
    } catch {
      setError("Não foi possível confirmar a operação. Tente novamente.");
    } finally {
      setSaving(false); onBusy?.(false);
    }
  }

  const title = create ? "Nova recorrência" : !post ? "Editar recorrência" : posted ? "Alterar data efetiva" : cardId ? "Confirmar cobrança" : kind==="income" ? "Registrar recebimento" : "Registrar pagamento";
  return (
    <EntryDialogFrame embedded={embedded} title={title} description="Dados e alcance da operação recorrente." saving={saving}>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <fieldset disabled={saving} className="space-y-4">
          {action.type==="edit" && (
            <FinanceSelect id="recurring-scope" label="Alcance da alteração" value={scope} onChange={setScope}
              options={action.occurrence ? options({one:"Somente esta ocorrência",future:"Esta e as futuras",all:"Toda a série em aberto"}) : options({all:"Toda a série em aberto"})} />
          )}
          {!post && <>
            <Field name="description" label="Descrição" defaultValue={source?.description} required maxLength={140} />
            <FinanceSelect id="recurring-category" label="Categoria ou subcategoria" value={categoryOptions.some((item)=>item.id===category)?category:"none"}
              onChange={setCategory} options={[{value:"none",label:"Sem categoria"},...categoryOptions.map((item)=>({
                value:item.id,label:item.parent_id?`${categoryMap.get(item.parent_id)?.name} / ${item.name}`:item.name,
              }))]} />
            <Field name="notes" label="Observações" defaultValue={source?.notes} maxLength={2000} />
          </>}
          {create && (
            <>
              {!cardId && <FinanceSelect id="recurring-account" label="Conta financeira" value={account} onChange={setAccount}
                options={accounts.filter((item)=>!item.archived_at).map((item)=>({value:item.id,label:item.name}))} />}
              {!cardId && kind==="expense" && <FinanceSelect id="recurring-method" label="Meio de pagamento" value={method} onChange={setMethod}
                options={options({none:"Não informado",...bankMethods})} />}
              <FinanceSelect id="recurring-value-mode" label="Tipo de valor" value={valueType} onChange={setValueType}
                options={options({fixed:"Fixo",variable:"Variável, com estimativa"})} />
            </>
          )}
          {posted ? <p className="text-sm text-muted-foreground">{action.occurrence.description}</p> :
            <Field name="amount" label={post?"Valor efetivo (R$)":valueType==="variable"?"Valor estimado (R$)":"Valor (R$)"}
              defaultValue={source?.amount} inputMode="decimal" required />}
          {create && <>
            <div className="grid grid-cols-2 gap-3">
              <FinanceSelect id="recurring-frequency" label="Frequência" value={frequency} onChange={setFrequency} options={options(frequencies)} />
              <Field name="interval" label="Repetir a cada" type="number" min={1} max={365} defaultValue={1} required />
            </div>
            {frequency==="custom" && <FinanceSelect id="recurring-unit" label="Unidade do intervalo" value={unit} onChange={setUnit}
              options={options({days:"Dias",weeks:"Semanas",months:"Meses"})} />}
            <Field name="start" label="Data de início" type="date" defaultValue={today} required />
            <FinanceSelect id="recurring-ending" label="Encerramento" value={ending} onChange={setEnding}
              options={options({unlimited:"Por tempo indeterminado",date:"Em uma data",count:"Após algumas ocorrências"})} />
            {ending==="date" && <Field name="end" label="Data de término" type="date" required />}
            {ending==="count" && <Field name="count" label="Quantidade de ocorrências" type="number" min={1} max={10000} required />}
          </>}
          {action.type==="edit" && scope==="one" && <Field name="due" label="Data da ocorrência" type="date" defaultValue={action.occurrence?.due_on} required />}
          {post && <Field name="effective" label={cardId?"Data da cobrança":"Data efetiva"} type="date" required max={today}
            defaultValue={action.occurrence.settled_date ?? (action.occurrence.due_on <= today ? action.occurrence.due_on : today)} />}
        </fieldset>
        {error && <p role="alert" className="text-sm text-expense">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={saving}>{saving?"Salvando…":"Salvar"}</Button>
        </div>
      </form>
    </EntryDialogFrame>
  );
}

function Field({name,label,...props}:ComponentProps<typeof Input>&{name:string;label:string}) {
  return <div className="space-y-2"><Label htmlFor={`recurrence-${name}`}>{label}</Label><Input id={`recurrence-${name}`} name={name} {...props}/></div>;
}
