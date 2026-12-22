import { readPages } from "@/lib/credit";
import { supabase } from "@/lib/supabase";
import type { EntryKind } from "@/lib/types";

export const frequencies = {
  weekly: "Semanal", fortnightly: "Quinzenal", monthly: "Mensal", bimonthly: "Bimestral",
  quarterly: "Trimestral", semiannual: "Semestral", annual: "Anual", custom: "Personalizada",
};
export const recurrenceStates = { active: "Ativa", paused: "Pausada", ended: "Encerrada" };
export const occurrenceStates = { scheduled: "Prevista", posted: "Efetivada", skipped: "Ignorada", cancelled: "Cancelada", paused: "Pausada" };

export type Series = {
  id: string;
  kind: EntryKind;
  account_id: string | null;
  destination_account_id: string | null;
  card_id: string | null;
  frequency: keyof typeof frequencies;
  repeat_every: number;
  custom_unit: string;
  start_on: string;
  end_on: string | null;
  max_occurrences: number | null;
  variable: boolean;
  state: keyof typeof recurrenceStates;
  description: string;
  amount: string;
  category_id: string | null;
  notes: string;
};

export type Occurrence = {
  id: string; rule_id: string; kind: EntryKind; position: number; due_on: string; description: string; amount: string;
  category_id: string | null; notes: string; state: keyof typeof occurrenceStates; card_id: string | null;
  invoice_id: string | null; purchase_id: string | null; transaction_id: string | null; settled_date: string | null;
  charged_on: string | null; cycle_month: string | null; invoice_due: string | null; account_id: string | null;
  destination_account_id: string | null; transfer_id: string | null;
};

export async function loadRecurrences(horizon: string) {
  const { error } = await supabase.rpc("recurring_generate", { p_horizon: horizon });
  if (error) throw error;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Recife", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  const { error: reconcileError } = await supabase.rpc("recurring_reconcile_cards", { p_through: `${part("year")}-${part("month")}-${part("day")}` });
  if (reconcileError) throw reconcileError;
  const [series, occurrences] = await Promise.all([
    readPages<Series>((from, to) => supabase.from("recurring_series").select("*").order("description").order("id").range(from,to)),
    readPages<Occurrence>((from,to) => supabase.from("recurring_occurrence_feed").select("*").order("due_on").order("id").range(from,to)),
  ]);
  return { series, occurrences };
}

export const occurrenceUrl = (id: string) => `/?aba=transactions&visao=recurring&ocorrencia=${encodeURIComponent(id)}`;

export function recurrenceError(error: { code: string; message: string }) {
  return ["22023","42501","23505"].includes(error.code) ? error.message : "Não foi possível salvar a recorrência. Confira os dados e tente novamente.";
}
