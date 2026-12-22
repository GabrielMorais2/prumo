"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";

import { Notice } from "@/components/ui/feedback";
import { EntryActions,EntryAmount,EntryForm,EntryNotes,EntryOptions,EntryPicker,EntrySection,EntryText,FinancialEntryFrame,accountOption,categoryOption,useEntryDraft } from "@/components/FinancialEntryForm";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useConfirmation } from "@/components/ui/confirm-dialog";
import { brandColor } from "@/lib/appearance";
import { cents, decimalInput } from "@/lib/money";
import { type CreditCard, type CreditPurchase, type Invoice } from "@/lib/credit";
import { supabase } from "@/lib/supabase";
import type { Account, Category } from "@/lib/types";

export type CreditAction =
  | { type: "card"; card?: CreditCard }
  | { type: "purchase";preset?:import("./GlobalEntryDialog").EntryPreset; card: CreditCard }
  | { type: "pay"; invoice: Invoice }
  | { type: "move"; invoice: Invoice; purchase: CreditPurchase }
  | { type: "refund"; purchase: CreditPurchase; available: string };

const titles = { card: "Cartão de crédito", purchase: "Nova compra", pay: "Pagar fatura", move: "Alterar fatura da compra", refund: "Estornar compra" };

export default function CreditActionDialog({ action, accounts, categories, today, onClose, onSaved, embedded, onBusy, defaultAccountId, configuration }: {
  action: CreditAction;
  accounts: Account[];
  categories: Category[];
  today: string;
  onClose: () => void;
  onSaved: (id?:string) => void;
  embedded?: boolean;
  configuration?:ReactNode;
  onBusy?: (busy: boolean) => void;
  defaultAccountId?: string | null;
}) {
  const [selection, setSelection] = useEntryDraft("category:expense",action.type === "pay" && accounts.some((a) => a.id === defaultAccountId && !a.archived_at) ? defaultAccountId! : action.type==="purchase"?action.preset?.categoryId??"none":"none");
  const confirm = useConfirmation();
  const [payingAccount, setPayingAccount] = useState(action.type === "card" ? action.card?.payment_account_id ?? "none" : "none");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef<string>(null);
  const isCard = action.type === "card";
  const expenseCategories = categories.filter((category) => category.kind === "expense" && !category.archived_at &&
    !categories.find((item) => item.id === category.parent_id)?.archived_at);
  const cover = action.type === "pay" ? action.invoice.remaining : action.type === "refund" ? action.available : "";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const get = (key: string) => String(fields.get(key) ?? "").trim();
    const amount = decimalInput(get("amount"));
    const cycle = get("cycle");
    const date = get("date");
    if (action.type !== "move" && (amount === null || (isCard ? cents(amount) < 0n : cents(amount) <= 0n))) {
      setError("Informe um valor válido com até duas casas decimais.");
      return;
    }
    if ((action.type === "move" || cycle) && !/^\d{4}-(0[1-9]|1[0-2])$/.test(cycle)) {
      setError("Informe o mês da fatura no formato AAAA-MM.");
      return;
    }
    if (action.type === "pay" && selection === "none") {
      setError("Selecione a conta pagadora.");
      return;
    }
    if (action.type === "refund" && !await confirm({ title: "Confirmar estorno?", description: "O estorno atualiza o saldo da fatura." })) return;

    setSaving(true);
    onBusy?.(true);
    setError("");
    try {
      const id = requestId.current ??= crypto.randomUUID();
      let response;
      switch (action.type) {
        case "card": {
          const payload = {
            name: get("name"), last_four: get("last-four") || null, color: get("color"),
            credit_limit: amount, closing_day: Number(get("closing")), due_day: Number(get("due")),
            institution: get("institution") || null, payment_account_id: payingAccount === "none" ? null : payingAccount,
          };
          response = action.card
            ? await supabase.from("credit_cards").update(payload).eq("id", action.card.id).select("id").single()
            : await supabase.from("credit_cards").insert(payload);
          break;
        }
        case "purchase":
          response = await supabase.rpc("credit_record_single", {
            p_id: id, p_card: action.card.id, p_description: get("description"), p_amount: amount, p_date: date,
            p_category: selection === "none" ? null : selection, p_cycle: cycle ? cycle + "-01" : null,
            p_notes: get("notes"),
          });
          break;
        case "move":
          response = await supabase.rpc("credit_move_purchase", { p_purchase: action.purchase.id, p_cycle: cycle + "-01" });
          break;
        case "pay":
          response = await supabase.rpc("credit_pay_invoice", {
            p_id: id, p_invoice: action.invoice.id, p_account: selection, p_amount: amount, p_date: date,
          });
          break;
        case "refund":
          response = await supabase.rpc("credit_refund_purchase", { p_id: id, p_purchase: action.purchase.id, p_amount: amount, p_date: date });
          break;
      }
      if (response.error) {
        setError(["22023", "42501", "23505"].includes(response.error.code) ? response.error.message : "Não foi possível salvar. Confira os dados e tente novamente.");
      } else {
        onSaved(id);
      }
    } catch {
      setError("Não foi possível confirmar a operação. Tente novamente.");
    } finally {
      setSaving(false);
      onBusy?.(false);
    }
  }

  const amountError=error.startsWith("Informe um valor")?error:undefined;
  const buttonLabel=action.type==="purchase"?"Adicionar despesa":action.type==="pay"?"Pagar fatura":action.type==="refund"?"Registrar estorno":
    isCard&&!action.card?"Adicionar cartão":"Salvar alterações";

  return <FinancialEntryFrame embedded={embedded} saving={saving} onClose={onClose}
    title={isCard?(action.card?"Editar cartão":"Novo cartão"):titles[action.type]}
    description={action.type==="purchase"?`Compra em ${action.card.name}.`:"Informe os dados da operação do cartão."}>
    <EntryForm onSubmit={submit}>
      <fieldset disabled={saving} className="grid gap-4">
        {action.type!=="move"&&<EntryAmount id="credit-amount" name="amount"
          label={isCard?"Limite total do cartão":action.type==="purchase"?"Valor da compra":action.type==="pay"?"Valor do pagamento":"Valor do estorno"}
          defaultValue={isCard?action.card?.credit_limit:action.type==="purchase"?action.preset?.amount:cover} error={amountError} />}
        {isCard&&<>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field name="name" label="Nome" defaultValue={action.card?.name} required maxLength={80} />
            <Field name="institution" label="Instituição" defaultValue={action.card?.institution??""} maxLength={80} />
          </div>
          <EntryPicker id="credit-default-account" label="Conta para pagamento" value={payingAccount} onChange={setPayingAccount}
            options={[{value:"none",label:"Sem conta padrão"},...accounts.filter((row)=>!row.archived_at||row.id===payingAccount).map(accountOption)]} />
          <div className="grid grid-cols-2 gap-3">
            <Field name="closing" label="Dia de fechamento" type="number" min={1} max={31} defaultValue={action.card?.closing_day??20} required />
            <Field name="due" label="Dia de vencimento" type="number" min={1} max={31} defaultValue={action.card?.due_day??5} required />
          </div>
          <EntryOptions><Field name="last-four" label="Últimos 4 dígitos" defaultValue={action.card?.last_four??""} inputMode="numeric" pattern="[0-9]{4}" maxLength={4} />
            <Field name="color" label="Cor" type="color" defaultValue={action.card?.color??brandColor} className="w-20" /></EntryOptions>
        </>}
        {action.type==="purchase"&&<>
          <div className="space-y-2"><Label htmlFor="credit-description" required>Descrição</Label>
            <EntryText draftKey="description" defaultValue={action.preset?.description} id="credit-description" name="description" required maxLength={160} placeholder="Ex.: Supermercado" /></div>
          <EntryPicker id="credit-category" label="Categoria ou subcategoria" value={selection} onChange={setSelection} disabled={saving}
            options={[{value:"none",label:"Sem categoria"},...expenseCategories.map((row)=>categoryOption(row,categories.find((parent)=>parent.id===row.parent_id)))]} />
          {!embedded&&<p className="text-sm text-muted-foreground">{action.card.name}</p>}
        </>}
        {configuration}
        {action.type==="pay"&&<EntryPicker id="credit-account" label="Conta pagadora" value={selection} onChange={setSelection} disabled={saving}
          options={[{value:"none",label:"Selecione uma conta"},...accounts.filter((row)=>!row.archived_at).map(accountOption)]} />}
        {!isCard&&action.type!=="move"&&<div className="space-y-2">
          <Label htmlFor="credit-date" required>{action.type==="purchase"?"Data da compra":action.type==="pay"?"Data do pagamento":"Data do estorno"}</Label>
          <EntryText draftKey="date" id="credit-date" name="date" type="date" required defaultValue={today} max={action.type==="purchase"?undefined:today} />
        </div>}
        {action.type==="purchase"&&<EntryOptions>
          <EntrySection title="Fatura"><div className="space-y-2"><Label htmlFor="credit-cycle">Mês de fechamento</Label>
            <EntryText draftKey="credit-cycle" id="credit-cycle" name="cycle" type="month" />
            <p className="text-caption text-muted-foreground">Sem mês informado, a fatura é definida pela data da compra e pelo fechamento do cartão.</p></div></EntrySection>
          <EntryNotes defaultValue={action.preset?.notes} id="credit-notes" />
        </EntryOptions>}
        {action.type==="move"&&<Field name="cycle" label="Mês de fechamento da nova fatura" type="month" required defaultValue={action.invoice.cycle_month.slice(0,7)} />}
      </fieldset>
      {error&&!amountError&&<div className="mt-3"><Notice tone="error">{error}</Notice></div>}
      <EntryActions saving={saving} label={buttonLabel} />
    </EntryForm>
  </FinancialEntryFrame>;
}

function Field({ label, name, ...input }: React.ComponentProps<typeof Input> & { label: string; name: string }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={`credit-${name}`} required={input.required}>{label}</Label>
      <Input id={`credit-${name}`} name={name} {...input} />
    </div>
  );
}
