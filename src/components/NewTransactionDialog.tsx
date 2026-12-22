"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Account, Category, EntryKind, Transaction, TransactionWrite } from "@/lib/types";
import { GoalAllocationFields } from "@/components/GoalAllocationFields";
import type { GoalAllocation } from "@/lib/financial-goals";
import type { EntryPreset } from "@/components/GlobalEntryDialog";
import { classifyTransfer, investmentLabels, type Position } from "@/lib/investments";
import { bankMethods } from "@/lib/types";
import { cents, decimalInput } from "@/lib/money";
import { Notice } from "@/components/ui/feedback";
import { EntryActions,EntryAmount,EntryForm,EntryNotes,EntryOptions,EntryPicker,EntrySection,EntrySegment,EntryText,FinancialEntryFrame,accountOption,categoryOption,entryKinds,useEntryDraft } from "@/components/FinancialEntryForm";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";

export default function NewTransactionDialog({ accounts, categories, positions = [], preset, defaultDate, entry, mode, onClose, onSave, forcedKind, embedded, onBusy, configuration }: {
  accounts: Account[];
  categories: Category[];
  positions?: Position[];
  preset?: EntryPreset;
  defaultDate: string;
  entry?: Transaction;
  mode: "new" | "edit" | "duplicate";
  onClose: () => void;
  onSave: (entry: TransactionWrite) => Promise<void>;
  forcedKind?: EntryKind;
  embedded?: boolean;
  configuration?:ReactNode;
  onBusy?: (busy: boolean) => void;
}) {
  const [kind, setKind] = useState<EntryKind>(forcedKind ?? (entry?.kind === "card_payment" ? "expense" : entry?.kind ?? "expense"));
  const [paymentMethod, setPaymentMethod] = useEntryDraft("bank-method",entry?.payment_method ?? preset?.paymentMethod ?? "none");
  const [categoryId, setCategoryId] = useEntryDraft(`category:${kind}`,entry?.category_id ?? preset?.categoryId ?? "none");
  const [description]=useEntryDraft("description",entry?.description??preset?.description??"");
  const [suggestedCategory,setSuggestedCategory]=useState<string>();
  const [suggestionDismissed,setSuggestionDismissed]=useState("");
  const [accountId, setAccountId] = useEntryDraft(`account:${kind==="transfer"?"transfer":"bank"}`,entry ? entry.account_id ?? "none" : preset?.sourceId ?? accounts.find((account) => !account.archived_at)?.id ?? "none");
  const [destination, setDestination] = useEntryDraft("transfer-destination",entry?.destination_account_id ?? preset?.destinationId ?? "");
  const [status, setStatus] = useEntryDraft(`status:${kind}`,entry?.status === "pending" || mode === "duplicate" ? "pending" : "settled");
  const [sourcePosition, setSourcePosition] = useEntryDraft("transfer-source-position",entry?.source_position_id ?? "cash");
  const [destinationPosition, setDestinationPosition] = useEntryDraft("transfer-destination-position",entry?.destination_position_id ?? "cash");
  const [investmentReturn, setInvestmentReturn] = useState(entry?.investment_nature === "investment_return" || Boolean(preset?.investmentReturn));
  const goalEntry = preset?.goalEntry;
  const [allocations,setAllocations] = useState<GoalAllocation[]>(goalEntry ? [{goal_id:goalEntry.goalId,amount:""}] : []);
  useEffect(()=>{
    const text=description.trim();if(text.length<3||suggestionDismissed===text){setSuggestedCategory(undefined);return}
    let active=true;const timer=setTimeout(()=>{const term=`%${text.replaceAll("%","\\%").replaceAll("_","\\_")}%`;void supabase.from("financial_entries").select("description,category_id").eq("kind",kind).ilike("description",term).not("category_id","is",null).order("date",{ascending:false}).limit(30).then(({data})=>{
      if(!active)return;const normalize=(value:string)=>value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR");const normalized=normalize(text);const counts=new Map<string,number>();for(const row of data??[]){const candidate=normalize(row.description);if(candidate===normalized||candidate.startsWith(normalized)||normalized.startsWith(candidate)){if(row.category_id)counts.set(row.category_id,(counts.get(row.category_id)??0)+1)}}const best=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0];setSuggestedCategory(best&&best!==categoryId?best:undefined);
    })},250);return()=>{active=false;clearTimeout(timer)};
  },[description,kind,categoryId,suggestionDismissed]);
  const request = useRef<string>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const transfer = kind === "transfer";
  const nature = classifyTransfer(accounts.find((item) => item.id === accountId), accounts.find((item) => item.id === destination));
  const positionOptions = (id: string) => [{ value: "cash", label: "Caixa da carteira" },
    ...positions.filter((item) => item.account_id === id).map((item) => ({ value: item.id, label: item.name }))];
  const editing = mode === "edit";
  const categoryMap = new Map(categories.map((category) => [category.id, category]));
  const availableCategories = categories.filter((category) => category.kind === kind && (
    (!category.archived_at && !categoryMap.get(category.parent_id ?? "")?.archived_at) || (editing && category.id === entry?.category_id)
  ));

  function accountOptions(original?: string | null, isDestination = false) {
    return accounts.filter((account) => !account.archived_at || (editing && account.id === original))
      .filter((account)=>!goalEntry || (isDestination ? account.type === "investment" : !["investment","meal_voucher"].includes(account.type)))
      .map(accountOption);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const amount = decimalInput(String(fields.get("amount")));
    const date = String(fields.get("date"));
    const category = availableCategories.find((item) => item.id === categoryId);
    const description = String(fields.get("description")).trim() || category?.name || (transfer ? investmentLabels[nature] : investmentReturn ? "Rendimento de investimento" : "TransaÃ§Ã£o");
    const due = String(fields.get("due") ?? "");
    const settled = String(fields.get("settled") ?? "");

    if (!amount || cents(amount) <= 0n) {
      setError("Informe um valor positivo com atÃ© duas casas decimais.");
      return;
    }
    const selectedAccount = accountOptions(entry?.account_id).some((option) => option.value === accountId) ? accountId : null;
    if (transfer && (!selectedAccount || (selectedAccount === destination && sourcePosition === destinationPosition) || !accountOptions(entry?.destination_account_id,true).some((option) => option.value === destination))) {
      setError("Selecione contas ou posiÃ§Ãµes distintas para a transferÃªncia.");
      return;
    }

    const fee = transfer && nature === "redemption" ? decimalInput(String(fields.get("fee") || "0")) : "0";
    const realizedReturn = transfer && nature === "redemption" ? decimalInput(String(fields.get("return") || "0")) : "0";
    if (realizedReturn === null || cents(realizedReturn) < 0n || cents(realizedReturn) > cents(amount)) {
      setError("O rendimento no resgate deve estar entre zero e o valor bruto.");
      return;
    }
    if (fee === null || cents(fee) < 0n || cents(fee) >= cents(amount)) {
      setError("Taxas e impostos devem ser menores que o valor bruto.");
      return;
    }

    const goalAllocations = allocations.map((row)=>({ ...row,
      amount: row.amount.trim() ? decimalInput(row.amount) ?? "" : allocations.length === 1 ? amount : "",
    }));
    if (goalEntry && (nature !== "contribution" || goalAllocations.some((row)=>!row.goal_id||!row.amount||cents(row.amount)<=0n)
      || goalAllocations.reduce((sum,row)=>sum+cents(row.amount),0n)>cents(amount))) {
      setError("Confira as metas e os valores. O total destinado deve caber no aporte.");
      return;
    }

    setSaving(true);
    onBusy?.(true);
    setError("");
    try {
      const common = { description, amount, date, notes: String(fields.get("notes") ?? "").trim() };
      await onSave(kind === "transfer"
        ? { ...common, kind, source_account_id: selectedAccount!, destination_account_id: destination,
            request_id: request.current ??= crypto.randomUUID(), planned: !goalEntry && nature !== "transfer" && status === "pending", fee,
            goal_allocations: goalEntry ? goalAllocations : undefined, redemption_return: realizedReturn,
            source_position_id: sourcePosition === "cash" ? null : sourcePosition,
            destination_position_id: destinationPosition === "cash" ? null : destinationPosition }
        : {
            ...common, kind, account_id: selectedAccount,
            investment_return: kind === "income" && investmentReturn,
            request_id: kind === "income" && investmentReturn ? request.current ??= crypto.randomUUID() : undefined,
            category_id: category?.id ?? null,
            status: status === "pending" ? "pending" : kind === "income" ? "received" : "paid",
            due_date: due || null, settled_date: status === "pending" ? null : settled,
            payment_method: kind === "expense" && paymentMethod !== "none" ? paymentMethod : null,
          });
    } catch (error) {
      const details = error as { code?: string; message?: string };
      setError(details.code === "22023" && details.message ? details.message : "NÃ£o foi possÃ­vel salvar. Verifique os dados e tente novamente.");
    } finally {
      setSaving(false);
      onBusy?.(false);
    }
  }

  const title = mode === "edit" ? "Editar lanÃ§amento" : mode === "duplicate" ? "Duplicar lanÃ§amento" : "Novo lanÃ§amento";

  const amountLabel=transfer?"Valor da transferÃªncia":kind==="income"?"Valor da receita":"Valor da despesa";
  const amountError=error.startsWith("Informe um valor")?error:undefined;
  const buttonLabel=editing?"Salvar alteraÃ§Ãµes":transfer?(nature==="contribution"?"Registrar aporte":nature==="redemption"?"Registrar resgate":"Realizar transferÃªncia")
    :kind==="income"?"Adicionar receita":"Adicionar despesa";
  const dueField=<div className="space-y-2"><Label htmlFor="entry-due" required={status==="pending"}>Vencimento</Label>
    <EntryText id="entry-due" draftKey="due" name="due" type="date" defaultValue={entry?.due_date??(status==="pending"?entry?.date??defaultDate:"")} required={status==="pending"} /></div>;
  return <FinancialEntryFrame embedded={embedded} title={title} description="Informe o valor, a origem e a data da movimentaÃ§Ã£o." saving={saving} onClose={onClose}>
    <EntryForm onSubmit={submit}>
      <fieldset disabled={saving} className="grid gap-4">
        {!forcedKind&&<EntrySegment id="entry-kind" label="Tipo" value={kind}
          options={editing?entryKinds.filter((row)=>(row.value==="transfer")===transfer):entryKinds} disabled={editing&&transfer}
          onChange={(value)=>setKind(value as EntryKind)} />}
        <EntryAmount id="entry-amount" name="amount" label={amountLabel} defaultValue={entry?.amount??preset?.amount} error={amountError} />
        <div className="space-y-2"><Label htmlFor="entry-description">DescriÃ§Ã£o</Label>
          <EntryText draftKey="description" id="entry-description" name="description" defaultValue={entry?.description??preset?.description} placeholder={kind==="expense"?"Ex.: Mercado":kind==="income"?"Ex.: SalÃ¡rio":"Ex.: Reserva"} /></div>
        {suggestedCategory&&categories.find((item)=>item.id===suggestedCategory)&&<div className="flex flex-wrap items-center gap-2 rounded-control bg-primary-subtle/60 p-2 text-sm"><span>Categoria sugerida: <strong>{categories.find((item)=>item.id===suggestedCategory)?.name}</strong></span><Button type="button" size="sm" variant="outline" onClick={()=>{setCategoryId(suggestedCategory);setSuggestedCategory(undefined)}}>Usar</Button><Button type="button" size="sm" variant="ghost" onClick={()=>{setSuggestionDismissed(description.trim());setSuggestedCategory(undefined)}}>Dispensar</Button></div>}\n        {!transfer&&<EntryPicker id="entry-category" label="Categoria ou subcategoria" value={categoryId} onChange={setCategoryId} disabled={saving}
          options={[{value:"none",label:"Sem categoria"},...availableCategories.map((row)=>categoryOption(row,categoryMap.get(row.parent_id??"")))]} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <EntryPicker id="entry-account" label={transfer?"Conta de origem":"Conta financeira"}
            value={accountId} onChange={(value)=>{setAccountId(value);setSourcePosition("cash")}} disabled={saving}
            options={[...(!transfer?[{value:"none",label:"Sem conta"}]:[]),...accountOptions(entry?.account_id)]} />
          {transfer?<EntryPicker id="entry-destination" label="Conta de destino" value={destination}
            onChange={(value)=>{setDestination(value);setDestinationPosition("cash")}} disabled={saving}
            options={accountOptions(entry?.destination_account_id,true).filter((option)=>option.value!==accountId||accounts.find((item)=>item.id===accountId)?.investment_mode==="positions")} />:
            <div className="space-y-2"><Label htmlFor="entry-date" required>CompetÃªncia</Label>
              <EntryText id="entry-date" draftKey="date" name="date" type="date" defaultValue={entry?.date??defaultDate} required /></div>}
        </div>
        {configuration}
        {transfer&&<div className="space-y-2"><Label htmlFor="entry-date" required>Data da transferÃªncia</Label>
          <EntryText id="entry-date" draftKey="date" name="date" type="date" defaultValue={entry?.date??defaultDate} required /></div>}
        {transfer&&accounts.find((item)=>item.id===accountId)?.investment_mode==="positions"&&
          <EntryPicker id="entry-source-position" label="PosiÃ§Ã£o de origem" value={sourcePosition} onChange={setSourcePosition} options={positionOptions(accountId)} />}
        {transfer&&accounts.find((item)=>item.id===destination)?.investment_mode==="positions"&&
          <EntryPicker id="entry-destination-position" label="PosiÃ§Ã£o de destino" value={destinationPosition} onChange={setDestinationPosition} options={positionOptions(destination)} />}
        {transfer&&nature!=="transfer"&&<EntrySection title={investmentLabels[nature]}>
          {!goalEntry&&<EntrySegment id="transfer-status" label="Status" value={status} onChange={setStatus}
            options={[{value:"pending",label:"Previsto"},{value:"settled",label:"Realizado"}]} />}
        </EntrySection>}
        {!transfer&&<EntrySection title="LiquidaÃ§Ã£o">
          <EntrySegment id="entry-status" label="Status" showLabel={false} value={status} onChange={setStatus}
            options={[{value:"pending",label:"Pendente"},{value:"settled",label:kind==="income"?"Recebido":"Pago"}]} />
          <p className="text-caption text-muted-foreground">{status==="pending"?"O valor aparece como previsÃ£o atÃ© a liquidaÃ§Ã£o."
            :kind==="income"?"O valor entra no saldo da conta vinculada.":"O valor sai do saldo da conta vinculada."}</p>
          {status==="pending"?dueField:<div className="space-y-2">
            <Label htmlFor="entry-settled" required>Data {kind==="income"?"do recebimento":"do pagamento"}</Label>
            <EntryText id="entry-settled" draftKey="settled" name="settled" type="date" defaultValue={entry?.settled_date??entry?.date??defaultDate} required />
          </div>}
        </EntrySection>}
        {goalEntry&&<GoalAllocationFields options={goalEntry} allocations={allocations} onChange={setAllocations} />}
        <EntryOptions>
          {status==="settled"&&!transfer&&dueField}
          {kind==="expense"&&<EntryPicker id="entry-payment-method" label="Meio de pagamento" value={paymentMethod} onChange={setPaymentMethod}
            options={[{value:"none",label:"NÃ£o informado"},...Object.entries(bankMethods).map(([value,label])=>({value,label}))]} />}
          {transfer&&nature==="redemption"&&<>
            <div className="space-y-2"><Label htmlFor="entry-fee">Taxas e impostos sobre o valor bruto (R$)</Label>
              <EntryText id="entry-fee" draftKey="redemption-fee" name="fee" inputMode="decimal" defaultValue={entry?.fee??""} /></div>
            <div className="space-y-2"><Label htmlFor="entry-return">Rendimento incluÃ­do no valor bruto (R$)</Label>
              <EntryText id="entry-return" draftKey="redemption-return" name="return" inputMode="decimal" defaultValue={entry?.redemption_return??""} />
              <p className="text-caption text-muted-foreground">Informe somente rendimento recebido neste resgate que ainda nÃ£o foi registrado.</p></div>
          </>}
          {kind==="income"&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={investmentReturn} disabled={editing}
            onChange={(event)=>setInvestmentReturn(event.target.checked)} /> Rendimento ou provento creditado</label>}
          <EntryNotes id="entry-notes" defaultValue={entry?.notes} />
        </EntryOptions>
      </fieldset>
      {error&&!amountError&&<div className="mt-3"><Notice tone="error">{error}</Notice></div>}
      <EntryActions saving={saving} label={buttonLabel} />
    </EntryForm>
  </FinancialEntryFrame>;
}



