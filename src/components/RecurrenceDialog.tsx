"use client";

import { useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { EntryActions,EntryAmount,EntryForm,EntryNotes,EntryOptions,EntryPicker,EntrySection,EntrySegment,EntryText,FinancialEntryFrame,accountOption,categoryOption,useEntryDraft } from "@/components/FinancialEntryForm";
import { Notice } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useConfirmation } from "@/components/ui/confirm-dialog";
import { cents, decimalInput } from "@/lib/money";
import { frequencies, recurrenceError, type Occurrence, type Series } from "@/lib/recurrences";
import { supabase } from "@/lib/supabase";
import { bankMethods, type Account, type Category, type EntryKind } from "@/lib/types";

export type RecurrenceAction =
  | { type: "create";accountId?:string;method?:string; kind: EntryKind; cardId?: string; destinationId?: string }
  | { type: "edit"; series: Series; occurrence?: Occurrence }
  | { type: "post"; series: Series; occurrence: Occurrence };

const options = (entries: Record<string, string>) => Object.entries(entries).map(([value,label])=>({value,label}));

export default function RecurrenceDialog({ action, accounts, categories, today, onClose, onSaved, embedded, onBusy, configuration }: {
  action: RecurrenceAction; accounts: Account[]; categories: Category[]; today: string;
  onClose: () => void; onSaved: (id?:string) => void; embedded?: boolean; configuration?:ReactNode; onBusy?: (busy:boolean)=>void;
}) {
  const create = action.type === "create";
  const confirm = useConfirmation();
  const post = action.type === "post";
  const source = create ? undefined : action.occurrence ?? action.series;
  const kind = create ? action.kind : action.series.kind;
  const cardId = create ? action.cardId : action.series.card_id;
  const [category,setCategory] = useEntryDraft(`category:${kind}`,source?.category_id ?? "none");
  const transfer = kind === "transfer";
  const candidateAccounts=accounts.filter((row)=>!row.archived_at&&(!transfer||row.type!=="investment"));
  const [selectedAccount,setAccount] = useEntryDraft(action.type==="create"?"account:"+action.kind:"account:bank",(action.type==="create"?action.accountId:undefined)??candidateAccounts[0]?.id??"");
  const account=candidateAccounts.some((row)=>row.id===selectedAccount)?selectedAccount:"";
  const [destination,setDestination] = useEntryDraft("transfer-destination",create?action.destinationId??"":"");
  const [method,setMethod] = useEntryDraft("bank-method",action.type==="create"?action.method??"none":"none");
  const [frequency,setFrequency] = useEntryDraft("recurrence-frequency","monthly");
  const [unit,setUnit] = useEntryDraft("recurrence-unit","days");
  const [ending,setEnding] = useEntryDraft("recurrence-ending","unlimited");
  const [valueType,setValueType] = useEntryDraft("recurrence-value-mode","fixed");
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
    if (!amount || cents(amount)<=0n || (create && !cardId && (!account || account==="none" || (transfer && !destination)))) {
      setError("Informe um valor positivo e selecione a conta, quando aplicável.");
      return;
    }
    if (action.type === "edit" && scope !== "one" && !await confirm({ title: "Aplicar alterações à série?", description: "A alteração será aplicada às ocorrências elegíveis no alcance escolhido." })) return;
    setError(""); setSaving(true); onBusy?.(true);
    try {
      const common = { p_description:get("description"),p_amount:amount,p_category:category==="none"?null:category,p_notes:get("notes") };
      const response = create
        ? transfer ? await supabase.rpc("recurring_create_contribution", {
            p_id: request.current ??= crypto.randomUUID(), p_description: common.p_description || "Aporte recorrente",
            p_amount: amount, p_notes: common.p_notes, p_account: account, p_destination: destination,
            p_start: get("start"), p_end: ending === "date" ? get("end") : null,
            p_count: ending === "count" ? Number(get("count")) : null, p_frequency: frequency,
            p_interval: Number(get("interval")), p_unit: unit, p_variable: valueType === "variable",
          }) : await supabase.rpc("recurring_create",{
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
      else onSaved(create?request.current??undefined:undefined);
    } catch {
      setError("Não foi possível confirmar a operação. Tente novamente.");
    } finally {
      setSaving(false); onBusy?.(false);
    }
  }

  const title = create ? "Nova recorrência" : !post ? "Editar recorrência" : posted ? "Alterar data efetiva" : cardId ? "Confirmar cobrança" : transfer ? "Confirmar aporte" : kind==="income" ? "Registrar recebimento" : "Registrar pagamento";
  const buttonLabel=create?kind==="income"?"Criar receita recorrente":transfer?"Criar aporte recorrente":"Criar despesa recorrente":post?title:"Salvar alterações";
  return <FinancialEntryFrame embedded={embedded} title={title} description="Escolha quando e como o lançamento se repete." saving={saving} onClose={onClose}>
    <EntryForm onSubmit={submit}>
      <fieldset disabled={saving} className="grid gap-4">
        {posted?<p className="text-sm text-muted-foreground">{action.occurrence.description}</p>:
          <EntryAmount id="recurrence-amount" name="amount" label={post?"Valor efetivo":valueType==="variable"?"Valor estimado":transfer?"Valor do aporte":
            kind==="income"?"Valor da receita":"Valor da despesa"} defaultValue={source?.amount} />}
        {action.type==="edit"&&<EntryPicker id="recurring-scope" label="Alcance da alteração" value={scope} onChange={setScope}
          options={action.occurrence?options({one:"Somente esta ocorrência",future:"Esta e as futuras",all:"Toda a série em aberto"}):options({all:"Toda a série em aberto"})} />}
        {!post&&<>
          <div className="space-y-2"><Label htmlFor="recurrence-description" required>Descrição</Label>
            <EntryText draftKey="description" id="recurrence-description" name="description" defaultValue={source?.description??(transfer?"Aporte recorrente":"")} required maxLength={140} /></div>
          {!transfer&&<EntryPicker id="recurring-category" label="Categoria ou subcategoria"
            value={categoryOptions.some((item)=>item.id===category)?category:"none"} onChange={setCategory}
            options={[{value:"none",label:"Sem categoria"},...categoryOptions.map((row)=>categoryOption(row,categoryMap.get(row.parent_id??"")))]} />}
        </>}
        {create&&(!cardId||transfer)&&<div className={transfer?"grid gap-3 sm:grid-cols-2":"grid gap-3"}>
          {!cardId&&<EntryPicker id="recurring-account" label={transfer?"Conta de origem":"Conta financeira"} value={account} onChange={setAccount}
            options={candidateAccounts.map(accountOption)} />}
          {transfer&&<EntryPicker id="recurring-destination" label="Carteira de destino" value={destination} onChange={setDestination}
            options={accounts.filter((row)=>!row.archived_at&&row.type==="investment").map(accountOption)} />}
        </div>}
        {configuration}
        {create&&<EntrySection title="Repetição">
          <EntrySegment id="recurring-value-mode" label="Tipo de valor" value={valueType} onChange={setValueType}
            options={options({fixed:"Fixo",variable:"Variável"})} />
          <div className="grid gap-3 sm:grid-cols-2">
            <EntryPicker id="recurring-frequency" label="Frequência" value={frequency} onChange={setFrequency} options={options(frequencies)} />
            <div className="space-y-2"><Label htmlFor="recurrence-interval" required>Repetir a cada</Label>
              <EntryText draftKey="recurrence-interval" id="recurrence-interval" name="interval" type="number" min={1} max={365} defaultValue={1} required /></div>
            {frequency==="custom"&&<EntryPicker id="recurring-unit" label="Unidade do intervalo" value={unit} onChange={setUnit}
              options={options({days:"Dias",weeks:"Semanas",months:"Meses"})} />}
            <div className="space-y-2"><Label htmlFor="recurrence-start" required>Data de início</Label>
              <EntryText draftKey="date" id="recurrence-start" name="start" type="date" defaultValue={today} required /></div>
            <EntryPicker id="recurring-ending" label="Encerramento" value={ending} onChange={setEnding}
              options={options({unlimited:"Por tempo indeterminado",date:"Em uma data",count:"Após algumas ocorrências"})} />
            {ending==="date"&&<div className="space-y-2"><Label htmlFor="recurrence-end" required>Data de término</Label>
              <EntryText draftKey="recurrence-end" id="recurrence-end" name="end" type="date" required /></div>}
            {ending==="count"&&<div className="space-y-2"><Label htmlFor="recurrence-count" required>Quantidade de ocorrências</Label>
              <EntryText draftKey="recurrence-count" id="recurrence-count" name="count" type="number" min={1} max={10000} required /></div>}
          </div>
        </EntrySection>}
        {!post&&<EntryOptions>
          {create&&!cardId&&kind==="expense"&&<EntryPicker id="recurring-method" label="Meio de pagamento" value={method} onChange={setMethod}
            options={options({none:"Não informado",...bankMethods})} />}
          <EntryNotes id="recurrence-notes" defaultValue={source?.notes} />
        </EntryOptions>}
        {action.type==="edit"&&scope==="one"&&<Field name="due" label="Data da ocorrência" type="date" defaultValue={action.occurrence?.due_on} required />}
        {post&&<Field name="effective" label={cardId?"Data da cobrança":"Data efetiva"} type="date" required max={today}
          defaultValue={action.occurrence.settled_date??(action.occurrence.due_on<=today?action.occurrence.due_on:today)} />}
      </fieldset>
      {error&&<div className="mt-3"><Notice tone="error">{error}</Notice></div>}
      <EntryActions saving={saving} label={buttonLabel} />
    </EntryForm>
  </FinancialEntryFrame>;
}

function Field({name,label,...props}:ComponentProps<typeof Input>&{name:string;label:string}) {
  return <div className="space-y-2"><Label htmlFor={`recurrence-${name}`} required={props.required}>{label}</Label><Input id={`recurrence-${name}`} name={name} {...props}/></div>;
}
