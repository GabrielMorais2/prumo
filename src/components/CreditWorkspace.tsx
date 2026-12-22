"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, CreditCard as CardIcon, Plus } from "lucide-react";
import type { CreditAction } from "@/components/CreditActionDialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FinanceSelect } from "@/components/FinanceSelect";
import { EmptyState, LoadingSkeleton, Notice, StatusBadge } from "@/components/ui/feedback";
import { cents, formatCents } from "@/lib/money";
import { currentCycle, invoiceStatus, money, nextCycle, readPages, shortDate, type CardPayment, type CardRefund, type CreditCard, type CreditPurchase, type CreditTotals, type Invoice, type InvoiceActivity } from "@/lib/credit";
import { MESES } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { planUrl, type Part } from "@/lib/installments";
import { occurrenceUrl, type Occurrence } from "@/lib/recurrences";
import type { Account, Category } from "@/lib/types";

export type CreditActionHandler = (action: CreditAction) => void;

export function cycleLabel(cycle: string) {
  const [year, month] = cycle.split("-").map(Number);
  return `${MESES[month - 1]} ${year}`;
}

function StatementSummary({ invoice, projected }: { invoice: Invoice; projected?: string }) {
  const amounts = [
    ["Compras", invoice.purchases], ["Estornos", invoice.refunds], ["Crédito aplicado", invoice.applied_credit],
    ["Pagamentos", invoice.payments], ["A pagar", invoice.remaining],
  ];
  return (
    <>
      <p className="text-sm text-muted-foreground">Fecha em {shortDate(invoice.closes_on)} · Vence em {shortDate(invoice.due_on)}</p>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <div className="rounded-lg bg-secondary/50 p-2"><dt className="text-xs text-muted-foreground">Total líquido</dt>
          <dd className="font-medium tabular-nums">{formatCents(cents(invoice.payments)+cents(invoice.remaining))}</dd></div>
        {amounts.map(([label, value]) => (
          <div key={label} className="rounded-lg bg-secondary/50 p-2">
            <dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words font-medium tabular-nums">{money(value)}</dd>
          </div>
        ))}
      </dl>
      {projected && cents(projected)>0n && <p className="mt-3 text-sm text-primary-ink">Cobranças previstas: {money(projected)} · Projeção total a pagar: {formatCents(cents(invoice.remaining)+cents(projected))}</p>}
      {cents(invoice.carry_credit) > 0n && <p className="mt-3 text-sm text-income">Crédito para próximas faturas: {money(invoice.carry_credit)}</p>}
    </>
  );
}

export function InvoiceDetails({ onDuplicate,onFavorite,invoice, accounts, categories, revision, onAction, activity, matchingIds, goalLabels }: {
  invoice: Invoice;
  accounts: Account[];
  categories: Category[];
  revision: number;
  onDuplicate?:(id:string)=>void;onFavorite?:(id:string)=>void;onAction: CreditActionHandler;
  activity?: InvoiceActivity;
  matchingIds?: ReadonlySet<string>;
  goalLabels?: ReadonlyMap<string,ReadonlySet<string>>;
}) {
  const key = `${invoice.id}:${revision}`;
  const [data, setData] = useState<{ key: string; purchases: CreditPurchase[]; payments: CardPayment[]; refunds: CardRefund[];
    installments: Pick<Part,"purchase_id" | "plan_id">[]; recurring: Occurrence[] }>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const id = invoice.id;
    let active = true;
    void Promise.all([
      readPages<CreditPurchase>((from, to) => supabase.from("credit_purchases").select("id,invoice_id,description,amount,purchased_on,category_id")
        .eq("invoice_id", id).is("voided_at", null).order("purchased_on", { ascending: false }).order("id").range(from, to)),
      readPages<CardPayment>((from, to) => supabase.from("credit_invoice_payments").select("id,account_id,amount,paid_on")
        .eq("invoice_id", id).order("paid_on", { ascending: false }).order("id").range(from, to)),
      readPages<CardRefund>((from, to) => supabase.from("credit_purchase_refunds").select("id,purchase_id,amount,credit_amount,invoice_id,credit_invoice_id,refunded_on")
        .or(`invoice_id.eq.${id},credit_invoice_id.eq.${id}`).order("refunded_on", { ascending: false }).order("id").range(from, to)),
      readPages<Pick<Part,"purchase_id" | "plan_id">>((from, to) => supabase.from("installment_schedule").select("purchase_id,plan_id")
        .eq("invoice_id", id).order("id").range(from, to)),
      readPages<Occurrence>((from,to)=>supabase.from("recurring_occurrence_feed").select("*").eq("invoice_id",id)
        .in("state",["scheduled","posted"]).order("due_on").order("id").range(from,to)),
    ]).then(([purchases, payments, refunds, installments, recurring]) => {
      if (!active) return;
      setError("");
      setData({ key, purchases, payments, refunds, installments, recurring });
    }).catch(() => { if (active) setError(key); });
    return () => { active = false; };
  }, [invoice.id, key, retry]);

  return (
    <div className="space-y-4">
      <StatementSummary invoice={invoice} projected={activity?.projected} />
      {cents(invoice.remaining) > 0n && (
        <Button onClick={() => onAction({ type: "pay", invoice })} disabled={!accounts.some((account) => !account.archived_at)}>Pagar fatura</Button>
      )}
      {error === key ? (
        <Notice tone="error">
          Não foi possível carregar a fatura.
          <Button variant="outline" size="sm" onClick={() => { setError(""); setRetry((value) => value + 1); }}>Tentar novamente</Button>
        </Notice>
      ) : data?.key !== key ? <LoadingSkeleton label="Carregando itens da fatura" /> : (
        <>
          <section>
            <h3 className="mb-2 text-sm font-semibold">Compras</h3>
            {data.purchases.length === 0 && <p className="text-sm text-muted-foreground">Sem compras nesta fatura.</p>}
            <ul>
              {data.purchases.filter((item)=>!matchingIds||matchingIds.has(item.id)).map((purchase) => {
                const refunded = data.refunds.filter((item) => item.purchase_id === purchase.id).reduce((sum, item) => sum + cents(item.amount), 0n);
                const remaining = cents(purchase.amount) - refunded;
                const category = categories.find((item) => item.id === purchase.category_id);
                const installment = data.installments.find((item) => item.purchase_id === purchase.id);
                const recurring = data.recurring.find((item)=>item.purchase_id===purchase.id);
                const goals=goalLabels?.get(`expense:${purchase.id}`);
                return (
                  <li key={purchase.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2 text-sm">
                    <div className="min-w-0">
                      <p className="break-words font-medium">{purchase.description}</p>
                      <p className="text-xs text-muted-foreground">{shortDate(purchase.purchased_on)} · {category?.name ?? "Sem categoria"}{recurring?" · Recorrente":""}{installment?" · Parcelada":""}</p>
                      {goals?.size ? <p className="text-xs text-primary-ink">Metas · {[...goals].join(", ")}</p> : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="mr-1 font-medium tabular-nums">{money(purchase.amount)}</span>{onDuplicate&&<Button variant="ghost" size="sm" onClick={()=>onDuplicate(purchase.id)}>Duplicar</Button>}{onFavorite&&<Button variant="ghost" size="sm" onClick={()=>onFavorite(purchase.id)}>Favorito</Button>}
                      {installment && <Button asChild size="sm" variant="ghost"><Link href={planUrl(installment.plan_id)}>Ver parcelamento</Link></Button>}
                      {recurring && <Button asChild size="sm" variant="ghost"><Link href={occurrenceUrl(recurring.id)}>Ver recorrência</Link></Button>}
                      {!installment && !recurring && invoice.status !== "paid" && cents(invoice.payments) === 0n && cents(invoice.refunds) === 0n && !refunded && (
                        <Button variant="ghost" size="sm" onClick={() => onAction({ type: "move", invoice, purchase })}>Alterar fatura</Button>
                      )}
                      {remaining > 0n && (
                        <Button variant="ghost" size="sm" onClick={() => onAction({
                          type: "refund", purchase, available: `${remaining / 100n}.${String(remaining % 100n).padStart(2, "0")}`,
                        })}>Estornar</Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
          {data.recurring.some((item)=>item.state==="scheduled"&&(!matchingIds||matchingIds.has(item.id)))&&<section>
            <h3 className="mb-2 text-sm font-semibold">Cobranças previstas</h3>
            <ul>{data.recurring.filter((item)=>item.state==="scheduled"&&(!matchingIds||matchingIds.has(item.id))).map((item)=><li key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2 text-sm">
              <div><p>{item.description} · {money(item.amount)}</p><p className="text-xs text-muted-foreground">{shortDate(item.due_on)} · {categories.find((category)=>category.id===item.category_id)?.name??"Sem categoria"}</p></div>
              <Button variant="ghost" size="sm" asChild><Link href={occurrenceUrl(item.id)}>Gerenciar cobrança</Link></Button>
            </li>)}</ul>
          </section>}
          {(data.payments.length > 0 || data.refunds.length > 0) && (
            <section>
              <h3 className="mb-2 text-sm font-semibold">Pagamentos e estornos</h3>
              <ul className="space-y-2 text-sm">
                {data.payments.filter((item)=>!matchingIds||matchingIds.has(item.id)).map((payment) => (
                  <li key={payment.id} className="flex flex-wrap justify-between gap-2 border-t border-border pt-2">
                    <span>Pagamento · {accounts.find((account) => account.id === payment.account_id)?.name} · {shortDate(payment.paid_on)}</span>
                    <span className="tabular-nums">{money(payment.amount)}</span>
                  </li>
                ))}
                {data.refunds.filter((item)=>!matchingIds||matchingIds.has(item.id)).map((refund) => {
                  const credit = cents(refund.credit_amount);
                  const direct = refund.invoice_id === invoice.id ? cents(refund.amount) - credit : 0n;
                  const posted = refund.credit_invoice_id === invoice.id ? credit : 0n;
                  return (
                    <li key={refund.id} className="flex flex-wrap justify-between gap-2 border-t border-border pt-2">
                      <span>{direct + posted ? "Estorno" : "Estorno creditado em outra fatura"} · {shortDate(refund.refunded_on)}</span>
                      <span className="tabular-nums text-income">{formatCents(direct + posted || cents(refund.amount))}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

export default function CreditWorkspace({ onDuplicate,onFavorite,initialCycle,cards, limits, invoices, activity, accounts, categories, today, revision, onAction, onArchive, onNewEntry, renderInstallments, initialSelected }: {
  cards: CreditCard[];
  limits: CreditTotals[];
  invoices: Invoice[];
  activity: InvoiceActivity[];
  accounts: Account[];
  categories: Category[];
  today: string;
  revision: number;
  onAction: CreditActionHandler;
  onArchive: (card: CreditCard) => void;
  onNewEntry: (card: CreditCard) => void;
  renderInstallments: (card: CreditCard) => ReactNode;
  onDuplicate?:(id:string)=>void;onFavorite?:(id:string)=>void;initialCycle?:string|null;initialSelected?: string;
}) {
  const [selected, setSelected] = useState(initialSelected??"");
  const [months, setMonths] = useState<Record<string, string>>({});
  const [detailTab,setDetailTab]=useState("invoices");
  const active = cards.find((card) => card.id === selected) ?? cards.find((card) => !card.archived_at) ?? cards[0];
  const current = active ? currentCycle(active, today, invoices) : "";
  const cycle = active ? months[active.id] ?? (active.id===initialSelected&&initialCycle||current) : "";
  const activityMap=new Map(activity.map((item)=>[item.invoice_id,item]));
  const history = invoices.filter((item) => item.card_id === active?.id && (Boolean(activityMap.get(item.id)?.item_count) || cents(item.refunds)>0n));
  const invoice = history.find((item) => item.cycle_month === cycle);
  const currentAmount = history.find((item) => item.cycle_month === current)?.remaining ?? "0";
  const future = history.filter((item) => item.cycle_month > current).reduce((sum, item) => sum + cents(item.remaining)+cents(activityMap.get(item.id)?.projected??"0"), 0n);

  function changeCycle(value: string) {
    if(active){setMonths(previous=>({...previous,[active.id]:value}));const url=new URL(location.href);url.searchParams.set("cartao",active.id);url.searchParams.set("ciclo",value);window.history.replaceState(null,"",url)}
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Meus cartões</h2>
        <Button onClick={() => onAction({ type: "card" })}><Plus /> Novo cartão</Button>
      </div>
      {cards.length === 0 && <EmptyState icon={CardIcon} title="Sem cartões" description="Cadastre um cartão para registrar compras e acompanhar faturas." />}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {cards.map((card) => {
          const totals = limits.find((item) => item.card_id === card.id);
          const total = cents(card.credit_limit);
          const used = cents(totals?.used ?? "0");
          const percent = total > 0n ? Math.min(100, Number(used * 100n / total)) : used > 0n ? 100 : 0;
          return (
            <Card key={card.id} className={`p-5 ${active?.id === card.id ? "ring-2 ring-ring" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <CardIcon className="size-6 shrink-0" style={{ color: card.color }} />
                  <h3 className="break-words font-semibold">{card.name}</h3>
                </div>
                <Button variant="ghost" size="sm" onClick={() => { setSelected(card.id);const url=new URL(location.href);url.searchParams.set("cartao",card.id);url.searchParams.delete("ciclo");window.history.replaceState(null,"",url); }}>Ver faturas</Button>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {card.last_four ? `Final ${card.last_four} · ` : ""}{card.archived_at ? "Arquivado · " : ""}Fecha dia {card.closing_day} · Vence dia {card.due_day}
              </p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary" role="meter" aria-label="Comprometimento do limite" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                <div className="h-full rounded-full" style={{ width: `${percent}%`, background: card.color }} />
              </div>
              <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
                {[["Total", money(card.credit_limit)], ["Utilizado", formatCents(used)], ["Disponível", money(totals?.available ?? "0")]].map(([label, value]) => (
                  <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words font-medium tabular-nums">{value}</dd></div>
                ))}
              </dl>
              {cents(totals?.net_credit ?? "0") > 0n && <p className="mt-2 text-xs text-income">Crédito líquido: {money(totals!.net_credit)}</p>}
              <div className="mt-3 flex flex-wrap gap-1">
                <Button variant="ghost" size="sm" onClick={() => onAction({ type: "card", card })}>Editar</Button>
                <Button variant="ghost" size="sm" onClick={() => onArchive(card)}>{card.archived_at ? "Restaurar" : "Arquivar"}</Button>
              </div>
            </Card>
          );
        })}
      </div>
      {active && (
        <Card className="space-y-4 rounded-card border-border p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="break-words text-lg font-semibold">{active.name}</h2>
            <Button disabled={Boolean(active.archived_at)} onClick={() => onNewEntry(active)}><Plus /> Nova compra</Button>
          </div>
          <nav className="flex flex-wrap gap-1" aria-label="Detalhes do cartão">
            {[["invoices","Faturas"],["installments","Parcelamentos"],["settings","Configurações"]].map(([value,label])=>
              <Button key={value} size="sm" variant={detailTab===value?"secondary":"ghost"} aria-pressed={detailTab===value} onClick={()=>setDetailTab(value)}>{label}</Button>)}
          </nav>
          {detailTab==="settings"?(
            <div className="space-y-2 text-sm">
              <p>Instituição: {active.institution??"Não informada"}</p>
              <p>Limite: {money(active.credit_limit)} · Fechamento: dia {active.closing_day} · Vencimento: dia {active.due_day}</p>
              <p>Conta para pagamento: {accounts.find((item)=>item.id===active.payment_account_id)?.name??"Não informada"}</p>
              <Button variant="outline" onClick={()=>onAction({type:"card",card:active})}>Editar configurações</Button>
            </div>
          ):detailTab==="installments"?renderInstallments(active):<>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div><dt className="text-sm text-muted-foreground">Fatura atual · {cycleLabel(current)}</dt><dd className="font-semibold">{money(currentAmount)}</dd></div>
            <div><dt className="text-sm text-muted-foreground">Compromissos futuros</dt><dd className="font-semibold">{formatCents(future)}</dd></div>
          </dl>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex items-center gap-2 rounded-lg border border-border px-1">
              <Button variant="ghost" size="icon" aria-label="Fatura anterior" onClick={() => changeCycle(nextCycle(cycle, -1))}><ChevronLeft /></Button>
              <span className="min-w-28 text-center text-sm" aria-live="polite">{cycleLabel(cycle)}</span>
              <Button variant="ghost" size="icon" aria-label="Próxima fatura" onClick={() => changeCycle(nextCycle(cycle, 1))}><ChevronRight /></Button>
            </div>
            <FinanceSelect id="credit-history" label="Histórico de faturas" value={invoice ? cycle : "none"} onChange={(value) => { if (value !== "none") changeCycle(value); }}
              options={[{ value: "none", label: "Selecione um mês" }, ...history.map((item) => ({
                value: item.cycle_month, label: `${cycleLabel(item.cycle_month)} · ${invoiceStatus[item.status]}`,
              }))]} />
          </div>
          {invoice ? (
            <div className="space-y-3">
              <StatusBadge status={invoice.status} label={invoiceStatus[invoice.status]} />
              <InvoiceDetails onDuplicate={onDuplicate} onFavorite={onFavorite} invoice={invoice} accounts={accounts} categories={categories} revision={revision} onAction={onAction} activity={activityMap.get(invoice.id)} />
            </div>
          ) : <EmptyState title="Sem movimentações neste ciclo" description="Escolha outro mês para consultar o histórico." />}
          </>}
        </Card>
      )}
    </section>
  );
}
