import { supabase } from "@/lib/supabase";
export const sections = {
  accounts: "Contas",
  cards: "Cartões",
  budget: "Orçamentos",
  goals: "Metas",
  investment: "Investimentos",
  due: "Compromissos",
  recent: "Transações recentes",
  charts: "Gráficos",
};
export const groups = {
  expense: "Despesas",
  income: "Receitas",
  card: "Cartões",
  budget: "Orçamentos",
  goal: "Metas e investimentos",
};
export const zones = ["America/Recife", "America/Sao_Paulo", "America/Manaus", "America/Rio_Branco", "America/Noronha"];
export type Preferences = {
  expense: string | null;
  income: string | null;
  card: string | null;
  method: string | null;
  zone: string;
  hidden: string[];
  muted: string[];
  days: number;
  privacy: boolean;
  avatar: string | null;
};
export const defaults: Preferences = {
  expense: null,
  income: null,
  card: null,
  method: null,
  zone: zones[0],
  hidden: [],
  muted: [],
  days: 3,
  privacy: false,
  avatar: null,
};
export type Template = {
  id: string;
  name: string;
  description: string;
  kind: "expense" | "income";
  amount: string | null;
  account_id: string | null;
  category_id: string | null;
  card_id: string | null;
  method: string | null;
  rank: number;
  icon: string | null;
  color: string | null;
};
export type Rule = {
  id: string;
  keyword: string;
  category_id: string;
  exact: boolean;
  priority: number;
  active: boolean;
};
export async function personal(includeRules = true) {
  const [prefs, templates, rules] = await Promise.all([
    supabase.from("prumo_preferences").select("*").maybeSingle(),
    supabase
      .from("prumo_templates")
      .select("id,name,description,kind,amount::text,account_id,category_id,card_id,method,rank,icon,color")
      .order("rank")
      .order("id"),
    includeRules
      ? supabase.from("prumo_rules").select("*").order("priority", { ascending: false })
      : { data: [], error: null },
  ]);
  if (prefs.error || templates.error || rules.error) throw Error("Preferências indisponíveis.");
  const row = prefs.data;
  const preferences: Preferences = {
    ...defaults,
    ...row,
    hidden: Array.isArray(row?.hidden) ? row.hidden : [],
    muted: Array.isArray(row?.muted) ? row.muted : [],
    zone: zones.includes(row?.zone) ? row.zone : defaults.zone,
    days: Number.isInteger(row?.days) ? row.days : defaults.days,
  };
  document.documentElement.classList.toggle("privacy-mode", preferences.privacy);
  return { preferences, templates: templates.data as Template[], rules: rules.data as Rule[] };
}
export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
}
export function toggle(list: string[], key: string) {
  return list.includes(key) ? list.filter((item) => item !== key) : [...list, key];
}
