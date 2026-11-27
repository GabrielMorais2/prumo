"use client";

import { useState, type FormEvent } from "react";
import type { Account, Category, EntryKind, Transaction, TransactionWrite } from "@/lib/types";
import { bankMethods } from "@/lib/types";
import { cents, decimalInput } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { EntryDialogFrame } from "@/components/EntryDialogFrame";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FinanceSelect } from "@/components/FinanceSelect";

const kinds = [
  { value: "expense", label: "Despesa" },
  { value: "income", label: "Receita" },
  { value: "transfer", label: "Transferência" },
];

export default function NewTransactionDialog({ accounts, categories, defaultDate, entry, mode, onClose, onSave, forcedKind, embedded, onBusy }: {
  accounts: Account[];
  categories: Category[];
  defaultDate: string;
  entry?: Transaction;
  mode: "new" | "edit" | "duplicate";
  onClose: () => void;
  onSave: (entry: TransactionWrite) => Promise<void>;
  forcedKind?: EntryKind;
  embedded?: boolean;
  onBusy?: (busy: boolean) => void;
}) {
  const [kind, setKind] = useState<EntryKind>(forcedKind ?? (entry?.kind === "card_payment" ? "expense" : entry?.kind ?? "expense"));
  const [paymentMethod, setPaymentMethod] = useState(entry?.payment_method ?? "none");
  const [categoryId, setCategoryId] = useState(entry?.category_id ?? "none");
  const [accountId, setAccountId] = useState(entry ? entry.account_id ?? "none" : accounts.find((account) => !account.archived_at)?.id ?? "none");
  const [destination, setDestination] = useState(entry?.destination_account_id ?? "");
  const [status, setStatus] = useState(entry?.status === "pending" || mode === "duplicate" ? "pending" : "settled");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const transfer = kind === "transfer";
  const editing = mode === "edit";
  const categoryMap = new Map(categories.map((category) => [category.id, category]));
  const availableCategories = categories.filter((category) => category.kind === kind && (
    (!category.archived_at && !categoryMap.get(category.parent_id ?? "")?.archived_at) || (editing && category.id === entry?.category_id)
  ));

  function accountOptions(original?: string | null) {
    return accounts.filter((account) => !account.archived_at || (editing && account.id === original))
      .map((account) => ({ value: account.id, label: account.name }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const amount = decimalInput(String(fields.get("amount")));
    const date = String(fields.get("date"));
    const category = availableCategories.find((item) => item.id === categoryId);
    const description = String(fields.get("description")).trim() || category?.name || (transfer ? "Transferência" : "Transação");
    const due = String(fields.get("due") ?? "");
    const settled = String(fields.get("settled") ?? "");

    if (!amount || cents(amount) <= 0n) {
      setError("Informe um valor positivo com até duas casas decimais.");
      return;
    }
    const selectedAccount = accountOptions(entry?.account_id).some((option) => option.value === accountId) ? accountId : null;
    if (transfer && (!selectedAccount || selectedAccount === destination || !accountOptions(entry?.destination_account_id).some((option) => option.value === destination))) {
      setError("Selecione duas contas distintas para a transferência.");
      return;
    }

    setSaving(true);
    onBusy?.(true);
    setError("");
    try {
      const common = { description, amount, date, notes: String(fields.get("notes") ?? "").trim() };
      await onSave(kind === "transfer"
        ? { ...common, kind, source_account_id: selectedAccount!, destination_account_id: destination }
        : {
            ...common, kind, account_id: selectedAccount, category_id: category?.id ?? null,
            status: status === "pending" ? "pending" : kind === "income" ? "received" : "paid",
            due_date: due || null, settled_date: status === "pending" ? null : settled,
            payment_method: kind === "expense" && paymentMethod !== "none" ? paymentMethod : null,
          });
    } catch {
      setError("Não foi possível salvar. Verifique se as contas e categorias continuam disponíveis.");
    } finally {
      setSaving(false);
      onBusy?.(false);
    }
  }

  const title = mode === "edit" ? "Editar lançamento" : mode === "duplicate" ? "Duplicar lançamento" : "Novo lançamento";

  return (
    <EntryDialogFrame embedded={embedded} title={title} description="Preencha os dados da movimentação financeira." saving={saving}>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <fieldset disabled={saving} className="space-y-4">
          {!forcedKind && <FinanceSelect id="entry-kind" label="Tipo" value={kind}
            options={editing ? kinds.filter((item) => (item.value === "transfer") === transfer) : kinds}
            disabled={saving || (editing && transfer)}
            onChange={(value) => { setKind(value as EntryKind); setCategoryId("none"); }} />}
          <div className="space-y-2">
            <Label htmlFor="entry-description">Descrição</Label>
            <Input id="entry-description" name="description" defaultValue={entry?.description} placeholder="Ex.: Mercado" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="entry-amount">Valor (R$)</Label>
            <Input id="entry-amount" name="amount" inputMode="decimal" defaultValue={entry?.amount} required />
          </div>
          {!transfer && (
            <FinanceSelect id="entry-category" label="Categoria ou subcategoria" value={availableCategories.some((item) => item.id === categoryId) ? categoryId : "none"} onChange={setCategoryId} disabled={saving}
              options={[{ value: "none", label: "Sem categoria" }, ...availableCategories.map((item) => ({
                value: item.id, label: item.parent_id ? `${categoryMap.get(item.parent_id)?.name} / ${item.name}` : item.name,
              }))]} />
          )}
          <FinanceSelect id="entry-account" label={transfer ? "Conta de origem" : "Conta"}
            value={accountOptions(entry?.account_id).some((option) => option.value === accountId) ? accountId : transfer ? "" : "none"}
            onChange={setAccountId} disabled={saving}
            options={[...(!transfer ? [{ value: "none", label: "Sem conta" }] : []), ...accountOptions(entry?.account_id)]} />
          {kind === "expense" && (
            <FinanceSelect id="entry-payment-method" label="Meio de pagamento" value={paymentMethod} onChange={setPaymentMethod}
              options={[{ value: "none", label: "Não informado" }, ...Object.entries(bankMethods).map(([value, label]) => ({ value, label }))]} />
          )}
          {transfer && (
            <FinanceSelect id="entry-destination" label="Conta de destino"
              value={destination !== accountId && accountOptions(entry?.destination_account_id).some((option) => option.value === destination) ? destination : ""}
              onChange={setDestination} disabled={saving}
              options={accountOptions(entry?.destination_account_id).filter((option) => option.value !== accountId)} />
          )}
          <div className="space-y-2">
            <Label htmlFor="entry-notes">Observações</Label>
            <Input id="entry-notes" name="notes" defaultValue={entry?.notes} maxLength={2000} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="entry-date">{transfer ? "Data da transferência" : "Competência"}</Label>
            <Input id="entry-date" name="date" type="date" defaultValue={entry?.date ?? defaultDate} required />
          </div>
          {!transfer && (
            <>
              <FinanceSelect id="entry-status" label="Status" value={status} onChange={setStatus} disabled={saving}
                options={[{ value: "pending", label: "Pendente" }, { value: "settled", label: kind === "income" ? "Recebido" : "Pago" }]} />
              <div className="space-y-2">
                <Label htmlFor="entry-due">Vencimento</Label>
                <Input id="entry-due" name="due" type="date" defaultValue={entry?.due_date ?? (status === "pending" ? entry?.date ?? defaultDate : "")} required={status === "pending"} />
              </div>
              {status === "settled" && (
                <div className="space-y-2">
                  <Label htmlFor="entry-settled">Data {kind === "income" ? "do recebimento" : "do pagamento"}</Label>
                  <Input id="entry-settled" name="settled" type="date" defaultValue={entry?.settled_date ?? entry?.date ?? defaultDate} required />
                </div>
              )}
            </>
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
