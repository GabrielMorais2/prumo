import { readPages, nextCycle } from "@/lib/credit";
import { cents } from "@/lib/money";
import { supabase } from "@/lib/supabase";

export const methods = {
  card: "Cartão de crédito", boleto: "Boleto", pix: "Pix", cash: "Dinheiro", debit: "Débito em conta", carne: "Carnê", other: "Outro",
};

export const partStatuses = {
  pending: "Pendente", overdue: "Atrasada", partial: "Parcialmente paga", paid: "Paga",
  cancelled: "Cancelada", refunded: "Estornada", historical: "Liquidada anteriormente",
};

export const eventLabels = {
  update: "Dados editados", edit: "Parcela editada", cancel: "Parcela cancelada",
  cancel_plan: "Parcelamento cancelado", advance: "Antecipação", pay: "Pagamento",
};
export const planUrl = (id: string) => `/?aba=transactions&visao=installments&compra=${encodeURIComponent(id)}`;

export type Plan = {
  id: string;
  description: string;
  original_total: string | number;
  installment_count: number;
  purchased_on: string;
  first_remaining: number;
  historical_paid: string | number;
  method: keyof typeof methods;
  card_id: string | null;
  account_id: string | null;
  category_id: string | null;
  notes: string;
  cancelled_at: string | null;
};

export type Part = {
  id: string;
  plan_id: string;
  number: number;
  original_amount: string;
  original_due: string;
  historical: boolean;
  purchase_id: string | null;
  transaction_id: string | null;
  card_id: string | null;
  invoice_id: string | null;
  amount: string;
  due_on: string;
  competence: string;
  paid_on: string | null;
  status: keyof typeof partStatuses;
  remaining: string;
  paid_amount: string;
  refunded_amount: string;
};

export type PlanEvent = {
  id: string;
  action: keyof typeof eventLabels;
  effective_on: string;
  details: { request?: { discount?: number }; parts?: unknown[] };
};

export function summarize(plan: Plan, parts: Part[]) {
  const remaining = parts.filter((part) => cents(part.remaining) > 0n).sort((a, b) => a.due_on.localeCompare(b.due_on) || a.number - b.number);
  const paid = parts.filter((part) => part.status === "paid" || part.historical).length;
  const outstanding = remaining.reduce((sum, part) => sum + cents(part.remaining), 0n);
  const status: "cancelled" | "active" | "completed" = plan.cancelled_at ? "cancelled" : remaining.length ? "active" : "completed";
  return { remaining, paid, outstanding, status, next: remaining[0], last: remaining.at(-1) };
}

export function monthlyCommitments(parts: Part[], today: string) {
  const month = today.slice(0, 7) + "-01";
  const totals = new Map<string, bigint>();
  for (const part of parts) {
    const key = part.due_on.slice(0, 7) + "-01";
    totals.set(key, (totals.get(key) ?? 0n) + cents(part.remaining));
  }
  return Array.from({ length: 12 }, (_, index) => {
    const cycle = nextCycle(month, index);
    return { cycle, value: totals.get(cycle) ?? 0n };
  });
}

export function asDecimal(value: bigint) {
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}

export async function loadInstallments() {
  const [plans, parts] = await Promise.all([
    readPages<Plan>((from, to) => supabase.from("installment_plans")
      .select("id,description,original_total,installment_count,purchased_on,first_remaining,historical_paid,method,card_id,account_id,category_id,notes,cancelled_at")
      .order("created_at", { ascending: false }).order("id").range(from, to)),
    readPages<Part>((from, to) => supabase.from("installment_schedule")
      .select("id,plan_id,number,original_amount,original_due,historical,purchase_id,transaction_id,card_id,invoice_id,amount,due_on,competence,paid_on,status,remaining,paid_amount,refunded_amount")
      .order("plan_id").order("number").range(from, to)),
  ]);
  return { plans, parts };
}
