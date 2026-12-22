"use client";

import { useEffect, useState } from "react";
import { ChartNoAxesCombined, ChartPie, Home, List, MoreHorizontal, Plus, Tag, Target, Wallet, LineChart } from "lucide-react";
import { cn } from "@/lib/utils";

type Page = "overview" | "transactions" | "accounts" | "cards" | "investments" | "goals" | "budgets" | "reports" | "categories";
const main: { id: Page | "new" | "more"; label: string; Icon: typeof Home }[] = [
  { id: "overview", label: "Início", Icon: Home }, { id: "transactions", label: "Transações", Icon: List },
  { id: "new", label: "Novo", Icon: Plus }, { id: "cards", label: "Cartões", Icon: Wallet }, { id: "more", label: "Mais", Icon: MoreHorizontal },
];
const extra: { id: Page; label: string; Icon: typeof Home }[] = [
  { id: "accounts", label: "Contas financeiras", Icon: Wallet }, { id: "investments", label: "Investimentos", Icon: ChartNoAxesCombined },
  { id: "goals", label: "Metas financeiras", Icon: Target }, { id: "budgets", label: "Orçamentos", Icon: ChartPie },
  { id: "reports", label: "Relatórios", Icon: LineChart }, { id: "categories", label: "Categorias", Icon: Tag },
];

export default function MobileNavigation({ current, onNavigate, onNew }: { current: Page; onNavigate: (page: Page) => void; onNew: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { const close = () => setOpen(false); window.addEventListener("popstate", close); return () => window.removeEventListener("popstate", close); }, []);
  return <>
    {open && <><button aria-label="Fechar menu" className="fixed inset-0 z-overlay bg-black/40 lg:hidden" onClick={() => setOpen(false)} />
      <section aria-label="Mais seções" className="fixed inset-x-3 max-h-[70dvh] overflow-y-auto bottom-[calc(5.3rem+env(safe-area-inset-bottom))] z-dialog rounded-card border border-border bg-surface p-2 shadow-dialog lg:hidden">
        {extra.map(({ id, label, Icon }) => <button key={id} onClick={() => { onNavigate(id); setOpen(false); }} className={cn("flex min-h-12 w-full items-center gap-3 rounded-control px-3 text-left text-body", current === id ? "bg-primary-subtle text-primary-ink" : "text-foreground hover:bg-surface-hover")}><Icon className="size-5" aria-hidden />{label}</button>)}
      </section></>}
    <nav aria-label="Navegação principal" className="fixed inset-x-0 bottom-0 z-sticky grid grid-cols-5 border-t border-border bg-surface/95 px-1 pt-1 backdrop-blur lg:hidden" style={{ paddingBottom: "max(.25rem, env(safe-area-inset-bottom))" }}>
      {main.map(({ id, label, Icon }) => <button key={id} onClick={() => id === "new" ? onNew() : id === "more" ? setOpen((value) => !value) : onNavigate(id)} aria-current={id === current||id==="more"&&extra.some(e=>e.id===current) ? "page" : undefined} aria-expanded={id === "more" ? open : undefined}
        className={cn("flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-control text-[10px]", id === current||id==="more"&&extra.some(e=>e.id===current) ? "text-primary-ink" : "text-muted-foreground", id === "new" && "-mt-4 mx-auto size-12 min-h-12 rounded-full bg-action text-white shadow-card")}>
        <Icon className="size-5" aria-hidden strokeWidth={1.8} /><span>{label}</span>
      </button>)}
    </nav>
  </>;
}
