"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, Wallet, CreditCard, ArrowLeftRight, Target, Repeat2, ReceiptText, Tag } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/lib/supabase";

type Result = {
  id: string;
  name: string;
  detail: string;
  date?: string;
  card?: string;
  kind: "investment" | "transaction" | "account" | "card" | "category" | "goal" | "recurrence" | "installment";
};
const icons = {
  investment: Wallet,
  transaction: ArrowLeftRight,
  account: Wallet,
  card: CreditCard,
  category: Tag,
  goal: Target,
  recurrence: Repeat2,
  installment: ReceiptText,
};
export default function GlobalSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [failed, fail] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    const text = query.trim();
    if (!open || text.length < 2) {
      setBusy(false);
      setResults([]);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      setBusy(true);
      const term = `%${text.replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
      const [entries, accounts, cards, categories, goals, series, plans, positions] = await Promise.all([
        supabase
          .from("financial_entries")
          .select("id,description,date,kind,card_id")
          .ilike("description", term)
          .order("date", { ascending: false })
          .limit(5),
        supabase.from("accounts").select("id,name,type").ilike("name", term).is("archived_at", null).limit(4),
        supabase.from("credit_cards").select("id,name").ilike("name", term).is("archived_at", null).limit(4),
        supabase.from("categories").select("id,name,kind").ilike("name", term).is("archived_at", null).limit(4),
        supabase.from("financial_goals").select("id,name,status").ilike("name", term).limit(4),
        supabase.from("recurring_series").select("id,description,state").ilike("description", term).limit(4),
        supabase.from("installment_plans").select("id,description,cancelled_at").ilike("description", term).limit(4),
        supabase.from("investment_positions").select("id,name").ilike("name", term).limit(4),
      ]);
      if (active) {
        fail([entries, accounts, cards, categories, goals, series, plans, positions].some((r) => r.error));
        const next: Result[] = [
          ...(positions.data ?? []).map((row) => ({
            id: row.id,
            name: row.name,
            detail: "Investimento",
            kind: "investment" as const,
          })),
          ...(entries.data ?? []).map((row) => ({
            id: row.id,
            date: row.date,
            card: row.card_id,
            name: row.description,
            detail: `Transação · ${row.date}`,
            kind: "transaction" as const,
          })),
          ...(accounts.data ?? []).map((row) => ({
            id: row.id,
            name: row.name,
            detail: "Conta financeira",
            kind: "account" as const,
          })),
          ...(cards.data ?? []).map((row) => ({ id: row.id, name: row.name, detail: "Cartão", kind: "card" as const })),
          ...(categories.data ?? []).map((row) => ({
            id: row.id,
            name: row.name,
            detail: row.kind === "income" ? "Categoria de receita" : "Categoria de despesa",
            kind: "category" as const,
          })),
          ...(goals.data ?? []).map((row) => ({
            id: row.id,
            name: row.name,
            detail: "Meta financeira",
            kind: "goal" as const,
          })),
          ...(series.data ?? []).map((row) => ({
            id: row.id,
            name: row.description,
            detail: "Recorrência",
            kind: "recurrence" as const,
          })),
          ...(plans.data ?? []).map((row) => ({
            id: row.id,
            name: row.description,
            detail: "Parcelamento",
            kind: "installment" as const,
          })),
        ];
        setResults(next);
        setBusy(false);
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, open]);
  function go(item: Result) {
    setOpen(false);
    setQuery("");
    const url =
      item.kind === "investment"
        ? "/?aba=investments&posicao=" + item.id
        : item.kind === "card"
          ? `/?aba=cards&cartao=${item.id}`
          : item.kind === "account"
            ? `/?aba=accounts&conta=${item.id}`
            : item.kind === "category"
              ? "/?aba=categories&categoria=" + item.id
              : item.kind === "goal"
                ? `/?aba=goals&meta=${item.id}`
                : item.kind === "recurrence"
                  ? `/?aba=transactions&visao=recurring&serie=${item.id}`
                  : item.kind === "installment"
                    ? `/?aba=transactions&visao=installments&compra=${item.id}`
                    : item.card
                      ? "/?aba=cards&cartao=" + item.card
                      : "/?aba=transactions&mes=" + item.date?.slice(0, 7) + "&registro=" + item.id;
    if (item.kind === "transaction") location.assign(url);
    else router.push(url);
  }
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label="Buscar (Ctrl+K ou Command+K)"
        onClick={() => setOpen(true)}
      >
        <Search aria-hidden />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="top-[12vh] max-h-[75dvh] -translate-y-0 p-3 sm:max-w-xl">
          <DialogTitle className="sr-only">Buscar no Prumo</DialogTitle>
          <div className="flex items-center gap-2 border-b border-divider px-2 pb-3">
            <Search className="size-5 text-muted-foreground" />
            <Input
              autoFocus
              aria-label="Buscar transações, contas e mais"
              placeholder="Buscar em todo o Prumo…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="border-0 shadow-none focus-visible:ring-0"
            />
            <kbd className="hidden rounded border border-border px-1.5 text-xs text-muted-foreground sm:inline">
              ESC
            </kbd>
          </div>
          <div className="max-h-[55dvh] overflow-y-auto pt-2">
            {failed && !busy && query.trim().length >= 2 && (
              <p role="alert">Algumas fontes não responderam. Tente novamente.</p>
            )}
            {busy && <p className="p-4 text-sm text-muted-foreground">Buscando…</p>}
            {!busy && query.trim().length >= 2 && results.length === 0 && (
              <p className="p-4 text-sm text-muted-foreground">Nenhum resultado.</p>
            )}
            <ul>
              {results.map((item) => {
                const Icon = icons[item.kind];
                return (
                  <li key={`${item.kind}:${item.id}`}>
                    <button
                      className="flex min-h-12 w-full items-center gap-3 rounded-control px-3 text-left hover:bg-surface-hover"
                      onClick={() => go(item)}
                    >
                      <Icon className="size-4 shrink-0 text-primary-ink" aria-hidden />
                      <span className="min-w-0 flex-1 truncate text-sm">{item.name}</span>
                      <span className="text-xs text-muted-foreground">{item.detail}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
