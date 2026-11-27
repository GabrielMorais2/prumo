"use client";

import { useRef, useState, type FormEvent } from "react";
import { FinanceSelect } from "@/components/FinanceSelect";
import { Button } from "@/components/ui/button";
import { EntryDialogFrame } from "@/components/EntryDialogFrame";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cents, decimalInput } from "@/lib/money";
import { type CreditCard, type CreditPurchase, type Invoice } from "@/lib/credit";
import { supabase } from "@/lib/supabase";
import type { Account, Category } from "@/lib/types";

export type CreditAction =
  | { type: "card"; card?: CreditCard }
  | { type: "purchase"; card: CreditCard }
  | { type: "pay"; invoice: Invoice }
  | { type: "move"; invoice: Invoice; purchase: CreditPurchase }
  | { type: "refund"; purchase: CreditPurchase; available: string };

const titles = { card: "Cartão de crédito", purchase: "Nova compra", pay: "Pagar fatura", move: "Alterar fatura da compra", refund: "Estornar compra" };

export default function CreditActionDialog({ action, accounts, categories, today, onClose, onSaved, embedded, onBusy, defaultAccountId }: {
  action: CreditAction;
  accounts: Account[];
  categories: Category[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
  embedded?: boolean;
  onBusy?: (busy: boolean) => void;
  defaultAccountId?: string | null;
}) {
  const [selection, setSelection] = useState(action.type === "pay" && accounts.some((a) => a.id === defaultAccountId && !a.archived_at) ? defaultAccountId! : "none");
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
    if (action.type === "refund" && !window.confirm("Confirmar o estorno e a alteração no saldo da fatura?")) return;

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
        onSaved();
      }
    } catch {
      setError("Não foi possível confirmar a operação. Tente novamente.");
    } finally {
      setSaving(false);
      onBusy?.(false);
    }
  }

  return (
    <EntryDialogFrame embedded={embedded} saving={saving} title={isCard ? (action.card ? "Editar cartão" : "Novo cartão") : titles[action.type]}
      description="Informe os dados da operação do cartão.">
      <form className="mt-5 space-y-4" onSubmit={submit}>
        <fieldset disabled={saving} className="space-y-4">
          {action.type === "card" && (
            <>
              <Field name="name" label="Nome" defaultValue={action.card?.name} required maxLength={80} />
              <Field name="institution" label="Instituição" defaultValue={action.card?.institution ?? ""} maxLength={80} />
              <FinanceSelect id="credit-default-account" label="Conta para pagamento" value={payingAccount} onChange={setPayingAccount}
                options={[{ value: "none", label: "Sem conta padrão" }, ...accounts.filter((account) => !account.archived_at || account.id === payingAccount).map((account) => ({
                  value: account.id, label: account.name,
                }))]} />
              <Field name="last-four" label="Últimos 4 dígitos (opcional)" defaultValue={action.card?.last_four ?? ""} inputMode="numeric" pattern="[0-9]{4}" maxLength={4} />
              <Field name="color" label="Cor" type="color" defaultValue={action.card?.color ?? "#7044df"} className="w-20" />
              <div className="grid grid-cols-2 gap-3">
                <Field name="closing" label="Dia de fechamento" type="number" min={1} max={31} defaultValue={action.card?.closing_day ?? 20} required />
                <Field name="due" label="Dia de vencimento" type="number" min={1} max={31} defaultValue={action.card?.due_day ?? 5} required />
              </div>
            </>
          )}
          {action.type === "purchase" && (
            <>
              <Field name="description" label="Descrição" required maxLength={160} />
              <Field name="notes" label="Observações" maxLength={2000} />
              <FinanceSelect id="credit-category" label="Categoria" value={selection} onChange={setSelection} disabled={saving}
                options={[{ value: "none", label: "Sem categoria" }, ...expenseCategories.map((item) => ({
                  value: item.id,
                  label: item.parent_id ? `${categories.find((parent) => parent.id === item.parent_id)?.name} / ${item.name}` : item.name,
                }))]} />
            </>
          )}
          {action.type === "pay" && (
            <FinanceSelect id="credit-account" label="Conta pagadora" value={selection} onChange={setSelection} disabled={saving}
              options={[{ value: "none", label: "Selecione uma conta" }, ...accounts.filter((account) => !account.archived_at).map((account) => ({
                value: account.id, label: account.name,
              }))]} />
          )}
          {action.type !== "move" && (
            <Field name="amount" label={isCard ? "Limite total (R$)" : "Valor (R$)"} inputMode="decimal" required
              defaultValue={isCard ? action.card?.credit_limit : cover} />
          )}
          {!isCard && action.type !== "move" && (
            <Field name="date" label={action.type === "purchase" ? "Data da compra" : action.type === "pay" ? "Data do pagamento" : "Data do estorno"}
              type="date" required defaultValue={today} max={action.type === "purchase" ? undefined : today} />
          )}
          {(action.type === "purchase" || action.type === "move") && (
            <Field name="cycle" label={action.type === "move" ? "Mês de fechamento da nova fatura" : "Mês de fechamento (opcional)"}
              type="month" required={action.type === "move"} defaultValue={action.type === "move" ? action.invoice.cycle_month.slice(0, 7) : ""} />
          )}
        </fieldset>
        {error && <p role="alert" className="text-sm text-expense">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="submit" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
        </div>
      </form>
    </EntryDialogFrame>
  );
}

function Field({ label, name, ...input }: React.ComponentProps<typeof Input> & { label: string; name: string }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={`credit-${name}`}>{label}</Label>
      <Input id={`credit-${name}`} name={name} {...input} />
    </div>
  );
}
