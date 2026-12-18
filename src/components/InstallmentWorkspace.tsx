"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FinanceSelect } from "@/components/FinanceSelect";
import { EmptyState, Notice, StatusBadge } from "@/components/ui/feedback";
import { cycleLabel } from "@/components/CreditWorkspace";
import type { CreditAction } from "@/components/CreditActionDialog";
import type { InstallmentAction } from "@/components/InstallmentDialog";
import { money, readPages, shortDate, type CreditCard } from "@/lib/credit";
import { asDecimal, eventLabels, methods, monthlyCommitments, partStatuses, planUrl, summarize, type Part, type Plan, type PlanEvent } from "@/lib/installments";
import { cents, formatCents } from "@/lib/money";
import { supabase } from "@/lib/supabase";
import type { Account, Category } from "@/lib/types";

const statuses = { active: "Ativos", completed: "Concluídos", cancelled: "Cancelados" };

export default function InstallmentWorkspace({ plans, parts, cards, accounts, categories, today, revision, selectedId, onAction, onCreditAction, embedded }: {
  plans: Plan[];
  parts: Part[];
  cards: CreditCard[];
  accounts: Account[];
  categories: Category[];
  today: string;
  revision: number;
  selectedId: string | null;
  onAction: (action: InstallmentAction) => void;
  onCreditAction: (action: CreditAction) => void;
  embedded?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [card, setCard] = useState("all");
  const [account, setAccount] = useState("all");
  const [category, setCategory] = useState("all");
  const [chartMonth, setChartMonth] = useState("");
  const [embeddedId,setEmbeddedId]=useState("");
  const accountNames = new Map(accounts.map((item) => [item.id, item.name]));
  const cardNames = new Map(cards.map((item) => [item.id, item.name]));
  const categoryNames = new Map(categories.map((item) => [item.id, item]));
  const grouping = new Map<string, Part[]>();
  for (const part of parts) {
    const group = grouping.get(part.plan_id);
    if (group) group.push(part);
    else grouping.set(part.plan_id, [part]);
  }
  const data = plans.map((plan) => {
    const schedule = grouping.get(plan.id) ?? [];
    return { plan, schedule, ...summarize(plan, schedule) };
  });
  const active = data.filter((item) => item.status === "active");
  const open = parts.filter((part) => cents(part.remaining) > 0n);
  const month = today.slice(0, 7);
  const nextMonths = monthlyCommitments(open, today);
  const displayedMonth = nextMonths.find((row) => row.cycle === chartMonth) ?? nextMonths[0];
  const maximum = nextMonths.reduce((max, row) => row.value > max ? row.value : max, 1n);
  const visible = data.filter((item) =>
    (status === "all" || status === item.status)
    && (card === "all" || card === item.plan.card_id)
    && (account === "all" || account === item.plan.account_id)
    && (category === "all" || category === item.plan.category_id || category === categoryNames.get(item.plan.category_id ?? "")?.parent_id)
    && item.plan.description.toLocaleLowerCase("pt-BR").includes(search.trim().toLocaleLowerCase("pt-BR")));
  const selected = data.find((item) => item.plan.id === (embedded?embeddedId:selectedId));
  const planLink=(plan:Plan)=>embedded
    ? <button type="button" className="break-words text-left font-semibold text-primary-ink hover:underline" onClick={()=>setEmbeddedId(plan.id)}>{plan.description}</button>
    : <Link href={planUrl(plan.id)} className="break-words font-semibold text-primary-ink hover:underline">{plan.description}</Link>;
  const endingSoon = [...active].filter((item) => item.last)
    .sort((a, b) => (a.last?.due_on ?? "").localeCompare(b.last?.due_on ?? "")).slice(0, 3);
  const metrics = [
    ["Parcelamentos ativos", String(active.length)],
    ["Saldo devedor", formatCents(open.reduce((sum, part) => sum + cents(part.remaining), 0n))],
    ["Parcelas restantes", String(open.length)],
    ["Comprometido neste mês", formatCents(nextMonths[0].value)],
    ["Comprometido nos próximos meses", formatCents(open.filter((part) => part.due_on.slice(0, 7) > month).reduce((sum, part) => sum + cents(part.remaining), 0n))],
  ];

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Compromissos parcelados</h2>
        <Button onClick={() => onAction({ type: "create" })}><Plus /> Nova compra parcelada</Button>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
        {metrics.map(([label, value]) => (
          <Card key={label} className="rounded-card border-border p-4">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-2 break-words text-value font-semibold tabular-nums">{value}</p>
          </Card>
        ))}
      </div>

      {selected && (
        <PlanDetails key={selected.plan.id} plan={selected.plan} schedule={selected.schedule} today={today}
          revision={revision} onAction={onAction} onCreditAction={onCreditAction} onClose={embedded?()=>setEmbeddedId(""):undefined} />
      )}

      <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
        <Card className="rounded-card border-border p-5">
          <h2 className="font-semibold">Comprometimento nos próximos 12 meses</h2>
          <div className="mt-4 grid grid-cols-6 gap-x-2 gap-y-5 sm:grid-cols-12" role="list" aria-label="Parcelas em aberto por mês de vencimento">
            {nextMonths.map(({ cycle, value }) => (
              <div key={cycle} role="listitem" className="min-w-0">
                <button type="button" className="w-full rounded text-center" aria-label={`${cycleLabel(cycle)}: ${formatCents(value)}`}
                  aria-pressed={cycle === displayedMonth.cycle} onClick={() => setChartMonth(cycle)}>
                  <span className={`chart-track flex h-24 items-end justify-center rounded-control ${cycle === displayedMonth.cycle ? "ring-2 ring-ring" : ""}`} aria-hidden>
                    <span className="chart-bar w-3/4" style={{ height: `${value > 0n ? Math.max(3, Number(value * 100n / maximum)) : 0}%` }} />
                  </span>
                  <span className="mt-1 block text-small text-muted-foreground">{cycle.slice(5, 7)}/{cycle.slice(2, 4)}</span>
                </button>
              </div>
            ))}
          </div>
          <p className="chart-readout mt-3" aria-live="polite">{cycleLabel(displayedMonth.cycle)} · <strong className="text-foreground tabular-nums">{formatCents(displayedMonth.value)}</strong></p>
        </Card>
        <Card className="rounded-card border-border p-5">
          <h2 className="font-semibold">Próximos a concluir</h2>
          {endingSoon.length ? (
            <ul className="mt-3 space-y-2">
              {endingSoon.map(({ plan, last, outstanding }) => (
                <li key={plan.id}>
                  {planLink(plan)}
                  <p className="text-xs text-muted-foreground">{last && shortDate(last.due_on)} · {formatCents(outstanding)} em aberto</p>
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-muted-foreground">Sem parcelamentos ativos.</p>}
        </Card>
      </div>

      <Card className="space-y-4 rounded-card border-border p-5">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <FinanceSelect id="plan-filter-status" label="Status" value={status} onChange={setStatus}
            options={[{ value: "all", label: "Todos" }, ...Object.entries(statuses).map(([value, label]) => ({ value, label }))]} />
          {!embedded && <FinanceSelect id="plan-filter-card" label="Cartão" value={card} onChange={setCard}
            options={[{ value: "all", label: "Todos" }, ...cards.map((item) => ({ value: item.id, label: item.name }))]} />}
          {!embedded && <FinanceSelect id="plan-filter-account" label="Conta" value={account} onChange={setAccount}
            options={[{ value: "all", label: "Todas" }, ...accounts.map((item) => ({ value: item.id, label: item.name }))]} />}
          <FinanceSelect id="plan-filter-category" label="Categoria" value={category} onChange={setCategory}
            options={[{ value: "all", label: "Todas" }, ...categories.filter((item) => item.kind === "expense").map((item) => ({
              value: item.id, label: item.parent_id ? `${categoryNames.get(item.parent_id)?.name} / ${item.name}` : item.name,
            }))]} />
        </div>
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-icon" aria-hidden />
          <Input className="pl-9" aria-label="Buscar parcelamentos" placeholder="Buscar por descrição"
            value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <ul className="divide-y divide-border">
          {visible.map(({ plan, paid, remaining, outstanding, status, next }) => {
            const progress = Math.round(100 * paid / plan.installment_count);
            return (
              <li key={plan.id} className="grid gap-3 py-4 sm:grid-cols-[2fr_1fr_1fr]">
                <div>
                  {planLink(plan)}
                  <p className="mb-1 text-caption text-muted-foreground">{methods[plan.method]} · {cardNames.get(plan.card_id ?? "") ?? accountNames.get(plan.account_id ?? "")}</p>
                  <StatusBadge status={status} label={{ active: "Ativo", completed: "Concluído", cancelled: "Cancelado" }[status]} />
                  <div className="mt-2 h-1.5 max-w-60 overflow-hidden rounded-full bg-secondary" role="progressbar"
                    aria-label="Parcelas pagas" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full bg-primary" style={{ width: `${progress}%` }} />
                  </div>
                </div>
                <div className="text-body tabular-nums"><p>Original {money(plan.original_total)}</p><p className="text-muted-foreground">{paid}/{plan.installment_count} pagas · {remaining.length} restantes</p></div>
                <div className="text-body tabular-nums"><p className="font-semibold">{formatCents(outstanding)} em aberto</p><p className="text-muted-foreground">{next ? `Próx. ${shortDate(next.due_on)}` : "Sem vencimentos em aberto"}</p></div>
              </li>
            );
          })}
        </ul>
        {!visible.length && <EmptyState title={plans.length ? "Sem resultados" : "Sem parcelamentos"} description={plans.length ? "Altere os filtros para ver outras compras." : "Cadastre uma compra parcelada para acompanhar os vencimentos."} />}
      </Card>
    </section>
  );
}

function PlanDetails({ plan, schedule, today, revision, onAction, onCreditAction, onClose }: {
  plan: Plan; schedule: Part[]; today: string; revision: number;
  onAction: (action: InstallmentAction) => void; onCreditAction: (action: CreditAction) => void;
  onClose?:()=>void;
}) {
  const [checked, setChecked] = useState<string[]>([]);
  const [timeline, setTimeline] = useState<{ revision: number; events: PlanEvent[] | null }>();
  const { remaining, outstanding } = summarize(plan, schedule);
  const selected = remaining.filter((part) => checked.includes(part.id));

  useEffect(() => {
    let active = true;
    void readPages<PlanEvent>((from, to) => supabase.from("installment_events").select("id,action,effective_on,details")
      .eq("plan_id", plan.id).order("created_at", { ascending: false }).order("id").range(from, to))
      .then((events) => { if (active) setTimeline({ revision, events }); })
      .catch(() => { if (active) setTimeline({ revision, events: null }); });
    return () => { active = false; };
  }, [plan.id, revision]);

  return (
    <Card className="space-y-4 rounded-card border-border p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="break-words text-lg font-semibold">{plan.description}</h2>
          <p className="text-sm text-muted-foreground">Compra em {shortDate(plan.purchased_on)} · {money(plan.original_total)} original · {formatCents(outstanding)} em aberto</p>
          {plan.first_remaining > 1 && <p className="text-sm text-muted-foreground">Liquidado antes do registro: {money(plan.historical_paid)}</p>}
          {plan.notes && <p className="mt-2 whitespace-pre-wrap break-words text-sm">{plan.notes}</p>}
        </div>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="outline" onClick={() => onAction({ type: "update", plan })}>Editar compra</Button>
          {remaining.length > 0 && <Button size="sm" variant="outline" onClick={() => onAction({ type: "cancel_plan", plan, parts: [] })}>Cancelar parcelamento</Button>}
          {onClose?<Button size="sm" variant="ghost" onClick={onClose}>Fechar detalhes</Button>:
            <Button size="sm" variant="ghost" asChild><Link href="/?aba=transactions&visao=installments">Fechar detalhes</Link></Button>}
        </div>
      </div>
      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">{selected.length} selecionada(s)</span>
          <Button size="sm" onClick={() => onAction({ type: "advance", plan, parts: selected })}>Antecipar selecionadas</Button>
          <Button size="sm" variant="outline" onClick={() => onAction({ type: "cancel", plan, parts: selected })}>Cancelar selecionadas</Button>
        </div>
      )}
      <ul className="divide-y divide-border">
        {schedule.map((part) => {
          const open = cents(part.remaining) > 0n;
          const editable = open && part.due_on >= today && cents(part.paid_amount) === 0n && cents(part.refunded_amount) === 0n;
          const refundable = cents(part.amount) - cents(part.refunded_amount);
          return (
            <li key={part.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <div className="flex items-start gap-2">
                {open && <input type="checkbox" className="mt-1" aria-label={`Selecionar parcela ${part.number}`} checked={checked.includes(part.id)}
                  onChange={(event) => setChecked((previous) => event.target.checked ? [...previous, part.id] : previous.filter((id) => id !== part.id))} />}
                <div>
                  <div className="flex flex-wrap items-center gap-2"><p className="font-medium tabular-nums">{part.number}/{plan.installment_count} · {money(part.amount)}</p>
                    <StatusBadge status={part.status} label={partStatuses[part.status]} /></div>
                  <p className="text-xs text-muted-foreground">{part.historical ? "Histórico informado" : `Vence em ${shortDate(part.due_on)}`}
                    {part.paid_on && ` · Pago em ${shortDate(part.paid_on)}`}
                    {part.amount !== part.original_amount && ` · Original ${money(part.original_amount)}`}
                    {cents(part.refunded_amount) > 0n && ` · Estorno ${money(part.refunded_amount)}`}
                    {open && ` · Restam ${money(part.remaining)}`}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {editable && <Button size="sm" variant="ghost" onClick={() => onAction({ type: "edit", plan, parts: [part] })}>Editar parcela</Button>}
                {open && part.transaction_id && <Button size="sm" variant="ghost" onClick={() => onAction({ type: "pay", plan, parts: [part] })}>Pagar</Button>}
                {open && <Button size="sm" variant="ghost" onClick={() => onAction({ type: "cancel", plan, parts: [part] })}>Cancelar</Button>}
                {part.purchase_id && part.invoice_id && refundable > 0n && (part.status !== "cancelled" || cents(part.paid_amount) > 0n) && (
                  <Button size="sm" variant="ghost" onClick={() => onCreditAction({ type: "refund", available: asDecimal(refundable), purchase: {
                    id: part.purchase_id!, invoice_id: part.invoice_id!, amount: part.amount, description: plan.description,
                    purchased_on: plan.purchased_on, category_id: plan.category_id,
                  } })}>Estornar</Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <section className="border-t border-border pt-4">
        <h3 className="text-sm font-semibold">Histórico de alterações</h3>
        {timeline?.revision !== revision ? <p className="text-sm text-muted-foreground">Carregando histórico…</p>
          : !timeline.events ? <Notice tone="error">Não foi possível carregar o histórico.</Notice>
          : timeline.events.length ? (
            <ul className="mt-2 space-y-2 text-sm">
              {timeline.events.map((item) => (
                <li key={item.id}>{shortDate(item.effective_on)} · {eventLabels[item.action]}
                  {item.details.parts?.length ? ` · ${item.details.parts.length} parcela(s)` : ""}
                  {item.details.request?.discount ? ` · Desconto de ${money(item.details.request.discount)}` : ""}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Nenhuma alteração registrada.</p>}
      </section>
    </Card>
  );
}
