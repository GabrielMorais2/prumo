"use client";

import { ArrowDownLeft, ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, CreditCard as CardIcon, LayoutGrid, List, LogOut, Plus, Search, Tag, Wallet } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Fragment, Suspense, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FinanceSelect } from "@/components/FinanceSelect";
import CategoryManager, { CategoryIcon, type CategoryWrite } from "@/components/CategoryManager";
import Donut, { type Slice } from "@/components/Donut";
import NewAccountDialog, { type AccountWrite } from "@/components/NewAccountDialog";
import NewTransactionDialog from "@/components/NewTransactionDialog";
import CreditActionDialog, { type CreditAction } from "@/components/CreditActionDialog";
import CreditWorkspace, { cycleLabel, InvoiceDetails } from "@/components/CreditWorkspace";
import InstallmentDialog, { type InstallmentAction } from "@/components/InstallmentDialog";
import InstallmentWorkspace from "@/components/InstallmentWorkspace";
import GlobalEntryDialog, { type EntryPreset } from "@/components/GlobalEntryDialog";
import RecurrenceDialog, { type RecurrenceAction } from "@/components/RecurrenceDialog";
import RecurrenceWorkspace from "@/components/RecurrenceWorkspace";
import { loadRecurrences, occurrenceUrl } from "@/lib/recurrences";
import { loadInstallments, planUrl } from "@/lib/installments";
import { invoiceStatus, loadCreditData, money, shortDate, type CreditCard } from "@/lib/credit";
import { iso, MESES } from "@/lib/format";
import { cents, formatCents } from "@/lib/money";
import { supabase } from "@/lib/supabase";
import { accountTypes, statusLabels, type Account, type AccountBalance, type Category, type Kind, type Transaction, type TransactionWrite } from "@/lib/types";

const tabs = [
  { id: "overview", label: "Visão geral", icon: LayoutGrid },
  { id: "transactions", label: "Transações", icon: List },
  { id: "accounts", label: "Contas", icon: Wallet },
  { id: "cards", label: "Cartões", icon: CardIcon },
  { id: "categories", label: "Categorias", icon: Tag },
] as const;

type Tab = (typeof tabs)[number]["id"];

async function loadTransactions(start: string, end: string) {
  const rows: Transaction[] = [];
  const batchSize = 500;
  for (let offset = 0; ; offset += batchSize) {
    const { data, error } = await supabase.from("financial_entries")
      .select("id,description,amount,kind,date,due_date,settled_date,status,category_id,account_id,destination_account_id,card_id,invoice_id,entry_source,installment_plan_id,recurring_occurrence_id,notes,payment_method")
      .gte("date", start).lte("date", end)
      .order("date", { ascending: false }).order("id").order("entry_source")
      .range(offset, offset + batchSize - 1);
    if (error) return { error, data: null };
    rows.push(...data);
    if (data.length < batchSize) return { error: null, data: rows };
  }
}

function categorySlices(transactions: Transaction[], categories: Map<string, Category>, kind: Kind) {
  const totals = new Map<string, bigint>();
  for (const transaction of transactions) {
    if (transaction.kind !== kind) continue;
    const category = categories.get(transaction.category_id ?? "");
    const id = category?.parent_id ?? category?.id ?? "";
    totals.set(id, (totals.get(id) ?? 0n) + cents(transaction.amount));
  }

  return [...totals].sort((a, b) => a[1] > b[1] ? -1 : a[1] < b[1] ? 1 : 0).map(([id, value]) => ({
    id, value: Number(value), exact: value,
    label: categories.get(id)?.name ?? "Sem categoria",
    color: categories.get(id)?.color ?? "#a99cce",
  }));
}

function CategoryChart({ title, total, slices }: { title: string; total: bigint; slices: (Slice & { exact: bigint })[] }) {
  return (
    <Card className="rounded-2xl border-border p-5 sm:p-6">
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="mt-5 grid items-center gap-5 sm:grid-cols-[9rem_minmax(0,1fr)]">
        <figure className="relative mx-auto size-36" aria-label={`Total de ${title.toLowerCase()}: ${formatCents(total)}`}>
          <Donut slices={slices.filter((slice) => slice.value > 0)} />
          <div className="absolute inset-0 grid place-content-center text-center" aria-hidden>
            <span className="text-xs text-muted-foreground">Total</span>
            <strong className="text-sm tabular-nums">{formatCents(total)}</strong>
          </div>
        </figure>
        {slices.length ? (
          <ul className="max-h-44 space-y-3 overflow-y-auto text-sm">
            {slices.map((slice) => (
              <li key={slice.id} className="flex items-center gap-2">
                <span className="size-2 shrink-0 rounded-full" style={{ background: slice.color }} />
                <span className="min-w-0 flex-1 break-words text-muted-foreground">{slice.label}</span>
                <span className="shrink-0 font-medium tabular-nums">{formatCents(slice.exact)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-center text-sm text-muted-foreground sm:text-left">Sem movimentações no período.</p>}
      </div>
    </Card>
  );
}

export default function Dashboard() {
  return <Suspense><FinanceDashboard /></Suspense>;
}

function FinanceDashboard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const oldTab = searchParams.get("aba");
  const oldView = oldTab === "installments" || oldTab === "parcelamentos" ? "installments"
    : oldTab === "recurring" || oldTab === "recorrencias" ? "recurring" : null;
  const tab = oldView ? "transactions" : tabs.find(({ id }) => id === oldTab)?.id ?? "overview";
  const transactionView = oldView ?? searchParams.get("visao") ?? "all";
  const allTransactions = tab === "transactions" && !["recurring","installments"].includes(transactionView);
  const selectedPlanId = searchParams.get("compra");
  function setTab(next: Tab) {
    window.history.pushState(null, "", next === "overview" ? "/" : `/?aba=${next}`);
  }
  function setTransactionView(view: string) {
    window.history.pushState(null,"",view==="all"?"/?aba=transactions":`/?aba=transactions&visao=${view}`);
  }
  useEffect(()=>{
    if(oldView)router.replace(oldView==="installments"&&selectedPlanId?planUrl(selectedPlanId):`/?aba=transactions&visao=${oldView}`);
  },[oldView,selectedPlanId,router]);
  const [user, setUser] = useState<{ email: string } | null>(null);
  const [period, setPeriod] = useState(() => new Date());
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [upcomingBank,setUpcomingBank]=useState<{id:string;description:string;due_date:string;amount:string;kind:string}[]>([]);
  const [balances, setBalances] = useState<AccountBalance[]>([]);
  const [todayBalances, setTodayBalances] = useState<AccountBalance[]>([]);
  const [creditData, setCreditData] = useState<Awaited<ReturnType<typeof loadCreditData>>>();
  const [installmentData, setInstallmentData] = useState<Awaited<ReturnType<typeof loadInstallments>>>();
  const [installmentAction, setInstallmentAction] = useState<InstallmentAction>();
  const [globalPreset,setGlobalPreset]=useState<EntryPreset>();
  const [recurrenceAction,setRecurrenceAction]=useState<RecurrenceAction>();
  const [recurring,setRecurring]=useState<Awaited<ReturnType<typeof loadRecurrences>>>();
  const [extendedHorizon,setExtendedHorizon]=useState("");
  const [feedback,setFeedback]=useState("");
  const [sort,setSort]=useState("newest");
  const [creditAction, setCreditAction] = useState<CreditAction>();
  const [expandedInvoices, setExpandedInvoices] = useState<Record<string, boolean>>({});
  const [loaded, setLoaded] = useState("");
  const [revision, setRevision] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [transactionOpen, setTransactionOpen] = useState(false);
  const [entryDraft, setEntryDraft] = useState<{ entry: Transaction; mode: "edit" | "duplicate" }>();
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountDraft, setAccountDraft] = useState<Account>();
  const [filter, setFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [subCategoryFilter, setSubCategoryFilter] = useState("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [query, setQuery] = useState("");

  const year = period.getFullYear();
  const month = period.getMonth();
  const start = iso(year, month);
  const end = iso(year, month, new Date(year, month + 1, 0).getDate());
  const now = new Date();
  const today = iso(now.getFullYear(), now.getMonth(), now.getDate());
  const upcomingDate = new Date(now.getFullYear(),now.getMonth(),now.getDate()+30);
  const upcomingEnd = iso(upcomingDate.getFullYear(),upcomingDate.getMonth(),upcomingDate.getDate());
  const validRange = !from || !to || from <= to;
  const customRange = tab === "transactions" && validRange && Boolean(from && to);
  const queryStart = customRange ? from : start;
  const queryEnd = customRange ? to : end;
  const asOf = today < end ? today : end;
  const defaultHorizon = iso(now.getFullYear()+1,now.getMonth(),new Date(now.getFullYear()+1,now.getMonth()+1,0).getDate());
  const maxHorizon = iso(now.getFullYear()+5,now.getMonth(),Math.min(now.getDate(),new Date(now.getFullYear()+5,now.getMonth()+1,0).getDate()));
  const requestedHorizon = [defaultHorizon,extendedHorizon,queryEnd].sort().at(-1)!;
  const horizon = requestedHorizon < maxHorizon ? requestedHorizon : maxHorizon;
  const loadKey = `${start}:${queryStart}:${queryEnd}:${asOf}:${horizon}:${revision}`;

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session) setUser({ email: data.session.user.email ?? "" });
      else router.replace("/login");
    });
    return () => { active = false; };
  }, [router]);

  useEffect(() => {
    if (!user) return;
    let active = true;

    async function load() {
      const recurrenceResult=await loadRecurrences(horizon).catch(()=>null);
      if(!active)return;
      const [categoryResult, accountResult, transactionResult, balanceResult, creditResult, installmentResult, actualResult, upcomingResult] = await Promise.all([
        supabase.from("categories").select("id,name,kind,color,icon,parent_id,archived_at").order("name"),
        supabase.from("accounts").select("id,name,type,initial_balance,include_available,include_net_worth,archived_at").order("created_at"),
        loadTransactions(queryStart, queryEnd),
        supabase.rpc("finance_balances", { p_as_of: asOf, p_horizon: end }),
        loadCreditData().catch(() => null),
        loadInstallments().catch(() => null),
        asOf !== today ? supabase.rpc("finance_balances", { p_as_of: today, p_horizon: today }) : null,
        supabase.from("financial_entries").select("id,description,due_date,amount,kind").eq("status","pending")
          .gte("due_date",today).lte("due_date",upcomingEnd).order("due_date").order("id").limit(6),
      ]);
      if (!active) return;
      if (categoryResult.error || accountResult.error || transactionResult.error || balanceResult.error || !creditResult
        || !installmentResult || !recurrenceResult || actualResult?.error || upcomingResult.error) {
        setLoadError("Não foi possível carregar seus dados.");
      } else {
        setLoadError("");
        setCategories(categoryResult.data);
        setAccounts(accountResult.data);
        setTransactions(transactionResult.data);
        setBalances(balanceResult.data);
        setTodayBalances(actualResult?.data ?? balanceResult.data);
        setCreditData(creditResult);
        setInstallmentData(installmentResult);
        setRecurring(recurrenceResult);
        setUpcomingBank(upcomingResult.data);
      }
      setLoaded(loadKey);
    }

    void load();
    return () => { active = false; };
  }, [user, queryStart, queryEnd, asOf, end, today, horizon, upcomingEnd, loadKey]);

  async function saveTransaction(entry: TransactionWrite, newEntry=false) {
    const editing = !newEntry && entryDraft?.mode === "edit" ? entryDraft.entry : undefined;
    const table = entry.kind === "transfer" ? "transfers" : "transactions";
    const payload: Record<string, string | null> = { ...entry };
    if (entry.kind === "transfer") delete payload.kind;
    const { error } = editing
      ? await supabase.from(table).update(payload).eq("id", editing.id).select("id").single()
      : await supabase.from(table).insert(payload);
    if (error) throw error;
    const [newYear, newMonth] = entry.date.split("-").map(Number);
    if (!customRange) setPeriod(new Date(newYear, newMonth - 1, 1));
    if(!newEntry)setRevision((value) => value + 1);
    setTransactionOpen(false);
  }

  async function saveAccount(values: AccountWrite) {
    const { error } = accountDraft
      ? await supabase.from("accounts").update(values).eq("id", accountDraft.id).select("id").single()
      : await supabase.from("accounts").insert(values);
    if (error) throw error;
    setRevision((value) => value + 1);
    setAccountOpen(false);
  }

  async function saveCategory(values: CategoryWrite, id?: string) {
    const { error } = id
      ? await supabase.from("categories").update(values).eq("id", id).select("id").single()
      : await supabase.from("categories").insert(values);
    if (error) throw error;
    setRevision((value) => value + 1);
  }

  async function archive(table: "accounts" | "categories", row: Account | Category) {
    const { error } = await supabase.from(table)
      .update({ archived_at: row.archived_at ? null : new Date().toISOString() }).eq("id", row.id).select("id").single();
    setActionError(error ? "Não foi possível atualizar o arquivamento." : "");
    if (!error) setRevision((value) => value + 1);
  }

  async function archiveCreditCard(card: CreditCard) {
    const { error } = await supabase.from("credit_cards")
      .update({ archived_at: card.archived_at ? null : new Date().toISOString() }).eq("id", card.id).select("id").single();
    setActionError(error ? "Não foi possível atualizar o cartão." : "");
    if (!error) setRevision((value) => value + 1);
  }

  async function removeTransaction(transaction: Transaction) {
    if (!window.confirm(`Excluir “${transaction.description}”?`)) return;
    const { error } = await supabase.from(transaction.kind === "transfer" ? "transfers" : "transactions")
      .delete().eq("id", transaction.id).select("id").single();
    setActionError(error ? "Não foi possível excluir a transação." : "");
    if (!error) setRevision((value) => value + 1);
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) setActionError("Não foi possível sair. Tente novamente.");
    else router.replace("/login");
  }

  if (!user) return <main className="grid min-h-screen place-items-center text-muted-foreground">Carregando…</main>;

  const categoryMap = new Map(categories.map((category) => [category.id, category]));
  const accountMap = new Map(accounts.map((account) => [account.id, account.name]));
  const cardMap = new Map(creditData?.cards.map((card) => [card.id, card.name]));
  const incomeSlices = categorySlices(transactions, categoryMap, "income");
  const expenseSlices = categorySlices(transactions, categoryMap, "expense");
  const income = incomeSlices.reduce((sum, slice) => sum + slice.exact, 0n);
  const expenses = expenseSlices.reduce((sum, slice) => sum + slice.exact, 0n);
  const balance = income - expenses;
  const actualRows = transactions.filter((item)=>((item.status==="paid"||item.status==="received")&&item.settled_date&&item.settled_date<=asOf)
    || ((item.status==="charged"||item.status==="refunded")&&item.date<=asOf));
  const actualTotal = (kind:Kind)=>actualRows.reduce((sum,item)=>sum+(item.kind===kind?cents(item.amount):0n),0n);
  const actualIncome = actualTotal("income");
  const actualExpenses = actualTotal("expense");
  const fixedRules = new Set(recurring?.series.filter((item)=>!item.variable&&item.kind==="expense").map((item)=>item.id));
  const fixedOccurrences = new Set(recurring?.occurrences.filter((item)=>fixedRules.has(item.rule_id)).map((item)=>item.id));
  const fixedExpenses = transactions.reduce((sum,item)=>sum+(item.kind==="expense"&&fixedOccurrences.has(item.recurring_occurrence_id??"")?cents(item.amount):0n),0n);
  const balanceMap = new Map(balances.map((row) => [row.account_id, row]));
  const available = accounts.filter((account) => account.include_available);
  const availableTotal = available.reduce((sum, account) => sum + cents(balanceMap.get(account.id)?.accumulated ?? "0"), 0n);
  const forecastTotal = available.reduce((sum, account) => sum + cents(balanceMap.get(account.id)?.forecast ?? "0"), 0n);
  const netWorth = accounts.filter((account) => account.include_net_worth)
    .reduce((sum, account) => sum + cents(balanceMap.get(account.id)?.accumulated ?? "0"), 0n);
  const includedAccountIds = new Set(accounts.filter((account) => account.include_net_worth).map((account) => account.id));
  const assetsToday = todayBalances.reduce((sum, item) => sum + (includedAccountIds.has(item.account_id) ? cents(item.accumulated) : 0n), 0n);
  const parts = installmentData?.parts ?? [];
  const bankInstallmentDebt = parts.reduce((sum, item) => sum + (item.card_id ? 0n : cents(item.remaining)), 0n);
  const cardDebt = creditData?.limits.reduce((sum, item) => sum + cents(item.used), 0n) ?? 0n;
  const cardInstallmentForecast = parts.reduce((sum, item) => sum + (item.card_id && item.due_on <= end ? cents(item.remaining) : 0n), 0n);
  const recurringCardForecast = recurring?.occurrences.reduce((sum,item)=>sum+
    (item.card_id&&item.invoice_due&&item.invoice_due<=end&&item.state==="scheduled"?cents(item.amount):0n),0n)??0n;
  const monthlyInstallments = parts.reduce((sum, item) => sum + (item.due_on.slice(0, 7) === today.slice(0, 7) ? cents(item.remaining) : 0n), 0n);
  const visible = transactions.filter((transaction) => {
    const category = categoryMap.get(transaction.category_id ?? "");
    const searchable = [
      transaction.description, category?.name, categoryMap.get(category?.parent_id ?? "")?.name,
      accountMap.get(transaction.account_id ?? ""), accountMap.get(transaction.destination_account_id ?? ""), cardMap.get(transaction.card_id ?? ""),
    ].join(" ");
    const overdue = (transaction.status==="pending"||transaction.status==="forecast") && (transaction.entry_source==="card_forecast"?transaction.date:transaction.due_date??transaction.date)<today;
    return (filter === "all" || transaction.kind === filter || transaction.entry_source === filter ||
      (filter === "installment" && Boolean(transaction.installment_plan_id)) ||
      (filter==="recurring"&&Boolean(transaction.recurring_occurrence_id)))
      && (statusFilter === "all" || transaction.status === statusFilter || (statusFilter==="overdue"&&overdue))
      && (categoryFilter === "all" || category?.id === categoryFilter || category?.parent_id === categoryFilter)
      && (subCategoryFilter === "all" || transaction.category_id === subCategoryFilter)
      && (accountFilter === "all" || transaction.account_id === accountFilter || transaction.destination_account_id === accountFilter)
      && searchable.toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR"));
  }).sort((a,b)=>{
    if(sort==="oldest")return a.date.localeCompare(b.date);
    if(sort==="highest"){const difference=cents(b.amount)-cents(a.amount);return difference>0n?1:difference<0n?-1:0;}
    return b.date.localeCompare(a.date);
  });
  const coreVisible = visible.filter((transaction) => transaction.entry_source === "core");
  const groupedRows = new Map<string, Transaction[]>();
  for (const row of coreVisible) {
    const key = row.installment_plan_id ?? row.id;
    const group = groupedRows.get(key);
    if (group) group.push(row);
    else groupedRows.set(key, [row]);
  }
  const displayRows = tab === "overview" ? transactions.slice(0, 5).map((row) => [row]) : [...groupedRows.values()];
  const periodInvoiceIds = new Set(visible.map((transaction) => transaction.invoice_id));
  const unconstrained = [filter, statusFilter, categoryFilter, subCategoryFilter, accountFilter].every((value) => value === "all") && !query.trim();
  const invoiceActivity = new Map(creditData?.activity.map((item)=>[item.invoice_id,item]));
  const invoicesInPeriod = creditData?.invoices.filter((invoice) => (
    periodInvoiceIds.has(invoice.id) || (unconstrained && invoice.cycle_month >= queryStart.slice(0, 7) + "-01" &&
      invoice.cycle_month <= queryEnd && Boolean(invoiceActivity.get(invoice.id)?.item_count))
  )) ?? [];
  const openCredit = creditData?.invoices.reduce((sum, invoice) => sum + cents(invoice.remaining), 0n) ?? 0n;
  const creditForecast = creditData?.activity.reduce((sum,item)=>sum+cents(item.projected),0n)??0n;
  const upcoming = [
    ...upcomingBank.map((item)=>({id:item.id,description:item.description,date:item.due_date,amount:cents(item.amount),incoming:item.kind==="income"})),
    ...(creditData?.invoices??[]).filter((item)=>item.due_on>=today&&item.due_on<=upcomingEnd)
      .map((item)=>({id:item.id,description:`Fatura · ${cardMap.get(item.card_id)??"Cartão"}`,date:item.due_on,
        amount:cents(item.remaining)+cents(invoiceActivity.get(item.id)?.projected??"0"),incoming:false})),
  ].filter((item)=>item.amount>0n).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,6);
  const metrics = [
    { label: customRange ? "Resultado do período" : "Saldo do mês", actual: actualIncome-actualExpenses, total: balance, icon: Wallet, color: "bg-primary/15 text-lavender" },
    { label: "Receitas", actual: actualIncome, total: income, icon: ArrowUpRight, color: "bg-income/10 text-income" },
    { label: "Despesas", actual: actualExpenses, total: expenses, icon: ArrowDownLeft, color: "bg-expense/10 text-expense" },
  ];
  const defaultDate = iso(year, month, now.getFullYear() === year && now.getMonth() === month ? now.getDate() : 1);
  const monthLabel = `${MESES[month]} ${year}`;

  return (
    <div className="min-h-screen bg-background text-foreground lg:grid lg:grid-cols-[14rem_minmax(0,1fr)]">
      <aside className="border-b border-border bg-card/60 px-4 py-4 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-b-0 lg:border-r lg:px-5 lg:py-7">
        <div className="mb-4 flex items-center gap-3 lg:mb-10">
          <span className="grid size-9 place-items-center rounded-xl bg-primary text-white"><Wallet className="size-5" /></span>
          <span className="font-semibold tracking-tight">Minhas Finanças</span>
        </div>
        <nav className="grid grid-cols-3 gap-1 sm:grid-cols-5 lg:grid-cols-1 lg:gap-2" aria-label="Menu principal">
          <p className="hidden px-3 pb-1 text-xs text-muted-foreground lg:block">Finanças</p>
          {tabs.map(({ id, label, icon: Icon }) => (
            <Fragment key={id}>
            {id==="categories"&&<p className="mt-4 hidden px-3 pb-1 text-xs text-muted-foreground lg:block">Gerenciamento</p>}
            <Button
              variant="ghost"
              aria-current={tab === id ? "page" : undefined}
              onClick={() => setTab(id)}
              className={`h-auto flex-col gap-1 px-1 py-2 text-xs sm:text-sm lg:h-11 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 ${tab === id ? "bg-primary/15 text-lavender hover:bg-primary/20 hover:text-lavender" : "text-muted-foreground"}`}
            >
              <Icon />{label}
            </Button>
            </Fragment>
          ))}
        </nav>
        <div className="mt-auto hidden items-center gap-2 border-t border-border pt-4 lg:flex">
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={user.email}>{user.email}</span>
          <Button variant="ghost" size="icon" aria-label="Sair" onClick={signOut}><LogOut /></Button>
        </div>
      </aside>

      <main className="min-w-0 px-4 py-6 sm:px-8 lg:px-10 lg:py-9">
        <div className="mx-auto max-w-6xl space-y-6">
          <header className="flex flex-wrap items-end justify-between gap-4">
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{tabs.find((item) => item.id === tab)?.label}</h1>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="ghost" size="icon" aria-label="Sair" onClick={signOut} className="lg:hidden"><LogOut /></Button>
              <Dialog open={Boolean(globalPreset)} onOpenChange={(open)=>setGlobalPreset(open?{}:undefined)}>
                <DialogTrigger asChild><Button className="h-10 rounded-xl" disabled={loaded!==loadKey||Boolean(loadError)}><Plus /> Novo lançamento</Button></DialogTrigger>
                {globalPreset&&<GlobalEntryDialog preset={globalPreset} cards={creditData?.cards??[]} invoices={creditData?.invoices??[]}
                  accounts={accounts} categories={categories} today={today} defaultDate={defaultDate}
                  onClose={()=>setGlobalPreset(undefined)} saveBank={(entry)=>saveTransaction(entry,true)}
                  onSaved={(mode,id)=>{
                    setGlobalPreset(undefined);setFeedback("Lançamento salvo.");setRevision((value)=>value+1);
                    if(mode==="installment"&&id)window.history.pushState(null,"",planUrl(id));
                    if(mode==="recurring")setTransactionView("recurring");
                  }}/>}
              </Dialog>
              <Dialog open={transactionOpen} onOpenChange={setTransactionOpen}>
                {transactionOpen && <NewTransactionDialog categories={categories} accounts={accounts} defaultDate={defaultDate}
                  entry={entryDraft?.entry} mode={entryDraft?.mode ?? "new"} onClose={() => setTransactionOpen(false)} onSave={saveTransaction} />}
              </Dialog>
              <Dialog open={Boolean(installmentAction)} onOpenChange={(open) => { if (!open) setInstallmentAction(undefined); }}>
                {installmentAction && (
                  <InstallmentDialog action={installmentAction} accounts={accounts} cards={creditData?.cards ?? []}
                    categories={categories} today={today} onClose={() => setInstallmentAction(undefined)}
                    onSaved={(id) => {
                      if (installmentAction.type === "create") window.history.pushState(null, "", planUrl(id));
                      setInstallmentAction(undefined);
                      setRevision((value) => value + 1);
                    }} />
                )}
              </Dialog>
              <Dialog open={Boolean(creditAction)} onOpenChange={(open) => { if (!open) setCreditAction(undefined); }}>
                {creditAction && (
                  <CreditActionDialog action={creditAction} accounts={accounts} categories={categories} today={today}
                    defaultAccountId={creditAction.type==="pay"?creditData?.cards.find((item)=>item.id===creditAction.invoice.card_id)?.payment_account_id:undefined}
                    onClose={() => setCreditAction(undefined)} onSaved={() => {
                      setActionError("");
                      setCreditAction(undefined);
                      setRevision((value) => value + 1);
                    }} />
                )}
              </Dialog>
              <Dialog open={Boolean(recurrenceAction)} onOpenChange={(open)=>{if(!open)setRecurrenceAction(undefined);}}>
                {recurrenceAction&&<RecurrenceDialog action={recurrenceAction} accounts={accounts} categories={categories} today={today}
                  onClose={()=>setRecurrenceAction(undefined)} onSaved={()=>{setRecurrenceAction(undefined);setFeedback("Recorrência atualizada.");setRevision((value)=>value+1);}}/>}
              </Dialog>
            </div>
          </header>

          {tab==="transactions"&&<nav aria-label="Visões de transações" className="flex flex-wrap gap-1">
            {[["all","Todas"],["recurring","Recorrentes"],["installments","Parceladas"]].map(([value,label])=>
              <Button key={value} size="sm" variant={(value==="all"?allTransactions:transactionView===value)?"secondary":"ghost"}
                aria-pressed={value==="all"?allTransactions:transactionView===value} onClick={()=>setTransactionView(value)}>{label}</Button>)}
          </nav>}
          {tab !== "categories" && tab !== "cards" && !(tab==="transactions"&&transactionView==="installments") && <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-card p-1">
            <Button variant="ghost" size="icon" aria-label="Mês anterior" onClick={() => setPeriod(new Date(year, month - 1, 1))}><ChevronLeft /></Button>
            <span className="min-w-32 text-center text-sm font-medium" aria-live="polite">{monthLabel}</span>
            <Button variant="ghost" size="icon" aria-label="Próximo mês" onClick={() => setPeriod(new Date(year, month + 1, 1))}><ChevronRight /></Button>
          </div>}

          {allTransactions && (
            <Card className="grid gap-3 border-border p-4 sm:grid-cols-2 xl:grid-cols-4">
              <FinanceSelect id="filter-kind" label="Tipo" value={filter} onChange={setFilter}
                options={[{ value: "all", label: "Todos" }, { value: "income", label: "Receitas" }, { value: "expense", label: "Despesas" },
                  { value: "transfer", label: "Transferências" }, { value: "card_purchase", label: "Compras no cartão" },
                  { value: "card_refund", label: "Estornos no cartão" }, { value: "card_payment", label: "Pagamentos de fatura" },
                  { value: "installment", label: "Parcelamentos" },{value:"recurring",label:"Recorrentes"},{value:"card_forecast",label:"Cobranças previstas"}]} />
              <FinanceSelect id="filter-status" label="Status" value={statusFilter} onChange={setStatusFilter}
                options={[{ value: "all", label: "Todos" },{value:"overdue",label:"Atrasados"}, ...Object.entries(statusLabels).map(([value, label]) => ({ value, label }))]} />
              <FinanceSelect id="filter-account" label="Conta" value={accountFilter} onChange={setAccountFilter}
                options={[{ value: "all", label: "Todas" }, ...accounts.map((item) => ({ value: item.id, label: item.name }))]} />
              <FinanceSelect id="filter-category" label="Categoria" value={categoryFilter} onChange={(value) => { setCategoryFilter(value); setSubCategoryFilter("all"); }}
                options={[{ value: "all", label: "Todas" }, ...categories.filter((item) => !item.parent_id).map((item) => ({ value: item.id, label: item.name }))]} />
              <FinanceSelect id="filter-subcategory" label="Subcategoria" value={subCategoryFilter} onChange={setSubCategoryFilter}
                options={[{ value: "all", label: "Todas" }, ...categories.filter((item) => item.parent_id && (categoryFilter === "all" || item.parent_id === categoryFilter)).map((item) => ({ value: item.id, label: item.name }))]} />
              <div className="space-y-2">
                <Label htmlFor="filter-from">De (competência)</Label>
                <Input id="filter-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="filter-to">Até (competência)</Label>
                <Input id="filter-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
              </div>
              <Button variant="outline" className="self-end" onClick={() => {
                setFrom(""); setTo(""); setFilter("all"); setStatusFilter("all"); setCategoryFilter("all");
                setSubCategoryFilter("all"); setAccountFilter("all"); setQuery("");
              }}>Limpar filtros</Button>
              {(!validRange || Boolean(from) !== Boolean(to)) && (
                <p role="status" className="text-sm text-muted-foreground sm:col-span-2 xl:col-span-4">Informe as duas datas em ordem para consultar um período personalizado.</p>
              )}
            </Card>
          )}

          {actionError && <p role="alert" className="text-sm text-expense">{actionError}</p>}
          {feedback&&!actionError&&<p role="status" className="text-sm text-income">{feedback}</p>}
          {loaded !== loadKey && !(tab === "cards" && creditData) &&
            !(tab==="transactions"&&transactionView==="installments"&&installmentData) &&
            !(tab==="transactions"&&transactionView==="recurring"&&recurring) ? (
            <p role="status" className="text-sm text-muted-foreground">Carregando {monthLabel.toLowerCase()}…</p>
          ) : loadError ? (
            <Card className="flex flex-wrap items-center gap-3 border-border p-5">
              <p role="alert" className="text-expense">{loadError}</p>
              <Button variant="outline" onClick={() => setRevision((value) => value + 1)}>Tentar novamente</Button>
            </Card>
          ) : tab === "cards" && creditData ? (
            <CreditWorkspace {...creditData} accounts={accounts} categories={categories} today={today} revision={revision}
              onAction={setCreditAction} onArchive={archiveCreditCard} onNewEntry={(card)=>setGlobalPreset({cardId:card.id})}
              renderInstallments={(card)=>installmentData&&<InstallmentWorkspace key={card.id} embedded
                plans={installmentData.plans.filter((item)=>item.card_id===card.id)} parts={installmentData.parts.filter((item)=>item.card_id===card.id)}
                cards={[card]} accounts={accounts} categories={categories} today={today} revision={revision} selectedId={null}
                onAction={(action)=>action.type==="create"?setGlobalPreset({mode:"installment",cardId:card.id}):setInstallmentAction(action)}
                onCreditAction={setCreditAction}/>}/>
          ) : tab==="transactions"&&transactionView==="recurring"&&recurring ? (
            <RecurrenceWorkspace {...recurring} cards={creditData?.cards??[]} accounts={accounts} today={today} start={queryStart} end={queryEnd}
              horizon={horizon} selectedOccurrence={searchParams.get("ocorrencia")} onNew={()=>setGlobalPreset({mode:"recurring"})}
              onAction={setRecurrenceAction} onChange={()=>setRevision((value)=>value+1)} onExtend={(date)=>{
                if(date>maxHorizon){setActionError("A projeção pode ser estendida em até cinco anos.");return;}
                setActionError("");setExtendedHorizon(date);
              }}/>
          ) : tab === "transactions" && transactionView==="installments" && installmentData ? (
            <InstallmentWorkspace {...installmentData} cards={creditData?.cards ?? []} accounts={accounts} categories={categories}
              today={today} revision={revision} selectedId={selectedPlanId}
              onAction={(action)=>action.type==="create"?setGlobalPreset({mode:"installment"}):setInstallmentAction(action)} onCreditAction={setCreditAction} />
          ) : tab === "categories" ? (
            <CategoryManager categories={categories} save={saveCategory} archive={(category) => archive("categories", category)} />
          ) : tab === "accounts" ? (
            <>
            <Card className="grid gap-4 border-border p-5 sm:grid-cols-3">
              <div><p className="text-sm text-muted-foreground">Saldo disponível acumulado</p><strong>{formatCents(availableTotal)}</strong></div>
              <div><p className="text-sm text-muted-foreground">Saldo disponível previsto</p><strong>{formatCents(forecastTotal)}</strong></div>
              <div><p className="text-sm text-muted-foreground">Patrimônio total</p><strong>{formatCents(netWorth)}</strong></div>
              <div><p className="text-sm text-muted-foreground">Patrimônio líquido estimado hoje</p><strong>{formatCents(assetsToday - bankInstallmentDebt - cardDebt)}</strong></div>
              <div><p className="text-sm text-muted-foreground">Previsto após parcelas e cobranças previstas no cartão</p>
                <strong>{formatCents(forecastTotal - cardInstallmentForecast - recurringCardForecast)}</strong></div>
            </Card>
            <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Contas cadastradas">
              {accounts.map((account) => {
                const values = balanceMap.get(account.id);
                return (
                  <Card key={account.id} className="rounded-2xl border-border p-5">
                    <h2 className="flex items-center gap-3 font-semibold"><Wallet className="size-5 text-lavender" />{account.name}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">{accountTypes[account.type]}{account.archived_at ? " · Arquivada" : ""}</p>
                    <dl className="mt-5 space-y-3 text-sm">
                      <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Saldo inicial</dt><dd>{formatCents(cents(account.initial_balance))}</dd></div>
                      <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Movimentação efetiva do mês</dt><dd>{formatCents(cents(values?.period_movement ?? "0"))}</dd></div>
                      <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Saldo bancário acumulado</dt><dd>{formatCents(cents(values?.accumulated ?? "0"))}</dd></div>
                      <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Saldo previsto</dt><dd>{formatCents(cents(values?.forecast ?? "0"))}</dd></div>
                    </dl>
                    <div className="mt-4 flex flex-wrap gap-1">
                      <Button variant="ghost" size="sm" onClick={() => { setAccountDraft(account); setAccountOpen(true); }}>Editar</Button>
                      <Button variant="ghost" size="sm" onClick={() => archive("accounts", account)}>{account.archived_at ? "Restaurar" : "Arquivar"}</Button>
                    </div>
                  </Card>
                );
              })}
              <Dialog open={accountOpen} onOpenChange={setAccountOpen}>
                <DialogTrigger asChild><Button variant="outline" onClick={() => setAccountDraft(undefined)} className="min-h-32 rounded-2xl border-dashed bg-card/60 text-lavender"><Plus /> Nova conta</Button></DialogTrigger>
                {accountOpen && <NewAccountDialog account={accountDraft} onClose={() => setAccountOpen(false)} onSave={saveAccount} />}
              </Dialog>
            </section>
            </>
          ) : (
            <>
              <section className={`grid gap-4 sm:grid-cols-2 ${tab === "overview" ? "xl:grid-cols-4" : "lg:grid-cols-3"}`} aria-label="Resumo do mês">
                {metrics.map(({ label, actual, total, icon: Icon, color }) => (
                  <Card key={label} className="rounded-2xl border-border p-5">
                    <div className="flex items-center gap-3">
                      <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${color}`}><Icon className="size-5" /></span>
                      <span className="text-sm font-medium text-muted-foreground">{label}</span>
                    </div>
                    <p className="mt-4 break-words text-2xl font-semibold tracking-tight tabular-nums">{formatCents(actual)}</p>
                    <p className="text-sm text-muted-foreground">Realizado · Previsto final {formatCents(total)}</p>
                    {label!=="Saldo do mês"&&label!=="Resultado do período"&&<p className="text-xs text-muted-foreground">A efetivar {formatCents(total-actual)}</p>}
                  </Card>
                ))}
                {tab === "overview" && (
                  <Card className="rounded-2xl border-border p-5">
                    <div className="flex items-center gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-lavender"><CardIcon className="size-5" /></span>
                      <Button variant="ghost" className="h-auto p-0 text-muted-foreground" onClick={() => setTab("cards")}>Faturas a pagar <ArrowRight /></Button>
                    </div>
                    <p className="mt-4 break-words text-2xl font-semibold tracking-tight tabular-nums">{formatCents(openCredit)}</p>
                    <p className="text-sm text-muted-foreground">Cobranças previstas {formatCents(creditForecast)}</p>
                  </Card>
                )}
              </section>

              {tab === "overview" && (
                <>
                <Card className="space-y-3 rounded-2xl border-border p-4">
                  <h2 className="font-semibold">Próximos compromissos</h2>
                  <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                    <span>Despesas recorrentes fixas no período <strong className="text-foreground">{formatCents(fixedExpenses)}</strong></span>
                    <span>Parcelas deste mês <strong className="text-foreground">{formatCents(monthlyInstallments)}</strong></span>
                    <Button variant="ghost" className="text-lavender" onClick={() => setTransactionView("installments")}>Ver parcelamentos <ArrowRight /></Button>
                  </div>
                  {upcoming.length? <ul className="divide-y divide-border text-sm">{upcoming.map((item)=><li key={item.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>{shortDate(item.date)} · {item.description}</span><strong className={item.incoming?"text-income":"text-expense"}>{formatCents(item.amount)}</strong>
                  </li>)}</ul>:<p className="text-sm text-muted-foreground">Sem vencimentos nos próximos 30 dias.</p>}
                </Card>
                <section className="grid gap-4 lg:grid-cols-2">
                  <CategoryChart title="Despesas por categoria" total={expenses} slices={expenseSlices} />
                  <CategoryChart title="Receitas por categoria" total={income} slices={incomeSlices} />
                </section>
                </>
              )}

              <Card className="overflow-hidden rounded-2xl border-border">
                <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                  <h2 className="font-semibold">{tab === "overview" ? "Últimas transações" : customRange ? "Movimentações do período" : "Movimentações do mês"}</h2>
                  {tab === "overview" ? (
                    <Button variant="ghost" className="text-lavender" onClick={() => setTab("transactions")}>Ver todas <ArrowRight /></Button>
                  ) : (
                    <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                      <div className="relative min-w-36 flex-1">
                        <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
                        <Input aria-label="Buscar transações" placeholder="Buscar transações" value={query} onChange={(event) => setQuery(event.target.value)} className="bg-background pl-9" />
                      </div>
                      <FinanceSelect id="entry-sort" label="Ordenar por" value={sort} onChange={setSort}
                        options={[{value:"newest",label:"Mais recentes"},{value:"oldest",label:"Mais antigas"},{value:"highest",label:"Maior valor"}]}/>
                    </div>
                  )}
                </div>
                <div className="overflow-x-auto" role="region" aria-label="Tabela de transações" tabIndex={0}>
                  <table className="w-full min-w-[40rem] text-left text-sm">
                    <thead className="bg-secondary/55 text-xs text-muted-foreground">
                      <tr>
                        <th scope="col" className="px-5 py-3 font-medium">Descrição</th>
                        <th scope="col" className="px-3 py-3 font-medium">Competência</th>
                        <th scope="col" className="px-3 py-3 font-medium">Status</th>
                        <th scope="col" className="px-3 py-3 font-medium">Categoria</th>
                        <th scope="col" className="px-3 py-3 font-medium">Conta / cartão</th>
                        <th scope="col" className="whitespace-nowrap px-5 py-3 text-right font-medium">Valor</th>
                        {tab === "transactions" && <th scope="col" className="px-3 py-3 text-right font-medium">Ações</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {displayRows.map((group) => (
                        <Fragment key={`${group[0].entry_source}:${group[0].id}`}>
                        {group.length > 1 && group[0].installment_plan_id && (
                          <tr className="border-t border-border bg-secondary/30">
                            <td colSpan={7} className="px-5 py-2 text-sm font-medium">
                              <Link className="text-lavender hover:underline" href={planUrl(group[0].installment_plan_id)}>
                                {installmentData?.plans.find((plan) => plan.id === group[0].installment_plan_id)?.description ?? "Compra parcelada"}
                              </Link>
                            </td>
                          </tr>
                        )}
                        {group.map((transaction) => {
                        const category = categoryMap.get(transaction.category_id ?? "");
                        const incoming = transaction.kind === "income";
                        const transfer = transaction.kind === "transfer";
                        const movement = cents(transaction.amount);
                        const creditMovement = transaction.entry_source !== "core";
                        const overdue = (transaction.status==="pending"||transaction.status==="forecast") &&
                          (transaction.entry_source==="card_forecast"?transaction.date:transaction.due_date??transaction.date)<today;
                        return (
                          <tr key={`${transaction.entry_source}:${transaction.kind}:${transaction.id}`} className="border-t border-border">
                            <td className="max-w-72 break-words px-5 py-3 font-medium">
                              {transaction.installment_plan_id ? <Link className="text-lavender hover:underline"
                                href={planUrl(transaction.installment_plan_id)}>{transaction.description}</Link>
                                : transaction.recurring_occurrence_id ? <Link className="text-lavender hover:underline"
                                  href={occurrenceUrl(transaction.recurring_occurrence_id)}>{transaction.description}</Link> : transaction.description}
                              <span className="block text-xs text-muted-foreground">{transfer?"Transferência":transaction.installment_plan_id?"Parcelado":
                                transaction.recurring_occurrence_id?"Recorrente":creditMovement?"Cartão de crédito":"Único"}</span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{transaction.date.split("-").reverse().join("/")}</td>
                            <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                              {overdue?<span className="text-expense">Atrasado</span>:statusLabels[transaction.status]}
                              {!transfer && transaction.due_date && <span className="block text-xs">Venc. {transaction.due_date.split("-").reverse().join("/")}</span>}
                              {!transfer && transaction.settled_date && <span className="block text-xs">Efetivo {transaction.settled_date.split("-").reverse().join("/")}</span>}
                            </td>
                            <td className="px-3 py-3 text-muted-foreground">
                              <span className="inline-flex items-center gap-2">
                                {category && <CategoryIcon category={category} />}
                                {category?.name ?? (transfer ? "—" : "Sem categoria")}
                              </span>
                            </td>
                            <td className="px-3 py-3 text-muted-foreground">
                              {accountMap.get(transaction.account_id ?? "") ?? cardMap.get(transaction.card_id ?? "") ?? "Sem conta"}
                              {transfer && <span className="block">→ {accountMap.get(transaction.destination_account_id ?? "")}</span>}
                            </td>
                            <td className={`whitespace-nowrap px-5 py-3 text-right font-medium tabular-nums ${transfer || transaction.kind === "card_payment" ? "text-lavender" : incoming || movement < 0n ? "text-income" : "text-expense"}`}>
                              {transfer ? "" : incoming || movement < 0n ? "+" : "−"} {formatCents(movement < 0n ? -movement : movement)}
                            </td>
                            {tab === "transactions" && !creditMovement && !transaction.installment_plan_id && !transaction.recurring_occurrence_id && (
                              <td className="px-3 py-2">
                                <div className="flex justify-end">
                                  <Button variant="ghost" size="sm" aria-label={`Editar ${transaction.description}`} onClick={() => { setEntryDraft({ entry: transaction, mode: "edit" }); setTransactionOpen(true); }}>Editar</Button>
                                  <Button variant="ghost" size="sm" aria-label={`Duplicar ${transaction.description}`} onClick={() => { setEntryDraft({ entry: transaction, mode: "duplicate" }); setTransactionOpen(true); }}>Duplicar</Button>
                                  <Button variant="ghost" size="sm" aria-label={`Excluir ${transaction.description}`} onClick={() => removeTransaction(transaction)}>Excluir</Button>
                                </div>
                              </td>
                            )}
                            {tab === "transactions" && (transaction.installment_plan_id||transaction.recurring_occurrence_id) && <td />}
                          </tr>
                        );
                        })}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!(tab === "overview" ? transactions.length : coreVisible.length) && (
                  <p className="px-5 py-6 text-sm text-muted-foreground">
                    {tab === "transactions" && invoicesInPeriod.length ? "Os lançamentos de cartão estão nas faturas abaixo." :
                      transactions.length ? "Nenhuma transação corresponde aos filtros." : "Nenhuma transação neste período."}
                  </p>
                )}
              </Card>
              {tab === "transactions" && invoicesInPeriod.length > 0 && (
                <section className="space-y-3" aria-label="Faturas de cartão">
                  <h2 className="font-semibold">Faturas de cartão</h2>
                  {invoicesInPeriod.map((invoice) => {
                    const activity=invoiceActivity.get(invoice.id);
                    const matching=visible.filter((item)=>item.invoice_id===invoice.id);
                    const subtotal=matching.filter((item)=>item.entry_source==="card_purchase"||item.entry_source==="card_forecast")
                      .reduce((sum,item)=>sum+cents(item.amount),0n);
                    const expanded=expandedInvoices[invoice.id]??!unconstrained;
                    return (
                    <Card key={invoice.id} className="rounded-2xl border-border">
                      <details open={expanded} onToggle={(event) => {
                        const expanded = event.currentTarget.open;
                        setExpandedInvoices((previous) => previous[invoice.id] === expanded ? previous : { ...previous, [invoice.id]: expanded });
                      }}>
                        <summary className="cursor-pointer px-5 py-4 text-sm font-medium">
                          <span>{cardMap.get(invoice.card_id)} · {cycleLabel(invoice.cycle_month)} · {invoiceStatus[invoice.status]}</span>
                          <span className="mt-1 block text-xs text-muted-foreground">Vence {shortDate(invoice.due_on)} · Total {formatCents(cents(invoice.payments)+cents(invoice.remaining))}
                            {" · "}Pago {money(invoice.payments)} · Restante {money(invoice.remaining)} · {activity?.item_count??0} lançamento(s)</span>
                          {activity&&cents(activity.projected)>0n&&<span className="block text-xs text-lavender">Previsto adicional {money(activity.projected)}</span>}
                          {!unconstrained&&<span className="block text-xs text-muted-foreground">Subtotal das compras no filtro {formatCents(subtotal)}</span>}
                        </summary>
                        {expanded && (
                          <div className="border-t border-border p-5">
                            <InvoiceDetails invoice={invoice} accounts={accounts} categories={categories} revision={revision} onAction={setCreditAction}
                              activity={activity} matchingIds={unconstrained?undefined:new Set(matching.map((item)=>item.id))} />
                          </div>
                        )}
                      </details>
                    </Card>
                    );
                  })}
                </section>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
