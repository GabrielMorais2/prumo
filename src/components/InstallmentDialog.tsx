"use client";

import { useRef, useState, type ComponentProps, type FormEvent } from "react";
import { FinanceSelect } from "@/components/FinanceSelect";
import { Button } from "@/components/ui/button";
import { EntryDialogFrame } from "@/components/EntryDialogFrame";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { currentCycle, nextCycle, shortDate, type CreditCard, type Invoice } from "@/lib/credit";
import { iso } from "@/lib/format";
import { asDecimal, methods, type Part, type Plan } from "@/lib/installments";
import { cents, decimalInput, formatCents } from "@/lib/money";
import { supabase } from "@/lib/supabase";
import type { Account, Category } from "@/lib/types";

type Operation = "edit" | "cancel" | "cancel_plan" | "advance" | "pay";
export type InstallmentAction =
  | { type: "create"; cardId?: string }
  | { type: "update"; plan: Plan }
  | { type: Operation; plan: Plan; parts: Part[] };

const titles = {
  create: "Nova compra parcelada", update: "Editar compra parcelada", edit: "Editar parcela",
  cancel: "Cancelar parcelas", cancel_plan: "Cancelar parcelamento", advance: "Antecipar parcelas", pay: "Registrar pagamento",
};

export default function InstallmentDialog({ action, cards, accounts, categories, today, onClose, onSaved, embedded, onBusy, invoices = [] }: {
  action: InstallmentAction;
  cards: CreditCard[];
  accounts: Account[];
  categories: Category[];
  today: string;
  onClose: () => void;
  onSaved: (id: string) => void;
  embedded?: boolean;
  onBusy?: (busy: boolean) => void;
  invoices?: Invoice[];
}) {
  const creating = action.type === "create";
  const plan = "plan" in action ? action.plan : undefined;
  const [method, setMethod] = useState(creating && action.cardId ? "card" : "boleto");
  const [account, setAccount] = useState(accounts.find((item) => !item.archived_at)?.id ?? "");
  const [card, setCard] = useState(creating && action.cardId ? action.cardId : cards.find((item) => !item.archived_at)?.id ?? "");
  const [category, setCategory] = useState(plan?.category_id ?? "none");
  const [inputMode, setInputMode] = useState("total");
  const [value, setValue] = useState("");
  const [quantity, setQuantity] = useState(3);
  const [next, setNext] = useState(1);
  const [started, setStarted] = useState(false);
  const [purchaseDate, setPurchaseDate] = useState(today);
  const [firstDate, setFirstDate] = useState(creating && action.cardId ? "" : today);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef<string>(null);
  const credit = creating ? method === "card" : Boolean(plan?.card_id);
  const expenseCategories = new Map(categories.map((item) => [item.id, item]));
  const categoryOptions = categories.filter((item) => item.kind === "expense" && (
    (!item.archived_at && !expenseCategories.get(item.parent_id ?? "")?.archived_at) || item.id === plan?.category_id
  ));
  const normalized = decimalInput(value);
  const requested = normalized ? cents(normalized) : 0n;
  const validQuantity = Number.isInteger(quantity) && quantity >= 2 && quantity <= 120;
  const count = validQuantity ? BigInt(quantity) : 1n;
  const total = inputMode === "part" ? requested * count : requested;
  const currentPart = "parts" in action && action.parts.length === 1 ? action.parts[0] : undefined;
  const affectsMoney = action.type !== "update";
  const selectedCard = cards.find((item) => item.id === card);
  const previewStart = credit ? (firstDate ? firstDate + "-01" : selectedCard && purchaseDate ? currentCycle(selectedCard, purchaseDate, invoices) : "") : firstDate;
  const preview = creating && validQuantity && total >= count && previewStart && next <= quantity
    ? Array.from({ length: Math.min(4, quantity - next + 1) }, (_, offset) => {
        const base = nextCycle(previewStart, offset);
        const [year, month] = base.split("-").map(Number);
        const partNumber = next + offset;
        const snapshot = invoices.find((invoice) => invoice.card_id === card && invoice.cycle_month === base);
        const inMonth = (day: number) => iso(year, month - 1, Math.min(day, new Date(year, month, 0).getDate()));
        let due = inMonth(Number(previewStart.slice(8, 10)));
        if (credit && selectedCard) {
          due = snapshot?.due_on ?? inMonth(selectedCard.due_day);
          if (!snapshot && due <= inMonth(selectedCard.closing_day)) {
            const [y, m] = nextCycle(base, 1).split("-").map(Number);
            due = iso(y, m - 1, Math.min(selectedCard.due_day, new Date(y, m, 0).getDate()));
          }
        }
        return { number: partNumber, due, amount: total / count + (BigInt(partNumber) <= total % count ? 1n : 0n) };
      }) : [];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const get = (key: string) => String(fields.get(key) ?? "").trim();
    setError("");
    if (creating && (!validQuantity || total < count || total > 999999999999n || !Number.isInteger(next) || next < 1 || next > quantity + 1 ||
      (credit ? !card : !account))) {
      setError("Confira o valor, a quantidade de parcelas e a forma de pagamento.");
      return;
    }

    const historical = decimalInput(get("historical"));
    const editAmount = decimalInput(get("edit-amount"));
    const discount = decimalInput(get("discount") || "0");
    if ((get("historical") && (historical === null || cents(historical) < 0n)) ||
      (action.type === "edit" && (!editAmount || cents(editAmount) <= 0n)) ||
      (action.type === "advance" && (discount === null || cents(discount) < 0n))) {
      setError("Informe valores válidos com até duas casas decimais.");
      return;
    }
    const first = get("first");
    const date = get("date");
    const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
    if ((creating && credit && first && !monthPattern.test(first)) || (action.type === "edit" && credit && !monthPattern.test(date))) {
      setError("Informe o mês no formato AAAA-MM.");
      return;
    }
    if (affectsMoney && !window.confirm(`Confirmar: ${titles[action.type].toLowerCase()}?`)) return;

    setSaving(true);
    onBusy?.(true);
    try {
      const id = requestId.current ??= crypto.randomUUID();
      const categoryId = category === "none" ? null : category;
      const response = creating
        ? await supabase.rpc("installment_create", {
            p_id: id, p_description: get("description"), p_total: asDecimal(total), p_count: quantity, p_purchase: get("purchase"),
            p_first: first ? (credit ? first + "-01" : first) : null, p_next: next,
            p_historical: next > 1 && get("historical") ? historical : null, p_method: method,
            p_account: credit ? null : account, p_card: credit ? card : null, p_category: categoryId, p_notes: get("notes"),
          })
        : action.type === "update"
          ? await supabase.rpc("installment_update", {
              p_id: id, p_plan: action.plan.id, p_description: get("description"), p_category: categoryId, p_notes: get("notes"),
            })
          : await supabase.rpc("installment_manage", {
              p_id: id, p_plan: action.plan.id, p_action: action.type, p_parts: action.parts.map((item) => item.id),
              p_date: date ? (action.type === "edit" && credit ? date + "-01" : date) : null,
              p_discount: action.type === "advance" ? discount : "0", p_amount: action.type === "edit" ? editAmount : null,
            });
      if (response.error) {
        setError(["22023","42501","23505"].includes(response.error.code)
          ? response.error.message : "Não foi possível salvar o parcelamento. Confira os dados e tente novamente.");
      } else {
        onSaved(plan?.id ?? id);
      }
    } catch {
      setError("Não foi possível confirmar a operação. Tente novamente.");
    } finally {
      setSaving(false);
      onBusy?.(false);
    }
  }

  return (
    <EntryDialogFrame embedded={embedded} title={titles[action.type]} description="Gerencie os dados e compromissos da compra." saving={saving}>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <fieldset disabled={saving} className="space-y-4">
          {(creating || action.type === "update") && (
            <>
              <Field name="description" label="Descrição" defaultValue={plan?.description} maxLength={140} required />
              <FinanceSelect id="installment-category" label="Categoria ou subcategoria" value={category} onChange={setCategory} disabled={saving}
                options={[{ value: "none", label: "Sem categoria" }, ...categoryOptions.map((item) => ({
                  value: item.id, label: item.parent_id ? `${expenseCategories.get(item.parent_id)?.name} / ${item.name}` : item.name,
                }))]} />
            </>
          )}
          {creating && (
            <>
              {(!embedded || !credit) && <FinanceSelect id="installment-method" label="Meio de pagamento" value={method}
                onChange={(value) => { setMethod(value); setFirstDate(value === "card" ? "" : today); }} disabled={saving}
                options={Object.entries(methods).filter(([value]) => !embedded || value !== "card").map(([value, label]) => ({ value, label }))} />}
              {(!embedded || !credit) && <FinanceSelect id="installment-source" label={credit ? "Cartão" : "Conta"} value={credit ? card : account}
                onChange={credit ? setCard : setAccount} disabled={saving}
                options={(credit ? cards : accounts).filter((item) => !item.archived_at).map((item) => ({ value: item.id, label: item.name }))} />}
              <FinanceSelect id="installment-value-mode" label="Calcular pelo" value={inputMode} onChange={setInputMode} disabled={saving}
                options={[{ value: "total", label: "Valor total" }, { value: "part", label: "Valor da parcela" }]} />
              <div className="grid grid-cols-2 gap-3">
                <Field name="purchase-value" label={inputMode === "total" ? "Total (R$)" : "Parcela (R$)"} value={value}
                  onChange={(event) => setValue(event.target.value)} inputMode="decimal" required />
                <Field name="count" label="Quantidade" type="number" min={2} max={120} value={quantity || ""}
                  onChange={(event) => { const value = Number(event.target.value); setQuantity(value); setNext((last) => Math.min(last, Math.max(1, value + 1))); }} required />
              </div>
              {total >= count && validQuantity && (
                <p role="status" className="text-sm text-muted-foreground">
                  Total {formatCents(total)} · {formatCents(total / count)} por parcela
                  {total % count > 0n && ` (+1 centavo nas primeiras ${total % count})`}
                </p>
              )}
              <Field name="purchase" label="Data da compra" type="date" value={purchaseDate} onChange={(event) => setPurchaseDate(event.target.value)} required />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={started}
                onChange={(event) => { setStarted(event.target.checked); if (!event.target.checked) setNext(1); }} /> Parcelamento já iniciado</label>
              {started && <Field name="next" label="Próxima parcela a pagar" type="number" min={1} max={quantity + 1} value={next || ""}
                onChange={(event) => setNext(Number(event.target.value))} required />}
              <Field key={method} name="first" label={credit ? "Mês de fechamento da primeira fatura a pagar" : "Data do próximo vencimento"}
                type={credit ? "month" : "date"} value={firstDate} onChange={(event) => setFirstDate(event.target.value)} required={!credit || next > 1} />
              {next > 1 && <Field name="historical" label="Valor já liquidado (opcional)" inputMode="decimal" />}
              {preview.length > 0 && <ul aria-label="Prévia de vencimentos" className="rounded-md border border-border p-3 text-sm">
                {preview.map((item) => <li key={item.number}>{item.number}/{quantity} · {shortDate(item.due)} · {formatCents(item.amount)}</li>)}
                {quantity - next + 1 > preview.length && <li>Mais {quantity - next + 1 - preview.length} parcelas</li>}
              </ul>}
            </>
          )}
          {(creating || action.type === "update") && (
            <div className="space-y-2">
              <Label htmlFor="installment-notes">Observações</Label>
              <textarea id="installment-notes" name="notes" defaultValue={plan?.notes} maxLength={2000}
                className="min-h-16 w-full rounded-md border border-input bg-secondary px-3 py-2 text-sm" />
            </div>
          )}
          {action.type === "edit" && (
            <>
              <Field name="edit-amount" label="Valor (R$)" inputMode="decimal" defaultValue={currentPart?.amount} required />
              <Field name="date" label={credit ? "Mês de fechamento da fatura" : "Vencimento"} type={credit ? "month" : "date"}
                defaultValue={credit ? currentPart?.competence.slice(0, 7) : currentPart?.due_on} required />
            </>
          )}
          {(action.type === "pay" || action.type === "advance") && (
            <Field name="date" label={action.type === "pay" ? "Data do pagamento" : "Data da antecipação"} type="date"
              min={plan?.purchased_on} max={today} defaultValue={today} required />
          )}
          {action.type === "advance" && (
            <>
              <Field name="discount" label="Desconto total (R$)" inputMode="decimal" defaultValue="0" />
              <p className="text-sm text-muted-foreground">{credit ? "As parcelas vão para uma fatura anterior. O caixa muda quando essa fatura for paga." : "As parcelas selecionadas serão liquidadas na data informada."}</p>
            </>
          )}
          {(action.type === "cancel" || action.type === "cancel_plan") && (
            <p className="text-sm text-muted-foreground">A operação extingue as obrigações em aberto e conserva os pagamentos já registrados.</p>
          )}
        </fieldset>
        {error && <p role="alert" className="text-sm text-expense">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Voltar</Button>
          <Button type="submit" disabled={saving}>{saving ? "Salvando…" : "Confirmar"}</Button>
        </div>
      </form>
    </EntryDialogFrame>
  );
}

function Field({ name, label, ...input }: ComponentProps<typeof Input> & { name: string; label: string }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={`installment-${name}`}>{label}</Label>
      <Input id={`installment-${name}`} name={name} {...input} />
    </div>
  );
}
