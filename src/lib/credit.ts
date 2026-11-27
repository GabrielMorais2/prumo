import { cents, formatCents } from "@/lib/money";
import { iso } from "@/lib/format";
import { supabase } from "@/lib/supabase";

export type CreditCard = {
  id: string;
  name: string;
  last_four: string | null;
  color: string;
  credit_limit: number | string;
  closing_day: number;
  due_day: number;
  archived_at: string | null;
  institution: string | null;
  payment_account_id: string | null;
};

export type CreditTotals = { card_id: string; used: string; available: string; net_credit: string };
export type Invoice = {
  id: string;
  card_id: string;
  cycle_month: string;
  closes_on: string;
  due_on: string;
  purchases: string;
  refunds: string;
  payments: string;
  applied_credit: string;
  remaining: string;
  carry_credit: string;
  status: keyof typeof invoiceStatus;
};

export type InvoiceActivity = { invoice_id: string; item_count: number; projected: string };

export type CreditPurchase = {
  id: string;
  invoice_id: string;
  description: string;
  amount: number | string;
  purchased_on: string;
  category_id: string | null;
};

export type CardPayment = { id: string; account_id: string; amount: number | string; paid_on: string };
export type CardRefund = {
  id: string;
  amount: number | string;
  refunded_on: string;
  credit_amount: number | string;
  invoice_id: string;
  credit_invoice_id: string | null;
  purchase_id: string;
};

export const invoiceStatus = { open: "Aberta", closed: "Fechada", partial: "Parcialmente paga", paid: "Paga", overdue: "Atrasada" };

export const money = (amount: number | string) => formatCents(cents(amount));
export const shortDate = (date: string) => date.split("-").reverse().join("/");

export function nextCycle(cycle: string, offset: number) {
  const [year, month] = cycle.split("-").map(Number);
  const date = new Date(year, month - 1 + offset, 1);
  return iso(date.getFullYear(), date.getMonth());
}

export function currentCycle(card: CreditCard, today: string, invoices: Invoice[]) {
  const month = today.slice(0, 7) + "-01";
  const stored = invoices.find((invoice) => invoice.card_id === card.id && invoice.cycle_month === month);
  const [year, number] = month.split("-").map(Number);
  const close = stored?.closes_on ?? iso(year, number - 1, Math.min(card.closing_day, new Date(year, number, 0).getDate()));
  return today > close ? nextCycle(month, 1) : month;
}

export async function readPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const results: T[] = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await page(offset, offset + size - 1);
    if (error || !data) throw error ?? new Error("Dados indisponíveis.");
    results.push(...data);
    if (data.length < size) return results;
  }
}

export async function loadCreditData() {
  const [cards, limits, invoices, activity] = await Promise.all([
    readPages<CreditCard>((from, to) => supabase.from("credit_cards").select("id,name,last_four,color,credit_limit,closing_day,due_day,archived_at,institution,payment_account_id").order("name").order("id").range(from, to)),
    readPages<CreditTotals>((from, to) => supabase.from("credit_card_totals").select("card_id,used,available,net_credit").order("card_id").range(from, to)),
    readPages<Invoice>((from, to) => supabase.from("credit_invoice_statements").select("id,card_id,cycle_month,closes_on,due_on,purchases,refunds,payments,applied_credit,remaining,carry_credit,status")
      .order("cycle_month", { ascending: false }).order("id").range(from, to)),
    readPages<InvoiceActivity>((from, to) => supabase.from("credit_invoice_activity").select("invoice_id,item_count,projected").order("invoice_id").range(from, to)),
  ]);
  return { cards, limits, invoices, activity };
}
