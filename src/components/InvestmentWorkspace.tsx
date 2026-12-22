"use client";

import { useRef, useState, type FormEvent } from "react";
import { ChartNoAxesCombined, Landmark, LockKeyhole, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/feedback";
import { EntryActions,EntryAmount,EntryForm,EntryNotes,EntryOptions,FinancialEntryFrame } from "@/components/FinancialEntryForm";
import { FinancialValue } from "@/components/FinancialPresentation";
import type { GoalAvailability } from "@/lib/financial-goals";
import type { EntryPreset } from "@/components/GlobalEntryDialog";
import { investmentLabels, investmentMetrics, percentage, positionKinds, type InvestmentHistory, type InvestmentMonth, type Position, type ScopeBalance, type Valuation } from "@/lib/investments";
import { cents, decimalInput, formatCents } from "@/lib/money";
import { shortDate } from "@/lib/credit";
import { supabase } from "@/lib/supabase";
import type { Account, AccountBalance, Category, Transaction } from "@/lib/types";

type InvestmentAction = { type: "position" | "valuation"; account: Account; position?: Position } | { type: "goal" };
const icons = { wallet: Wallet, landmark: Landmark, chart: ChartNoAxesCombined, lock: LockKeyhole };
const monthName = (value: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(value));

export default function InvestmentWorkspace({ goalAvailability, accounts, balances, positions, scopes, valuations, transactions, months, history, categories,
  month, today, onEntry, onAccount, onArchive, onTransaction, onCancel, onSaved }: {
  goalAvailability: GoalAvailability[]; accounts: Account[]; balances: AccountBalance[]; positions: Position[]; scopes: ScopeBalance[]; valuations: Valuation[];
  transactions: Transaction[]; months: InvestmentMonth[]; history: InvestmentHistory[]; categories: Category[];
  month: string; today: string; onEntry: (preset: EntryPreset) => void; onAccount: (account?: Account) => void;
  onArchive: (account: Account) => void; onTransaction: (transaction: Transaction) => void; onCancel: (transaction: Transaction) => void; onSaved: () => void;
}) {
  const [action, setAction] = useState<InvestmentAction>();
  const [busy, setBusy] = useState(false);
  const wallets = accounts.filter((account) => account.type === "investment");
  const walletIds=new Set(wallets.map((wallet)=>wallet.id));
  const walletReservations=goalAvailability.filter((row)=>walletIds.has(row.account_id));
  const walletReserveMap=new Map(walletReservations.map((row)=>[row.account_id,row]));
  const investedToday=walletReservations.reduce((sum,row)=>sum+cents(row.balance),0n);
  const reservedToday=walletReservations.reduce((sum,row)=>sum+cents(row.reserved),0n);
  const availableToday=walletReservations.reduce((sum,row)=>sum+cents(row.available),0n);
  const first = wallets.find((account) => !account.archived_at);
  const firstBank = accounts.find((account) => !account.archived_at && account.type !== "investment");
  const monthRow = months.find((row) => row.month === month);
  const metrics = investmentMetrics(monthRow);
  const balanceMap = new Map(balances.map((row) => [row.account_id, cents(row.accumulated)]));
  const scoped = new Map(scopes.map((row) => [row.position_id ?? row.account_id, cents(row.accumulated)]));
  const invested = wallets.reduce((sum, account) => sum + (balanceMap.get(account.id) ?? 0n), 0n);
  const assets = accounts.reduce((sum, account) => sum + (account.include_net_worth ? balanceMap.get(account.id) ?? 0n : 0n), 0n);
  const accountNames = new Map(accounts.map((item) => [item.id, item.name]));
  const positionNames = new Map(positions.map((item) => [item.id, item.name]));
  const events = [
    ...transactions.filter((row) => row.investment_nature && row.investment_nature !== "transfer").map((row) => ({
      key: `${row.id}:${row.entry_source}`, date: row.date, title: investmentLabels[row.investment_nature!],
      detail: [row.description, positionNames.get(row.source_position_id ?? "") ?? accountNames.get(row.account_id ?? ""),
        positionNames.get(row.destination_position_id ?? "") ?? accountNames.get(row.destination_account_id ?? ""),
        row.status === "pending" ? "Previsto" : ""].filter(Boolean).join(" · "),
      amount: row.amount, row,
    })),
    ...valuations.filter((row) => row.valued_on.slice(0,7) === month.slice(0,7)).map((row) => ({
      key: `valuation:${row.id}`, date: row.valued_on,
      title: row.kind === "incorporated_return" ? "Rendimento incorporado" : cents(row.value) > cents(row.previous_value)
        ? "Valorização" : cents(row.value) < cents(row.previous_value) ? "Desvalorização" : "Avaliação",
      detail: [positionNames.get(row.position_id ?? "") ?? accountNames.get(row.account_id), `Valor avaliado ${formatCents(cents(row.value))}`, row.notes].filter(Boolean).join(" · "),
      amount: cents(row.value) - cents(row.previous_value), row: undefined,
    })),
  ].sort((a,b) => b.date.localeCompare(a.date));
  const goalHistory = months.filter((row) => row.goal_mode || cents(row.contributions) || cents(row.redemptions)).slice().reverse();
  const stats = [
    ["Patrimônio investido", formatCents(invested)], ["Aportes no mês", formatCents(metrics.contributions)],
    ["Resgates no mês (bruto)", formatCents(metrics.redemptions)], ["Renda aportada", metrics.share], ["Meta cumprida", metrics.completion],
  ];

  return <div className="space-y-6">
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => onAccount()}>Nova carteira</Button>
      <Button variant="outline" disabled={!first || !firstBank} onClick={() => onEntry({ kind:"transfer", sourceId:firstBank?.id, destinationId:first?.id })}>Novo aporte</Button>
      <Button variant="outline" disabled={!first || !firstBank} onClick={() => onEntry({ kind:"transfer", sourceId:first?.id, destinationId:firstBank?.id })}>Novo resgate</Button>
      <Button variant="outline" disabled={!first} onClick={() => onEntry({ kind:"income", investmentReturn:true, sourceId:first?.id })}>Registrar rendimento recebido</Button>
    </div>
    <section aria-label="Indicadores" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      {stats.map(([label, value]) => <Card key={label} className="space-y-2 p-4"><p className="text-sm text-muted-foreground">{label}</p><p className="text-lg font-semibold tabular-nums">{value}</p></Card>)}
    </section>
    <Card className="grid gap-3 p-4 text-sm sm:grid-cols-3">
      <div><p className="text-muted-foreground">Investido hoje</p><FinancialValue value={investedToday} /></div>
      <div><p className="text-muted-foreground">Destinado a metas</p><FinancialValue value={reservedToday} /></div>
      <div><p className="text-muted-foreground">Sem destinação</p><FinancialValue value={availableToday} /></div>
    </Card>
    <section className="grid gap-4 xl:grid-cols-2">
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-section">Meta mensal</h2>
          <Button variant="outline" size="sm" onClick={() => setAction({ type:"goal" })}>{monthRow?.goal_mode ? "Editar meta" : "Configurar meta"}</Button>
        </div>
        {monthRow?.goal_mode && <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt>Planejado</dt><dd><FinancialValue value={metrics.planned} /></dd></div>
          <div><dt>Restante</dt><dd><FinancialValue value={metrics.remaining} /></dd></div>
          <div><dt>Base elegível</dt><dd><FinancialValue value={cents(monthRow.income)} /></dd></div>
          <div><dt>Aporte líquido</dt><dd><FinancialValue value={metrics.net} /></dd></div>
        </dl>}
        <p className="text-sm text-muted-foreground">Aportes previstos {formatCents(cents(monthRow?.planned_contributions ?? "0"))} · Resgates previstos {formatCents(cents(monthRow?.planned_redemptions ?? "0"))}</p>
        <details>
          <summary className="cursor-pointer text-sm font-medium">Histórico mensal de aportes e metas</summary>
          <div className="mt-2 overflow-auto"><table className="w-full text-left text-sm">
            <thead><tr><th>Mês</th><th>Aportes</th><th>Líquido</th><th>Meta</th><th>Cumprimento</th></tr></thead>
            <tbody>{goalHistory.map((row) => {
              const values = investmentMetrics(row);
              return <tr key={row.month} className="border-t"><td>{monthName(row.month)}</td><td>{formatCents(values.contributions)}</td>
                <td>{formatCents(values.net)}</td><td>{row.goal_mode ? formatCents(values.planned) : "—"}</td><td>{values.completion}</td></tr>;
            })}{!goalHistory.length && <tr><td colSpan={5} className="py-2 text-muted-foreground">Sem metas ou aportes registrados neste período.</td></tr>}</tbody></table></div>
        </details>
      </Card>
      <Card className="space-y-3 p-5">
        <h2 className="text-section">Evolução patrimonial</h2>
        {history.length ? <HistoryChart history={history} /> : <p className="text-sm text-muted-foreground">A evolução aparece quando houver saldos iniciais, avaliações ou movimentações com referência conhecida.</p>}
      </Card>
    </section>
    <section className="space-y-3" aria-label="Carteiras">
      <h2 className="text-section">Carteiras</h2>
      {!wallets.length && <Card className="p-5 text-sm text-muted-foreground">Cadastre uma carteira para acompanhar seu saldo ou detalhar as posições.</Card>}
      {wallets.map((account) => {
        const reserve=walletReserveMap.get(account.id);
        const rows = positions.filter((position) => position.account_id === account.id);
        const amount = balanceMap.get(account.id) ?? 0n;
        const last = valuations.find((row) => row.account_id === account.id)?.valued_on ?? account.initial_on;
        const Icon = icons[account.icon as keyof typeof icons] ?? Wallet;
        return <Card key={account.id} className="space-y-3 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1"><h3 className="flex items-center gap-2 font-semibold"><Icon size={18} style={{ color: account.color }} aria-hidden />{account.name}</h3>
              <p className="text-sm text-muted-foreground">{[account.institution, account.archived_at ? "Arquivada" : "", account.restricted ? "Liquidez restrita" : "", account.liquidity].filter(Boolean).join(" · ")}</p>
              <p className="text-sm text-muted-foreground">{account.include_net_worth ? `${percentage(amount, assets)} do patrimônio bruto` : "Fora do patrimônio consolidado"} · {last ? `Atualização em ${shortDate(last)}` : "Sem referência informada"}</p>
            </div>
            <FinancialValue value={amount} />
          </div>
          {reserve&&<p className="text-sm text-muted-foreground">Em metas hoje {formatCents(cents(reserve.reserved))}
            {reserve.eligible&&` · Livre para alocar ${formatCents(cents(reserve.available))}`}</p>}
          {reserve&&cents(reserve.shortfall)>0n&&<Notice tone="error">Reserva acima do saldo efetivo em {formatCents(cents(reserve.shortfall))}.</Notice>}
          {account.notes&&<details className="rounded-control bg-surface-secondary p-3">
            <summary className="cursor-pointer text-sm font-medium">Notas da carteira</summary>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">{account.notes}</p>
          </details>}
          {account.investment_mode === "positions" && <div className="space-y-2 border-t pt-3">
            <p className="text-sm">Caixa da carteira · {formatCents(scoped.get(account.id) ?? 0n)}</p>
            {rows.map((position) => <div tabIndex={-1} id={"posicao-"+position.id} key={position.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm">
              <div><p className="font-medium">{position.name} · {positionKinds[position.kind]}</p>
                <p className="text-muted-foreground">{[position.maturity_on ? `Vence em ${shortDate(position.maturity_on)}` : "", position.liquidity, position.notes].filter(Boolean).join(" · ")}</p>
                <p className="text-muted-foreground">Atualização em {shortDate(valuations.find((row) => row.position_id === position.id)?.valued_on ?? position.reference_on)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2"><FinancialValue value={scoped.get(position.id) ?? 0n} />
                {!account.archived_at && <Button variant="outline" size="sm" onClick={() => setAction({ type:"valuation", account, position })}>Avaliar posição</Button>}</div>
            </div>)}
          </div>}
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={() => onAccount(account)}>Editar</Button>
            <Button variant="ghost" size="sm" onClick={() => onArchive(account)}>{account.archived_at ? "Reativar" : "Arquivar"}</Button>
            {!account.archived_at && (account.investment_mode === "positions"
              ? <Button variant="outline" size="sm" onClick={() => setAction({ type:"position", account })}>Nova posição</Button>
              : <Button variant="outline" size="sm" onClick={() => setAction({ type:"valuation", account })}>Atualizar valor</Button>)}
          </div>
        </Card>;
      })}
    </section>
    <Card className="space-y-3 p-5">
      <h2 className="text-section">Movimentações do mês</h2>
      {events.length ? <ul className="divide-y">{events.map((event) => <li key={event.key} className="flex flex-wrap items-center justify-between gap-2 py-3">
        <div><p className="font-medium">{event.title} · {shortDate(event.date)}</p><p className="text-sm text-muted-foreground">{event.detail}</p></div>
        <div className="flex items-center gap-2"><FinancialValue value={typeof event.amount === "bigint" ? event.amount : cents(event.amount)} />
          {event.row && event.row.entry_source === "core" && <>
            <Button variant="ghost" size="sm" onClick={() => onTransaction(event.row!)}>{event.row.recurring_occurrence_id ? "Ver ocorrência" : "Editar"}</Button>
            {event.row.kind === "transfer" && !event.row.recurring_occurrence_id && <Button variant="ghost" size="sm" onClick={() => onCancel(event.row!)}>Cancelar</Button>}
          </>}</div>
      </li>)}</ul> : <p className="text-sm text-muted-foreground">Sem movimentações de investimento neste mês.</p>}
    </Card>
    <Dialog open={Boolean(action)} onOpenChange={(open) => { if (!open && !busy) setAction(undefined); }}>
      {action && <InvestmentForm action={action} today={today} month={month} current={monthRow} categories={categories}
        onClose={() => setAction(undefined)} onBusy={setBusy} onSaved={() => { setAction(undefined); onSaved(); }} />}
    </Dialog>
  </div>;
}

function HistoryChart({ history }: { history: InvestmentHistory[] }) {
  const points = history.map((row) => ({ ...row, value: cents(row.amount) }));
  const peak = points.reduce((max, row) => {
    const magnitude = row.value < 0n ? -row.value : row.value;
    return magnitude > max ? magnitude : max;
  }, 1n);
  return <ul className="space-y-2" aria-label="Valores observados por mês">
    {points.map((row) => <li key={row.observed_on} className="grid grid-cols-[5rem_minmax(0,1fr)_auto] items-center gap-2 text-xs">
      <time dateTime={row.observed_on} title={shortDate(row.observed_on)}>{monthName(row.observed_on)}</time>
      <div aria-hidden className="h-2 rounded-full bg-muted"><div className={`h-2 rounded-full ${row.value < 0n ? "bg-expense" : "bg-primary"}`}
        style={{ width: `${Number((row.value < 0n ? -row.value : row.value) * 100n / peak)}%` }} /></div>
      <span className="tabular-nums">{formatCents(row.value)}</span>
    </li>)}
  </ul>;
}

function InvestmentForm({ action, today, month, current, categories, onClose, onBusy, onSaved }: {
  action: InvestmentAction; today: string; month: string; current?: InvestmentMonth; categories: Category[];
  onClose: () => void; onBusy: (busy: boolean) => void; onSaved: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState(current?.goal_mode ?? "fixed");
  const [selected, setSelected] = useState(current?.income_categories !== null && current?.income_categories !== undefined);
  const id = useRef<string>(null);
  const title = action.type === "goal" ? "Meta mensal" : action.type === "position" ? "Nova posição" : "Atualizar valor patrimonial";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const get = (name: string) => String(data.get(name) ?? "").trim();
    const amount = decimalInput(get("amount"));
    const initial = action.type === "position" ? decimalInput(get("initial")) : "0";
    if (amount === null || initial === null || cents(amount) < 0n || cents(initial) < 0n ||
      (action.type === "goal" && mode === "percentage" && cents(amount) > 10000n)) {
      setError("Confira os valores. Use até duas casas decimais e um percentual entre 0 e 100.");
      return;
    }
    setSaving(true);
    onBusy(true);
    setError("");
    try {
      const response = action.type === "goal"
        ? await supabase.from("investment_goals").upsert({ month, mode, target: amount,
          income_categories: selected ? data.getAll("category") : null }, { onConflict:"user_id,month" })
        : action.type === "position"
          ? await supabase.rpc("investment_create_position", { p_id:id.current ??= crypto.randomUUID(), p_account:action.account.id,
            p_name:get("name"), p_kind:get("kind"), p_initial:initial, p_current:amount, p_reference:get("date"),
            p_maturity:get("maturity") || null, p_liquidity:get("liquidity"), p_notes:get("notes") })
          : await supabase.rpc("investment_value", { p_id:id.current ??= crypto.randomUUID(), p_account:action.account.id,
            p_position:action.position?.id ?? null, p_date:get("date"), p_value:amount, p_kind:get("kind"), p_notes:get("notes") });
      if (response.error) throw response.error;
      onSaved();
    } catch (error) {
      const detail = error as { code?: string; message?: string };
      setError(detail.code === "22023" && detail.message ? detail.message : "Não foi possível salvar. Confira os dados e tente novamente.");
    } finally {
      setSaving(false);
      onBusy(false);
    }
  }

  return <FinancialEntryFrame title={title} onClose={onClose} description="Informe os dados para salvar." saving={saving}>
    <EntryForm onSubmit={submit}>
      <fieldset disabled={saving} className="grid gap-4">
        {action.type === "goal" ? <>
          <label className="block text-sm font-medium">Tipo de meta<select className="mt-1 block h-control w-full rounded-control border bg-background px-2" value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>
            <option value="fixed">Valor mensal</option><option value="percentage">Percentual da receita elegível</option>
          </select></label>
          <Field name="amount" label={mode === "fixed" ? "Valor mensal (R$)" : "Percentual (%)"} inputMode="decimal" defaultValue={current?.goal_target ?? ""} required />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selected} onChange={(event) => setSelected(event.target.checked)} /> Selecionar categorias de receita</label>
          {selected && <div className="max-h-40 space-y-1 overflow-auto">{categories.filter((row) => row.kind === "income").map((row) =>
            <label key={row.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="category" value={row.id} defaultChecked={current?.income_categories?.includes(row.id)} />{row.name}</label>)}</div>}
          <p className="text-xs text-muted-foreground">A configuração vale a partir de {monthName(month)}, até a próxima alteração.</p>
        </> : <>
          <p className="text-sm text-muted-foreground">{action.position?.name ?? action.account.name}</p>
          {action.type === "position" && <Field name="name" label="Nome" maxLength={80} required />}
          <label className="block text-sm font-medium">{action.type === "position" ? "Tipo de investimento" : "Tipo de atualização"}
            <select name="kind" className="mt-1 block h-control w-full rounded-control border bg-background px-2">
              {Object.entries(action.type === "position" ? positionKinds : { valuation:"Avaliação de mercado", incorporated_return:"Rendimento incorporado ao saldo" })
                .map(([value,label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {action.type === "position" && <Field name="initial" label="Valor inicial (R$)" inputMode="decimal" required />}
          <EntryAmount id="investment-current-value" name="amount" label="Valor atual total" />
          <Field name="date" label="Data de referência" type="date" max={today} defaultValue={today} required />
          {action.type === "position" && <><Field name="maturity" label="Vencimento" type="date" /><Field name="liquidity" label="Liquidez" maxLength={140} /></>}
          <EntryOptions><EntryNotes id="investment-notes" /></EntryOptions>
        </>}
      </fieldset>
      {error && <Notice tone="error">{error}</Notice>}
      <EntryActions saving={saving} label={action.type==="goal"?"Salvar meta mensal":action.type==="position"?"Adicionar posição":"Salvar avaliação" } />
    </EntryForm>
  </FinancialEntryFrame>;
}

function Field({ name, label, ...props }: React.ComponentProps<typeof Input> & { name: string; label: string }) {
  return <div className="space-y-1"><Label htmlFor={`investment-${name}`}>{label}</Label><Input {...props} id={`investment-${name}`} name={name} /></div>;
}
