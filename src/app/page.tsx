"use client";

import {
  ArrowDownLeft,
  ArrowUpRight,
  CreditCard as CardIcon,
  ChartNoAxesCombined,
  Target,
  ChartPie,
  LineChart,
  LayoutGrid,
  List,
  Plus,
  Tag,
  Wallet,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Fragment, Suspense, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ApplicationSidebar, PageHeader } from "@/components/AppChrome";
import { Review, Adjust } from "@/components/FinanceReview";
import MobileNavigation from "@/components/MobileNavigation";
import { dueAlert, daysUntil, type Alert } from "@/lib/alerts";
import NotificationCenter from "@/components/NotificationCenter";
import GlobalSearch from "@/components/GlobalSearch";
import { AppearanceMenu } from "@/components/AppearanceMenu";
import { FinancialSummaryCard, FinancialValue, MonthSelector } from "@/components/FinancialPresentation";
import { EmptyState, LoadingSkeleton, Notice, StatusBadge } from "@/components/ui/feedback";
import { useConfirmation } from "@/components/ui/confirm-dialog";
import { appName } from "@/lib/appearance";
import { Card } from "@/components/ui/card";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import { TransactionFilters } from "@/components/TransactionFilters";
import { FinanceSelect } from "@/components/FinanceSelect";
import CategoryManager, { CategoryIcon, type CategoryWrite } from "@/components/CategoryManager";
import NewAccountDialog, { type AccountWrite } from "@/components/NewAccountDialog";
import NewTransactionDialog from "@/components/NewTransactionDialog";
import CreditActionDialog, { type CreditAction } from "@/components/CreditActionDialog";
import CreditWorkspace, { cycleLabel, InvoiceDetails } from "@/components/CreditWorkspace";
import InstallmentDialog, { type InstallmentAction } from "@/components/InstallmentDialog";
import InstallmentWorkspace from "@/components/InstallmentWorkspace";
import BudgetsWorkspace from "@/components/BudgetsWorkspace";
import {
  budgetAlertText,
  budgetMetrics,
  budgetPlanning,
  budgetReserves,
  budgetTransactionUrl,
  type BudgetAlert,
  type BudgetEntry,
  type BudgetMonth,
} from "@/lib/budgets";
import FinanceOverview, { type Recent } from "@/components/FinanceOverview";
import ReportsWorkspace from "@/components/ReportsWorkspace";
import { defaultReportFilters, reportTransactionsUrl, type DateRange, type ReportFilters } from "@/lib/reports";
import FinancialGoalsWorkspace from "@/components/FinancialGoalsWorkspace";
import {
  financialGoalError,
  goalAccountTotals,
  goalFundingSeries,
  goalMetrics,
  groupGoalEvents,
  type Goal,
  type GoalAvailability,
  type GoalEvent,
  type GoalFunding,
  type GoalSeries,
} from "@/lib/financial-goals";
import InvestmentWorkspace from "@/components/InvestmentWorkspace";
import {
  investmentMetrics,
  investmentLabels,
  type InvestmentHistory,
  type InvestmentMonth,
  type Position,
  type ScopeBalance,
  type Valuation,
} from "@/lib/investments";
import GlobalEntryDialog, { type EntryPreset } from "@/components/GlobalEntryDialog";
import RecurrenceDialog, { type RecurrenceAction } from "@/components/RecurrenceDialog";
import RecurrenceWorkspace from "@/components/RecurrenceWorkspace";
import { loadRecurrences, occurrenceUrl } from "@/lib/recurrences";
import { loadInstallments, planUrl } from "@/lib/installments";
import { invoiceStatus, loadCreditData, readPages, money, shortDate, type CreditCard } from "@/lib/credit";
import { iso, MESES } from "@/lib/format";
import { cents, formatCents } from "@/lib/money";
import { supabase } from "@/lib/supabase";
import { personal, defaults, initials, type Template } from "@/lib/personal";
import { Eye, EyeOff } from "lucide-react";
import {
  accountTypes,
  statusLabels,
  type Account,
  type AccountBalance,
  type Category,
  type Kind,
  type Transaction,
  type TransactionWrite,
} from "@/lib/types";

const tabs = [
  { id: "overview", label: "Visão geral", icon: LayoutGrid },
  { id: "transactions", label: "Transações", icon: List },
  { id: "accounts", label: "Contas", icon: Wallet },
  { id: "cards", label: "Cartões", icon: CardIcon },
  { id: "investments", label: "Investimentos", icon: ChartNoAxesCombined },
  { id: "goals", label: "Metas financeiras", icon: Target },
  { id: "budgets", label: "Orçamentos", icon: ChartPie },
  { id: "reports", label: "Relatórios", icon: LineChart },
  { id: "categories", label: "Categorias", icon: Tag },
] as const;

type Tab = (typeof tabs)[number]["id"];

async function loadFinancialGoals(today: string, details: boolean) {
  const [goals, events, availability, funding, expenses, links] = await Promise.all([
    readPages<Goal>((from, to) =>
      supabase
        .from("financial_goals")
        .select(
          "id,name,description,kind,target::text,starts_on,deadline,plan_mode,plan_value::text,priority,color,icon,account_id,emergency_cost::text,emergency_months,status",
        )
        .order("id")
        .range(from, to),
    ),
    readPages<GoalEvent>((from, to) =>
      supabase
        .from("financial_goal_events")
        .select(
          "sequence,goal_id,account_id,transfer_id,expense_id,purchase_id,related_goal_id,kind,delta::text,happened_on",
        )
        .order("sequence")
        .range(from, to),
    ),
    readPages<GoalAvailability>((from, to) =>
      supabase.rpc("financial_goal_availability", { p_today: today }).order("account_id").range(from, to),
    ),
    details
      ? readPages<GoalFunding>((from, to) =>
          supabase
            .rpc("financial_goal_funding", { p_today: today })
            .order("date", { ascending: false })
            .order("id")
            .range(from, to),
        )
      : [],
    details
      ? readPages<GoalFunding>((from, to) =>
          supabase
            .rpc("financial_goal_expenses", { p_today: today })
            .order("date", { ascending: false })
            .order("id")
            .range(from, to),
        )
      : [],
    readPages<GoalSeries>((from, to) =>
      supabase
        .from("financial_goal_series")
        .select("goal_id,rule_id,amount::text")
        .order("goal_id")
        .order("rule_id")
        .range(from, to),
    ),
  ]);
  return { goals, events, availability, funding, expenses, links };
}

async function loadTransactions(start: string, end: string) {
  const rows: Transaction[] = [];
  const batchSize = 500;
  for (let offset = 0; ; offset += batchSize) {
    const { data, error } = await supabase
      .from("financial_entries")
      .select(
        "id,description,amount,kind,date,due_date,settled_date,status,category_id,account_id,destination_account_id,card_id,invoice_id,entry_source,installment_plan_id,recurring_occurrence_id,notes,payment_method,investment_nature,source_position_id,destination_position_id,fee,transfer_version,redemption_return",
      )
      .gte("date", start)
      .lte("date", end)
      .order("date", { ascending: false })
      .order("id")
      .order("entry_source")
      .range(offset, offset + batchSize - 1);
    if (error) return { error, data: null };
    rows.push(...data);
    if (data.length < batchSize) return { error: null, data: rows };
  }
}

export default function Dashboard() {
  return (
    <Suspense>
      <FinanceDashboard />
    </Suspense>
  );
}

function FinanceDashboard() {
  const router = useRouter();
  const confirm = useConfirmation();
  const [collapsed, setCollapsed] = useState(false);
  const searchParams = useSearchParams();
  const oldTab = searchParams.get("aba");
  const oldView =
    oldTab === "installments" || oldTab === "parcelamentos"
      ? "installments"
      : oldTab === "recurring" || oldTab === "recorrencias"
        ? "recurring"
        : null;
  const tab = oldView ? "transactions" : (tabs.find(({ id }) => id === oldTab)?.id ?? "overview");
  const transactionView = oldView ?? searchParams.get("visao") ?? "all";
  const allTransactions = tab === "transactions" && !["recurring", "installments"].includes(transactionView);
  const selectedPlanId = searchParams.get("compra");
  function setTab(next: Tab) {
    window.history.pushState(null, "", "/?aba=" + next + "&mes=" + start.slice(0, 7));
  }
  function setTransactionView(view: string) {
    window.history.pushState(null, "", "/?aba=transactions&mes=" + start.slice(0, 7) + "&visao=" + view);
  }
  useEffect(() => {
    if (oldView)
      router.replace(
        oldView === "installments" && selectedPlanId ? planUrl(selectedPlanId) : `/?aba=transactions&visao=${oldView}`,
      );
  }, [oldView, selectedPlanId, router]);
  const [user, setUser] = useState<{ email: string; name: string; id: string } | null>(null);
  const [period, setPeriod] = useState(() => {
    const requested = searchParams.get("mes");
    return requested && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? new Date(requested + "-01T12:00:00") : new Date();
  });
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [obligations, setObligations] = useState({ card_debt: "0", card_credit: "0", other_debt: "0" });
  const [positions, setPositions] = useState<Position[]>([]);
  const [investments, setInvestments] = useState<{
    months: InvestmentMonth[];
    scopes: ScopeBalance[];
    valuations: Valuation[];
    history: InvestmentHistory[];
  }>({
    months: [],
    scopes: [],
    valuations: [],
    history: [],
  });
  const [goalData, setGoalData] = useState<{
    goals: Goal[];
    events: GoalEvent[];
    availability: GoalAvailability[];
    funding: GoalFunding[];
    expenses: GoalFunding[];
    links: GoalSeries[];
  }>({
    goals: [],
    events: [],
    availability: [],
    funding: [],
    expenses: [],
    links: [],
  });
  const showInvestments = tab === "investments";
  const showGoals = tab === "goals";
  const showHome = tab === "overview";
  const needsEntries = tab === "transactions" || showInvestments;
  const loadBudget = tab === "budgets" || showHome;
  const [budget, setBudget] = useState<BudgetMonth>();
  const [currentInvestment, updateInvestment] = useState<InvestmentMonth>();
  const [currentBudget, updateBudget] = useState<BudgetMonth>();
  const [budgetNotice, setBudgetNotice] = useState("");
  const budgetCheck = useRef(0);
  const [balances, setBalances] = useState<AccountBalance[]>([]);
  const [todayBalances, setTodayBalances] = useState<AccountBalance[]>([]);
  const [creditData, setCreditData] = useState<Awaited<ReturnType<typeof loadCreditData>>>();
  const [installmentData, setInstallmentData] = useState<Awaited<ReturnType<typeof loadInstallments>>>();
  const [installmentAction, setInstallmentAction] = useState<InstallmentAction>();
  const [globalPreset, setGlobalPreset] = useState<EntryPreset>();
  const [favorites, setFavorites] = useState<Template[]>([]);
  const [prefs, setPreferences] = useState(defaults);
  const [selection, setSelectedTransactions] = useState<string[]>([]);
  const [review, setReview] = useState<Transaction[]>(),
    [adjust, setAdjustment] = useState<Account>();
  function saved() {
    setReview(undefined);
    setAdjustment(undefined);
    setSelectedTransactions([]);
    setRevision((v) => v + 1);
    setFeedback("Operação registrada.");
    setActionError("");
  }
  async function saveFavorite(transaction: Transaction) {
    const item: Template = {
      id: crypto.randomUUID(),
      rank: favorites.length,
      name: transaction.description.slice(0, 60),
      description: transaction.description,
      kind: transaction.kind as Kind,
      amount: transaction.amount,
      account_id: transaction.account_id,
      card_id: transaction.card_id,
      category_id: transaction.category_id,
      method: transaction.card_id ? null : transaction.payment_method,
      icon: null,
      color: null,
    };
    const { error } = await supabase.from("prumo_templates").insert(item);
    if (error) return setActionError("Não foi possível salvar o modelo.");
    setFavorites((current) => [...current, item]);
    setFeedback("Modelo salvo.");
  }
  async function purchaseAction(id: string, favorite = false) {
    const { data, error } = await supabase
      .from("financial_entries")
      .select("*")
      .eq("entry_source", "card_purchase")
      .eq("id", id)
      .single<Transaction>();
    if (error) return setActionError("Compra indisponível. Atualize a fatura.");
    if (favorite) await saveFavorite(data);
    else duplicate(data);
  }
  function duplicate(t: Transaction) {
    if (t.kind === "card_payment") return;
    setGlobalPreset({
      duplicate: true,
      sourcePosition: t.source_position_id ?? undefined,
      destinationPosition: t.destination_position_id ?? undefined,
      fee: t.fee ?? undefined,
      realizedReturn: t.redemption_return ?? undefined,
      kind: t.kind,
      description: t.description,
      amount: t.amount,
      categoryId: t.category_id ?? undefined,
      sourceId: t.account_id ?? undefined,
      destinationId: t.destination_account_id ?? undefined,
      cardId: t.card_id ?? undefined,
      paymentMethod: t.payment_method ?? undefined,
      notes: t.notes,
      investmentReturn: t.investment_nature === "investment_return",
    });
  }
  function pay(t: Transaction) {
    if (t.recurring_occurrence_id) {
      const occurrence = recurring?.occurrences.find((o) => o.id === t.recurring_occurrence_id),
        series = recurring?.series.find((s) => s.id === occurrence?.rule_id);
      if (series && occurrence) return setRecurrenceAction({ type: "post", series, occurrence });
    } else if (t.installment_plan_id) {
      const plan = installmentData?.plans.find((p) => p.id === t.installment_plan_id),
        part = installmentData?.parts.find((p) => p.transaction_id === t.id);
      if (plan && part) return setInstallmentAction({ type: "pay", plan, parts: [part] });
    } else return setReview([t]);
    setActionError("Atualize a lista para confirmar esta movimentação.");
  }
  const [bulkCategory, setBulkCategory] = useState("none");
  const [notificationEntries, setNotificationEntries] = useState<Transaction[]>([]);
  const [recurrenceAction, setRecurrenceAction] = useState<RecurrenceAction>();
  const [recurring, setRecurring] = useState<Awaited<ReturnType<typeof loadRecurrences>>>();
  const [extendedHorizon, setExtendedHorizon] = useState("");
  const [feedback, setFeedback] = useState("");
  const [sort, setSort] = useState(searchParams.get("ordem") ?? "newest");
  const [creditAction, setCreditAction] = useState<CreditAction>();
  const [expandedInvoices, setExpandedInvoices] = useState<Record<string, boolean>>({});
  const [loaded, setLoaded] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") setRevision((n) => n + 1);
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [transactionOpen, setTransactionOpen] = useState(false);
  const [entryDraft, setEntryDraft] = useState<{ entry: Transaction; mode: "edit" | "duplicate" }>();
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountDraft, setAccountDraft] = useState<Account>();
  const [filter, setFilter] = useState(searchParams.get("tipo") ?? "all");
  const [categoryFilter, setCategoryFilter] = useState(
    allTransactions ? (searchParams.get("categoria") ?? "all") : "all",
  );
  const [subCategoryFilter, setSubCategoryFilter] = useState(searchParams.get("subcategoria") ?? "all");
  const [accountFilter, setAccountFilter] = useState(allTransactions ? (searchParams.get("conta") ?? "all") : "all");
  const [cardFilter, setCardFilter] = useState(allTransactions ? (searchParams.get("cartao") ?? "all") : "all");
  const [timingFilter, setTimingFilter] = useState(searchParams.get("momento") ?? "all");
  const [drillCutOff, setDrillCutOff] = useState(searchParams.get("corte") ?? "");
  const [statusFilter, setStatusFilter] = useState(searchParams.get("status") ?? "all");
  const [from, setFrom] = useState(searchParams.get("de") ?? "");
  const [to, setTo] = useState(searchParams.get("ate") ?? "");
  const [query, setQuery] = useState("");

  useEffect(() => {
    setSelectedTransactions([]);
  }, [
    filter,
    categoryFilter,
    subCategoryFilter,
    accountFilter,
    cardFilter,
    timingFilter,
    statusFilter,
    from,
    to,
    query,
    tab,
    transactionView,
    period,
  ]);
  useEffect(() => {
    if (!allTransactions) return;
    const url = new URL(location.href);
    const params = {
      tipo: filter,
      categoria: categoryFilter,
      subcategoria: subCategoryFilter,
      conta: accountFilter,
      cartao: cardFilter,
      status: statusFilter,
      momento: timingFilter,
      de: from,
      ate: to,
      corte: drillCutOff,
      ordem: sort,
    };
    for (const [key, value] of Object.entries(params)) {
      if (!value || value === "all" || value === "newest") url.searchParams.delete(key);
      else url.searchParams.set(key, value);
    }
    if (url.href !== location.href) history.replaceState(null, "", url);
  }, [
    allTransactions,
    filter,
    categoryFilter,
    subCategoryFilter,
    accountFilter,
    cardFilter,
    statusFilter,
    timingFilter,
    from,
    to,
    drillCutOff,
    sort,
  ]);
  const year = period.getFullYear();
  const month = period.getMonth();
  const start = iso(year, month);
  const end = iso(year, month, new Date(year, month + 1, 0).getDate());
  const now = new Date(new Intl.DateTimeFormat("sv-SE", { timeZone: prefs.zone }).format(new Date()) + "T12:00:00");
  const today = iso(now.getFullYear(), now.getMonth(), now.getDate());
  const validRange = !from || !to || from <= to;
  const customRange = tab === "transactions" && validRange && Boolean(from && to);
  const queryStart = customRange ? from : start;
  const queryEnd = customRange ? to : end;
  const asOf = today < end ? today : end;
  const defaultHorizon = iso(
    now.getFullYear() + 1,
    now.getMonth(),
    new Date(now.getFullYear() + 1, now.getMonth() + 1, 0).getDate(),
  );
  const maxHorizon = iso(
    now.getFullYear() + 5,
    now.getMonth(),
    Math.min(now.getDate(), new Date(now.getFullYear() + 5, now.getMonth() + 1, 0).getDate()),
  );
  const requestedHorizon = [defaultHorizon, extendedHorizon, queryEnd].sort().at(-1)!;
  const horizon = requestedHorizon < maxHorizon ? requestedHorizon : maxHorizon;
  const loadKey = `${start}:${queryStart}:${queryEnd}:${asOf}:${horizon}:${revision}:${showInvestments}:${showGoals}:${loadBudget}:${showHome}:${needsEntries}`;

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      if (data.session) {
        const u = data.session.user;
        try {
          const data = await personal(false);
          if (!active) return;
          if (!new URLSearchParams(location.search).has("mes"))
            setPeriod(
              new Date(
                new Intl.DateTimeFormat("sv-SE", { timeZone: data.preferences.zone }).format(new Date()) + "T12:00:00",
              ),
            );
          setPreferences(data.preferences);
          setFavorites(data.templates);
        } catch {
          document.documentElement.classList.add("privacy-mode");
          setPreferences({ ...defaults, privacy: true });
          setActionError("Preferências indisponíveis. Verifique as migrations.");
        }
        if (active)
          setUser({
            id: u.id,
            email: u.email ?? "",
            name: String(u.user_metadata.display_name || u.user_metadata.full_name || u.email || ""),
          });
      } else router.replace("/login");
    });
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") router.replace("/login");
      else if (user && session && session.user.id !== user.id) location.reload();
    });
    return () => data.subscription.unsubscribe();
  }, [router, user]);
  const requestedMonth = searchParams.get("mes");
  useEffect(() => {
    if (requestedMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth))
      setPeriod(new Date(requestedMonth + "-01T12:00:00"));
  }, [requestedMonth]);
  function chooseMonth(date: Date) {
    const url = new URL(location.href);
    url.searchParams.set("mes", iso(date.getFullYear(), date.getMonth()).slice(0, 7));
    history.replaceState(null, "", url);
    setPeriod(date);
  }

  useEffect(() => {
    if (!user || loaded !== loadKey) return;
    let active = true;
    const cutoff = new Date(`${today}T12:00:00`);
    cutoff.setDate(cutoff.getDate() + prefs.days);
    const endDate = iso(cutoff.getFullYear(), cutoff.getMonth(), cutoff.getDate());
    void readPages<(typeof notificationEntries)[number]>((from, to) =>
      supabase
        .from("financial_entries")
        .select(
          "id,description,amount,kind,date,due_date,settled_date,status,category_id,account_id,destination_account_id,card_id,invoice_id,entry_source,installment_plan_id,recurring_occurrence_id,notes,payment_method,investment_nature,source_position_id,destination_position_id,fee,transfer_version,redemption_return",
        )
        .eq("status", "pending")
        .eq("entry_source", "core")
        .in("kind", ["income", "expense"])
        .lte("due_date", endDate)
        .order("due_date")
        .order("id")
        .range(from, to),
    )
      .then((rows) => {
        if (active) setNotificationEntries(rows);
      })
      .catch(() => {
        if (active) setActionError("Falha ao consultar vencimentos.");
      });
    return () => {
      active = false;
    };
  }, [user, today, revision, prefs.days, loaded, loadKey]);

  useEffect(() => {
    if (!user) return;
    let active = true;

    async function load() {
      const recurrenceResult = await loadRecurrences(horizon).catch(() => null);
      if (!active) return;
      const [
        categoryResult,
        accountResult,
        transactionResult,
        balanceResult,
        creditResult,
        installmentResult,
        actualResult,
        recentResult,
        positionResult,
        monthlyResult,
        scopeResult,
        valuationResult,
        historyResult,
        goalResult,
        obligationResult,
        budgetResult,
        alertBudget,
        alertInvestment,
      ] = await Promise.all([
        supabase.from("categories").select("id,name,kind,color,icon,parent_id,archived_at").order("name"),
        supabase
          .from("accounts")
          .select(
            "id,name,type,initial_balance,include_available,include_net_worth,archived_at,institution,initial_on,color,icon,notes,liquidity,restricted,investment_mode",
          )
          .order("created_at"),
        needsEntries ? loadTransactions(queryStart, queryEnd) : { error: null, data: [] as Transaction[] },
        supabase.rpc("finance_balances", { p_as_of: asOf, p_horizon: end }),
        loadCreditData().catch(() => null),
        loadInstallments().catch(() => null),
        asOf !== today ? supabase.rpc("finance_balances", { p_as_of: today, p_horizon: today }) : null,
        showHome && !prefs.hidden.includes("recent")
          ? supabase
              .from("financial_entries")
              .select(
                "id,entry_source,description,date,amount,kind,status,account_id,destination_account_id,card_id,category_id,investment_nature",
              )
              .lte("date", asOf)
              .order("date", { ascending: false })
              .order("id")
              .order("entry_source")
              .limit(6)
          : null,
        readPages<Position>((from, to) =>
          supabase.from("investment_positions").select("*").order("name").order("id").range(from, to),
        ).catch(() => null),
        supabase.rpc("investment_monthly", { p_month: start, p_as_of: asOf }),
        showInvestments
          ? readPages<ScopeBalance>((from, to) =>
              supabase
                .rpc("finance_scope_balances", { p_as_of: asOf, p_horizon: end })
                .order("account_id")
                .order("position_id")
                .range(from, to),
            ).catch(() => null)
          : [],
        showInvestments
          ? readPages<Valuation>((from, to) =>
              supabase
                .from("investment_valuations")
                .select("id,account_id,position_id,valued_on,value,previous_value,kind,notes")
                .lte("valued_on", asOf)
                .order("valued_on", { ascending: false })
                .order("created_at", { ascending: false })
                .order("id")
                .range(from, to),
            ).catch(() => null)
          : [],
        showInvestments ? supabase.rpc("investment_history", { p_end: asOf }) : null,
        loadFinancialGoals(today, showGoals).catch(() => null),
        supabase
          .rpc("finance_recognized_obligations", { p_today: today })
          .single<{ card_debt: string; card_credit: string; other_debt: string }>(),
        loadBudget ? supabase.rpc("budget_month", { p_month: start, p_as_of: asOf }) : null,
        !loadBudget || today.slice(0, 7) !== start.slice(0, 7)
          ? supabase.rpc("budget_month", { p_month: today.slice(0, 7) + "-01", p_as_of: today })
          : null,
        today.slice(0, 7) !== start.slice(0, 7)
          ? supabase.rpc("investment_monthly", { p_month: today.slice(0, 7) + "-01", p_as_of: today })
          : null,
      ]);
      if (!active) return;
      if (
        categoryResult.error ||
        accountResult.error ||
        transactionResult.error ||
        balanceResult.error ||
        !creditResult ||
        !installmentResult ||
        !recurrenceResult ||
        actualResult?.error ||
        recentResult?.error ||
        !positionResult ||
        monthlyResult.error ||
        !scopeResult ||
        !valuationResult ||
        historyResult?.error ||
        obligationResult.error ||
        !goalResult ||
        budgetResult?.error
      ) {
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
        setRecent(recentResult?.data ?? []);
        setPositions(positionResult);
        setGoalData(goalResult);
        setBudget(budgetResult?.data ?? undefined);
        updateBudget(alertBudget ? alertBudget.data : budgetResult?.data);
        if (alertBudget?.error) setActionError("Orçamentos indisponíveis para alertas.");
        setObligations(obligationResult.data);
        updateInvestment(
          ((alertInvestment ?? monthlyResult).data ?? []).find(
            (row: InvestmentMonth) => row.month === today.slice(0, 7) + "-01",
          ),
        );
        setInvestments({
          months: monthlyResult.data,
          scopes: scopeResult,
          valuations: valuationResult,
          history: historyResult?.data ?? [],
        });
      }
      setLoaded(loadKey);
    }

    void load();
    return () => {
      active = false;
    };
  }, [
    user,
    queryStart,
    queryEnd,
    asOf,
    start,
    end,
    today,
    horizon,
    loadKey,
    showInvestments,
    showGoals,
    loadBudget,
    showHome,
    needsEntries,
    prefs.hidden,
  ]);

  async function saveTransaction(entry: TransactionWrite, newEntry = false) {
    let savedId: string | undefined;
    const editing = !newEntry && entryDraft?.mode === "edit" ? entryDraft.entry : undefined;
    if (entry.kind === "transfer") {
      const { error } = entry.goal_allocations
        ? await supabase.rpc("financial_goal_transfer", {
            p_id: entry.request_id,
            p_source: entry.source_account_id,
            p_destination: entry.destination_account_id,
            p_amount: entry.amount,
            p_date: entry.date,
            p_description: entry.description,
            p_notes: entry.notes,
            p_destination_position: entry.destination_position_id,
            p_allocations: entry.goal_allocations,
          })
        : await supabase.rpc("finance_save_transfer", {
            p_id: editing?.id ?? entry.request_id,
            p_edit: Boolean(editing),
            p_source: entry.source_account_id,
            p_destination: entry.destination_account_id,
            p_amount: entry.amount,
            p_date: entry.date,
            p_description: entry.description,
            p_notes: entry.notes,
            p_planned: entry.planned,
            p_fee: entry.fee,
            p_source_position: entry.source_position_id,
            p_destination_position: entry.destination_position_id,
            p_expected_version: editing?.transfer_version ?? null,
            p_realized_return: entry.redemption_return,
          });
      if (error) throw error;
    } else {
      const { request_id, investment_return, ...payload } = entry;
      const { error, data } = investment_return
        ? await supabase.rpc("investment_save_return", {
            p_id: editing?.id ?? request_id,
            p_description: payload.description,
            p_amount: payload.amount,
            p_date: payload.date,
            p_due: payload.due_date,
            p_settled: payload.settled_date,
            p_status: payload.status,
            p_account: payload.account_id,
            p_category: payload.category_id,
            p_notes: payload.notes,
            p_edit: Boolean(editing),
          })
        : editing
          ? await supabase.from("transactions").update(payload).eq("id", editing.id).select("id").single()
          : newEntry
            ? await supabase
                .from("transactions")
                .insert({ ...payload, client_request: request_id })
                .select("id")
                .single()
            : await supabase.from("transactions").insert(payload);
      if (error) throw error;
      savedId = typeof data === "string" ? data : data?.id;
    }
    const [newYear, newMonth] = entry.date.split("-").map(Number);
    if (!customRange) chooseMonth(new Date(newYear, newMonth - 1, 1));
    if (!newEntry) {
      setRevision((value) => value + 1);
      setFeedback("Lançamento salvo.");
      setActionError("");
    }
    setTransactionOpen(false);
    return savedId;
  }

  async function saveAccount(values: AccountWrite) {
    const { error } = accountDraft
      ? await supabase.from("accounts").update(values).eq("id", accountDraft.id).select("id").single()
      : await supabase.from("accounts").insert(values);
    if (error) throw error;
    setRevision((value) => value + 1);
    setFeedback("Conta salva.");
    setActionError("");
    setAccountOpen(false);
  }

  async function saveCategory(values: CategoryWrite, id?: string) {
    const { error } = id
      ? await supabase.from("categories").update(values).eq("id", id).select("id").single()
      : await supabase.from("categories").insert(values);
    if (error) throw error;
    setRevision((value) => value + 1);
  }

  async function applyBulkCategory() {
    if (!selectedTransactions.length) return;
    const { data, error } = await supabase.rpc("finance_bulk_category", {
      p_ids: selectedTransactions,
      p_category: bulkCategory === "none" ? null : bulkCategory,
    });
    if (error) {
      setActionError(error.message);
      return;
    }
    setSelectedTransactions([]);
    setFeedback(`${data} lançamento(s) atualizado(s).`);
    setActionError("");
    setRevision((value) => value + 1);
  }

  async function applyBulkDelete() {
    if (
      !selectedTransactions.length ||
      !(await confirm({
        title: `Excluir ${selectedTransactions.length} lançamento(s)?`,
        description: "A operação só inclui os lançamentos bancários simples selecionados.",
        destructive: true,
        label: "Excluir selecionados",
      }))
    )
      return;
    const { data, error } = await supabase.rpc("finance_bulk_delete", { p_ids: selectedTransactions });
    if (error) {
      setActionError(error.message);
      return;
    }
    setSelectedTransactions([]);
    setFeedback(`${data} lançamento(s) excluído(s).`);
    setActionError("");
    setRevision((value) => value + 1);
  }

  async function archive(table: "accounts" | "categories", row: Account | Category) {
    const { error } = await supabase
      .from(table)
      .update({ archived_at: row.archived_at ? null : new Date().toISOString() })
      .eq("id", row.id)
      .select("id")
      .single();
    setActionError(error ? "Não foi possível atualizar o arquivamento." : "");
    if (!error) setRevision((value) => value + 1);
  }

  async function archiveCreditCard(card: CreditCard) {
    const { error } = await supabase
      .from("credit_cards")
      .update({ archived_at: card.archived_at ? null : new Date().toISOString() })
      .eq("id", card.id)
      .select("id")
      .single();
    setActionError(error ? "Não foi possível atualizar o cartão." : "");
    if (!error) setRevision((value) => value + 1);
  }

  async function removeTransaction(transaction: Transaction) {
    const transfer = transaction.kind === "transfer";
    if (
      !(await confirm({
        title: transfer ? "Cancelar transferência?" : "Excluir lançamento?",
        description: transaction.description,
        destructive: true,
        label: transfer ? "Cancelar transferência" : "Excluir",
      }))
    )
      return;
    const { error } =
      transaction.kind === "transfer"
        ? await supabase.rpc("finance_cancel_transfer", {
            p_id: transaction.id,
            p_expected_version: transaction.transfer_version,
          })
        : await supabase.from("transactions").delete().eq("id", transaction.id).select("id").single();
    setActionError(error ? financialGoalError(error) : "");
    if (!error) {
      setFeedback(transfer ? "Transferência cancelada." : "Lançamento excluído.");
      setRevision((value) => value + 1);
    }
  }

  function manageInvestment(transaction: Transaction) {
    if (transaction.recurring_occurrence_id) {
      window.history.pushState(null, "", occurrenceUrl(transaction.recurring_occurrence_id));
      return;
    }
    setEntryDraft({ entry: transaction, mode: "edit" });
    setTransactionOpen(true);
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) setActionError("Não foi possível sair. Tente novamente.");
    else router.replace("/login");
  }

  const record = searchParams.get("registro");
  useEffect(() => {
    if (!record || loaded !== loadKey) return;
    const handle = requestAnimationFrame(() => {
      const row = document.getElementById("entry-" + record);
      if (row) {
        row.focus();
        row.scrollIntoView({ block: "center" });
      } else setActionError("Registro indisponível neste período ou filtro.");
    });
    return () => cancelAnimationFrame(handle);
  }, [record, loaded, loadKey]);
  const field =
    tab === "goals"
      ? "meta"
      : tab === "budgets" || tab === "categories"
        ? "categoria"
        : tab === "investments"
          ? "posicao"
          : transactionView === "recurring"
            ? "serie"
            : null;
  const targetId = field && searchParams.get(field);
  useEffect(() => {
    if (!targetId || loaded !== loadKey) return;
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(field + "-" + targetId);
      if (!el) return setActionError("Registro indisponível nesta visualização.");
      const details = el.closest("details");
      if (details) details.open = true;
      el.focus();
      el.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [field, targetId, loaded, loadKey]);
  const requestedAccount = tab === "accounts" ? searchParams.get("conta") : null;
  useEffect(() => {
    if (!requestedAccount || loaded !== loadKey) return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(`finance-account-${requestedAccount}`);
      target?.scrollIntoView({ block: "center" });
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [requestedAccount, loaded, loadKey]);

  if (!user)
    return (
      <main className="mx-auto max-w-6xl p-6">
        <LoadingSkeleton label={`Carregando ${appName}`} />
      </main>
    );

  const categoryMap = new Map(categories.map((category) => [category.id, category]));
  const accountMap = new Map(accounts.map((account) => [account.id, account.name]));
  const cardMap = new Map(creditData?.cards.map((card) => [card.id, card.name]));
  const totalByKind = (kind: Kind) =>
    transactions.reduce((sum, row) => sum + (row.kind === kind ? cents(row.amount) : 0n), 0n);
  const income = totalByKind("income"),
    expenses = totalByKind("expense");
  const balance = income - expenses;
  const actualRows = transactions.filter(
    (item) =>
      ((item.status === "paid" || item.status === "received") && item.settled_date && item.settled_date <= asOf) ||
      ((item.status === "charged" || item.status === "refunded") && item.date <= asOf),
  );
  const actualTotal = (kind: Kind) =>
    actualRows.reduce((sum, item) => sum + (item.kind === kind ? cents(item.amount) : 0n), 0n);
  const actualIncome = actualTotal("income");
  const actualExpenses = actualTotal("expense");
  const balanceMap = new Map(balances.map((row) => [row.account_id, row]));
  const available = accounts.filter(
    (account) => account.include_available && !account.restricted && account.type !== "meal_voucher",
  );
  const availableTotal = available.reduce(
    (sum, account) => sum + cents(balanceMap.get(account.id)?.accumulated ?? "0"),
    0n,
  );
  const forecastTotal = available.reduce(
    (sum, account) => sum + cents(balanceMap.get(account.id)?.forecast ?? "0"),
    0n,
  );
  const netWorth = accounts
    .filter((account) => account.include_net_worth)
    .reduce((sum, account) => sum + cents(balanceMap.get(account.id)?.accumulated ?? "0"), 0n);
  const includedAccountIds = new Set(
    accounts.filter((account) => account.include_net_worth).map((account) => account.id),
  );
  const monthInvestment = investments.months.find((row) => row.month === start);
  const goalTotals = goalAccountTotals(goalData.availability);
  const goalIncome = cents(monthInvestment?.income ?? "0");
  const availabilityMap = new Map(goalData.availability.map((row) => [row.account_id, row]));
  const goalEventGroups = groupGoalEvents(goalData.events);
  const activeGoals = goalData.goals.filter((goal) => goal.status === "active" && goal.starts_on <= today);
  const activeGoalIds = new Set(activeGoals.map((goal) => goal.id));
  const goalSchedule = goalFundingSeries(
    goalData.links.filter((link) => activeGoalIds.has(link.goal_id)),
    recurring?.occurrences ?? [],
    start,
  );
  const goalProgress = goalData.goals.map((goal) => ({
    goal,
    metrics: goalMetrics(goal, goalEventGroups.get(goal.id) ?? [], start, goalIncome, today),
  }));
  const shownGoals = goalProgress
    .filter(({ goal }) => activeGoalIds.has(goal.id))
    .sort((a, b) => a.goal.priority - b.goal.priority)
    .slice(0, 3);
  const projectedGoalResources = goalData.availability.reduce((sum, row) => {
    const available = cents(balanceMap.get(row.account_id)?.forecast ?? "0") - cents(row.reserved);
    return sum + (row.eligible && available > 0n ? available : 0n);
  }, 0n);
  const totalGoalPlan = goalProgress.reduce((sum, row) => {
    const plannedFunding = goalSchedule.planned.get(row.goal.id) ?? 0n;
    return sum + (row.metrics.planned > plannedFunding ? row.metrics.planned : plannedFunding);
  }, 0n);
  const overallInvestmentPlan = monthInvestment?.goal_mode ? investmentMetrics(monthInvestment).planned : null;
  const goalPlanAlert =
    totalGoalPlan > projectedGoalResources ||
    (overallInvestmentPlan !== null && totalGoalPlan > overallInvestmentPlan) ||
    goalSchedule.overbooked > 0;
  const bankGoalAccounts = new Set(
    goalData.availability
      .filter(
        (row) =>
          row.available_for_consumption &&
          accounts.find((account) => account.id === row.account_id)?.type !== "investment",
      )
      .map((row) => row.account_id),
  );
  const wallets = new Set(accounts.filter((account) => account.type === "investment").map((account) => account.id));
  const reservesForBudget = budgetReserves(
    start,
    goalData.events,
    goalProgress,
    bankGoalAccounts,
    wallets,
    goalSchedule.planned,
  );
  const budgetSummary = budget ? budgetMetrics(budget, categories) : undefined;
  const alerts: Alert[] = notificationEntries.flatMap((row) => dueAlert(today, prefs.days, row));
  const periodKey = start.slice(0, 7);
  for (const invoice of creditData?.invoices ?? []) {
    const d = daysUntil(today, invoice.due_on),
      close = daysUntil(today, invoice.closes_on);
    const name = cardMap.get(invoice.card_id) ?? "Cartão",
      url = "/?aba=cards&cartao=" + invoice.card_id + "&ciclo=" + invoice.cycle_month;
    if (cents(invoice.remaining) <= 0n) continue;
    if (d <= prefs.days)
      alerts.push({
        id: ["due", invoice.id, invoice.due_on, Math.sign(d), invoice.remaining].join(":"),
        title: d < 0 ? "Fatura vencida" : d === 0 ? "Fatura vence hoje" : "Fatura próxima",
        detail: name + " · " + shortDate(invoice.due_on),
        group: "card",
        url,
      });
    if (close >= 0 && close <= prefs.days)
      alerts.push({
        id: "close:" + invoice.id + invoice.closes_on,
        title: "Fechamento próximo",
        detail: name + " · " + shortDate(invoice.closes_on),
        group: "card",
        url,
      });
  }
  for (const limit of creditData?.limits ?? []) {
    const card = creditData?.cards.find((c) => c.id === limit.card_id && !c.archived_at);
    if (card && cents(card.credit_limit) > 0n && cents(limit.used) * 10n >= 9n * cents(card.credit_limit))
      alerts.push({
        id: "limit:" + card.id + today.slice(0, 7),
        title: "Limite utilizado em 90% ou mais",
        detail: card.name,
        group: "card",
        url: "/?aba=cards&cartao=" + card.id,
      });
  }
  const currentSummary =
    currentBudget === budget ? budgetSummary : currentBudget ? budgetMetrics(currentBudget, categories) : undefined;
  const currentMonth = today.slice(0, 7);
  for (const row of [currentSummary?.general, ...(currentSummary?.rows ?? [])]) {
    if (!row || row.state === "normal") continue;
    const category = row.rule.category_id;
    alerts.push({
      id: ["budget", currentMonth, category, row.state, row.cap].join(":"),
      title: {
        attention: "Orçamento próximo do limite",
        reached: "Orçamento atingido",
        exceeded: "Orçamento excedido",
      }[row.state],
      detail: (categoryMap.get(category ?? "")?.name ?? "Geral") + " · " + currentMonth,
      group: "budget",
      url: "/?aba=budgets&mes=" + currentMonth + (category ? "&categoria=" + category : ""),
    });
  }
  for (const { goal, metrics } of goalProgress) {
    if (!activeGoalIds.has(goal.id) && goal.status !== "completed") continue;
    const url = "/?aba=goals&meta=" + goal.id + "&mes=" + periodKey;
    if (goal.status === "completed" || (metrics.target > 0n && metrics.reserved * 10n >= 9n * metrics.target))
      alerts.push({
        id: ["goal", goal.id, metrics.target, metrics.remaining === 0n].join(":"),
        title:
          goal.status === "completed" || metrics.remaining === 0n ? "Meta atingida" : "Meta próxima de ser alcançada",
        detail: goal.name,
        group: "goal",
        url,
      });
    if (
      goal.status === "active" &&
      goal.deadline &&
      metrics.remaining > 0n &&
      daysUntil(today, goal.deadline) >= 0 &&
      daysUntil(today, goal.deadline) <= prefs.days
    )
      alerts.push({
        id: "deadline:" + goal.id + goal.deadline,
        title: "Prazo da meta próximo",
        detail: goal.name + " · " + shortDate(goal.deadline),
        group: "goal",
        url,
      });
  }
  if (goalTotals.shortfalls)
    alerts.push({
      id: "shortfall:" + today.slice(0, 7),
      title: "Revisar reservas",
      detail: "O saldo de uma conta ficou abaixo do reservado.",
      group: "goal",
      url: "/?aba=goals",
    });
  if (
    currentInvestment?.goal_mode &&
    investmentMetrics(currentInvestment).planned > 0n &&
    investmentMetrics(currentInvestment).remaining === 0n
  )
    alerts.push({
      id: "investment:" + currentMonth,
      title: "Meta mensal de investimento concluída",
      detail: currentMonth,
      group: "goal",
      url: "/?aba=investments&mes=" + currentMonth,
    });
  const plannedInvestments = investmentMetrics(monthInvestment).planned;
  const knownInvestments =
    cents(monthInvestment?.contributions ?? "0") + cents(monthInvestment?.planned_contributions ?? "0");
  const budgetPlan = budgetPlanning(
    budgetSummary?.income ?? 0n,
    budgetSummary?.general?.cap ?? 0n,
    plannedInvestments,
    knownInvestments,
    reservesForBudget,
  );
  function showBudgetTransactions(categoryId: string | null) {
    const category = categoryId ? categoryMap.get(categoryId) : undefined;
    setFrom("");
    setTo("");
    setFilter("expense");
    setStatusFilter("all");
    setAccountFilter("all");
    setCardFilter("all");
    setTimingFilter("all");
    setDrillCutOff("");
    setQuery("");
    setCategoryFilter(category?.parent_id ?? category?.id ?? "all");
    setSubCategoryFilter(category?.parent_id ? category.id : "all");
    window.history.pushState(null, "", budgetTransactionUrl(start, category));
  }
  function reportEntries(range: DateRange, filters: ReportFilters, categoryId?: string, cutoff = today) {
    const filtered = categoryId ?? filters.category;
    const category = categoryMap.get(filtered);
    const categoryScope = filtered === "uncategorized" ? "none" : (category?.parent_id ?? category?.id ?? "all");
    setFrom(range.start);
    setTo(range.end);
    setFilter(filters.kind);
    setAccountFilter(filters.account);
    setStatusFilter(filters.status);
    setCardFilter(filters.card);
    setTimingFilter(filters.timing);
    setDrillCutOff(cutoff);
    setQuery("");
    setCategoryFilter(categoryScope);
    setSubCategoryFilter(category?.parent_id ? category.id : "all");
    const url = new URL(
      reportTransactionsUrl(range, { ...filters, category: categoryScope }, category),
      location.origin,
    );
    url.searchParams.set("corte", cutoff);
    window.history.pushState(null, "", url.pathname + url.search);
  }
  function navigateSection(destination: Tab, id?: string) {
    const key =
      destination === "reports"
        ? "relatorio"
        : destination === "cards"
          ? "cartao"
          : destination === "accounts"
            ? "conta"
            : "item";
    if (id) window.history.pushState(null, "", `/?aba=${destination}&${key}=${encodeURIComponent(id)}`);
    else setTab(destination);
  }
  function checkBudget(entry?: BudgetEntry) {
    const request = ++budgetCheck.current;
    setBudgetNotice("");
    if (!entry) return;
    void supabase
      .rpc("budget_entry_alerts", { p_id: entry.id, p_source: entry.source, p_as_of: today })
      .then(({ data, error }) => {
        if (!error && request === budgetCheck.current) setBudgetNotice(budgetAlertText((data ?? []) as BudgetAlert[]));
      });
  }
  const goalNames = new Map(goalData.goals.map((goal) => [goal.id, goal.name]));
  const goalLinks = new Map<string, Set<string>>();
  for (const event of goalData.events) {
    const expense = event.expense_id ?? event.purchase_id;
    const key = expense
      ? `expense:${expense}`
      : event.transfer_id && cents(event.delta) > 0n
        ? `transfer:${event.transfer_id}`
        : null;
    if (!key) continue;
    const names = goalLinks.get(key) ?? new Set<string>();
    const name = goalNames.get(event.goal_id);
    if (name) names.add(name);
    goalLinks.set(key, names);
  }
  function contributeToGoal(goal: Goal) {
    const active = accounts.filter((account) => !account.archived_at);
    const wallet =
      active.find((account) => account.id === goal.account_id && account.type === "investment") ??
      active.find((account) => account.type === "investment");
    setGlobalPreset({
      kind: "transfer",
      sourceId: active.find((account) => !["investment", "meal_voucher"].includes(account.type))?.id,
      destinationId: wallet?.id,
      goalEntry: { goalId: goal.id, goals: activeGoals.map(({ id, name }) => ({ id, name })) },
    });
  }
  const assetsToday = todayBalances.reduce(
    (sum, item) => sum + (includedAccountIds.has(item.account_id) ? cents(item.accumulated) : 0n),
    cents(obligations.card_credit),
  );
  const parts = installmentData?.parts ?? [];
  const plansInReport = new Map<string, { id: string; cardId: string | null; amount: bigint }>();
  if (tab === "reports")
    for (const part of parts) {
      const amount = cents(part.remaining);
      if (amount <= 0n) continue;
      const plan = plansInReport.get(part.plan_id);
      plansInReport.set(part.plan_id, {
        id: part.plan_id,
        cardId: part.card_id,
        amount: (plan?.amount ?? 0n) + amount,
      });
    }
  const activeReportPlans = [...plansInReport.values()];
  const bankInstallmentDebt = parts.reduce((sum, item) => sum + (item.card_id ? 0n : cents(item.remaining)), 0n);
  const netAssetsToday =
    assetsToday - bankInstallmentDebt - cents(obligations.card_debt) - cents(obligations.other_debt);
  const cardInstallmentForecast = parts.reduce(
    (sum, item) => sum + (item.card_id && item.due_on <= end ? cents(item.remaining) : 0n),
    0n,
  );
  const recurringCardForecast =
    recurring?.occurrences.reduce(
      (sum, item) =>
        sum +
        (item.card_id && item.invoice_due && item.invoice_due <= end && item.state === "scheduled"
          ? cents(item.amount)
          : 0n),
      0n,
    ) ?? 0n;
  const visible = transactions
    .filter((transaction) => {
      const category = categoryMap.get(transaction.category_id ?? "");
      const searchable = [
        transaction.description,
        category?.name,
        categoryMap.get(category?.parent_id ?? "")?.name,
        accountMap.get(transaction.account_id ?? ""),
        accountMap.get(transaction.destination_account_id ?? ""),
        cardMap.get(transaction.card_id ?? ""),
      ].join(" ");
      const overdue =
        (transaction.status === "pending" || transaction.status === "forecast") &&
        (transaction.entry_source === "card_forecast" ? transaction.date : (transaction.due_date ?? transaction.date)) <
          today;
      const cutoff = drillCutOff || today;
      const realized =
        transaction.status === "paid" || transaction.status === "received" || transaction.status === "transferred"
          ? Boolean(transaction.settled_date && transaction.settled_date <= cutoff)
          : (transaction.status === "charged" || transaction.status === "refunded") && transaction.date <= cutoff;
      return (
        (filter === "all" ||
          transaction.kind === filter ||
          transaction.entry_source === filter ||
          transaction.investment_nature === filter ||
          (filter === "installment" && Boolean(transaction.installment_plan_id)) ||
          (filter === "recurring" && Boolean(transaction.recurring_occurrence_id))) &&
        (statusFilter === "all" || transaction.status === statusFilter || (statusFilter === "overdue" && overdue)) &&
        (categoryFilter === "all" ||
          (categoryFilter === "none" && !transaction.category_id) ||
          category?.id === categoryFilter ||
          category?.parent_id === categoryFilter) &&
        (subCategoryFilter === "all" || transaction.category_id === subCategoryFilter) &&
        (accountFilter === "all" ||
          (accountFilter === "none" && !transaction.account_id) ||
          transaction.account_id === accountFilter ||
          transaction.destination_account_id === accountFilter) &&
        (cardFilter === "all" || cardFilter === transaction.card_id) &&
        (timingFilter === "all" ||
          (timingFilter === "actual" && realized) ||
          (timingFilter === "forecast" && !realized)) &&
        searchable.toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR"))
      );
    })
    .sort((a, b) => {
      if (sort === "oldest") return a.date.localeCompare(b.date);
      if (sort === "highest") {
        const difference = cents(b.amount) - cents(a.amount);
        return difference > 0n ? 1 : difference < 0n ? -1 : 0;
      }
      return b.date.localeCompare(a.date);
    });
  const coreVisible = visible.filter(
    (transaction) =>
      transaction.entry_source === "core" || ["investment_fee", "redemption_return"].includes(transaction.entry_source),
  );
  const groupedRows = new Map<string, Transaction[]>();
  for (const row of coreVisible) {
    const key = row.installment_plan_id ?? `${row.entry_source}:${row.id}`;
    const group = groupedRows.get(key);
    if (group) group.push(row);
    else groupedRows.set(key, [row]);
  }
  const displayRows = [...groupedRows.values()];
  const selectedRows = coreVisible.filter(
    (row) =>
      selection.includes(row.id) &&
      row.entry_source === "core" &&
      !row.investment_nature &&
      !row.recurring_occurrence_id &&
      !row.installment_plan_id &&
      row.kind !== "transfer",
  );
  const selectedTransactions = selectedRows.map((row) => row.id);
  const periodInvoiceIds = new Set(visible.map((transaction) => transaction.invoice_id));
  const unconstrained =
    [filter, statusFilter, categoryFilter, subCategoryFilter, accountFilter, cardFilter, timingFilter].every(
      (value) => value === "all",
    ) && !query.trim();
  const invoiceActivity = new Map(creditData?.activity.map((item) => [item.invoice_id, item]));
  const invoicesInPeriod =
    creditData?.invoices.filter(
      (invoice) =>
        periodInvoiceIds.has(invoice.id) ||
        (unconstrained &&
          invoice.cycle_month >= queryStart.slice(0, 7) + "-01" &&
          invoice.cycle_month <= queryEnd &&
          Boolean(invoiceActivity.get(invoice.id)?.item_count)),
    ) ?? [];
  const metrics = [
    {
      label: customRange ? "Resultado do período" : "Resultado mensal",
      actual: actualIncome - actualExpenses,
      total: balance,
      icon: Wallet,
      tone: "balance" as const,
    },
    { label: "Receitas", actual: actualIncome, total: income, icon: ArrowUpRight, tone: "income" as const },
    { label: "Despesas", actual: actualExpenses, total: expenses, icon: ArrowDownLeft, tone: "expense" as const },
  ];
  const defaultDate = iso(year, month, now.getFullYear() === year && now.getMonth() === month ? now.getDate() : 1);
  const monthLabel = `${MESES[month]} ${year}`;

  return (
    <div
      className="app-shell min-h-screen bg-background pb-[calc(5rem+env(safe-area-inset-bottom))] text-foreground lg:pb-0"
      data-collapsed={collapsed}
    >
      <ApplicationSidebar
        profile={user.name}
        items={tabs}
        current={tab}
        onNavigate={setTab}
        collapsed={collapsed}
        onToggle={() => setCollapsed((value) => !value)}
      />
      <MobileNavigation
        current={tab}
        onNavigate={setTab}
        onNew={() => {
          if (loaded === loadKey && !loadError) setGlobalPreset({});
        }}
      />
      <main className="min-w-0 px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
        <div className="mx-auto max-w-screen-2xl space-y-6">
          <PageHeader title={tabs.find((item) => item.id === tab)?.label ?? "Visão geral"}>
            {review && (
              <Review rows={review} accounts={accounts} today={today} saved={saved} close={() => setReview(undefined)} />
            )}
            {adjust && <Adjust account={adjust} today={today} saved={saved} close={() => setAdjustment(undefined)} />}
            <GlobalSearch />
            <Button
              variant="outline"
              size="icon"
              aria-label={prefs.privacy ? "Mostrar valores" : "Ocultar valores"}
              onClick={async () => {
                const privacy = !prefs.privacy;
                const { error } = await supabase
                  .from("prumo_preferences")
                  .upsert({ user_id: user.id, privacy }, { defaultToNull: false });
                if (error) return setActionError("Não foi possível salvar a privacidade.");
                document.documentElement.classList.toggle("privacy-mode", privacy);
                setPreferences({ ...prefs, privacy });
              }}
            >
              {prefs.privacy ? <EyeOff /> : <Eye />}
            </Button>
            <NotificationCenter items={alerts} muted={prefs.muted} user={user.id} />
            <AppearanceMenu avatar={prefs.avatar || initials(user.name)} email={user.email} onSignOut={signOut} />
            <Dialog open={Boolean(globalPreset)} onOpenChange={(open) => setGlobalPreset(open ? {} : undefined)}>
              <DialogTrigger asChild>
                <Button className="hidden lg:inline-flex" disabled={loaded !== loadKey || Boolean(loadError)}>
                  <Plus /> Novo lançamento
                </Button>
              </DialogTrigger>
              {globalPreset && (
                <GlobalEntryDialog
                  preferences={prefs}
                  preset={globalPreset}
                  cards={creditData?.cards ?? []}
                  invoices={creditData?.invoices ?? []}
                  accounts={accounts}
                  positions={positions}
                  categories={categories}
                  balances={todayBalances}
                  today={today}
                  defaultDate={globalPreset.duplicate ? today : defaultDate}
                  onClose={() => setGlobalPreset(undefined)}
                  saveBank={(entry) => saveTransaction(entry, true)}
                  onSaved={(mode, id, budgetEntry) => {
                    setGlobalPreset(undefined);
                    setFeedback("Lançamento salvo.");
                    setRevision((value) => value + 1);
                    checkBudget(budgetEntry);
                    if (mode === "installment" && id) window.history.pushState(null, "", planUrl(id));
                    if (mode === "recurring") setTransactionView("recurring");
                  }}
                />
              )}
            </Dialog>
            <Dialog open={transactionOpen} onOpenChange={setTransactionOpen}>
              {transactionOpen && (
                <NewTransactionDialog
                  categories={categories}
                  accounts={accounts}
                  positions={positions}
                  defaultDate={defaultDate}
                  entry={entryDraft?.entry}
                  mode={entryDraft?.mode ?? "new"}
                  onClose={() => setTransactionOpen(false)}
                  onSave={async (entry) => {
                    await saveTransaction(entry);
                  }}
                />
              )}
            </Dialog>
            <Dialog open={accountOpen} onOpenChange={setAccountOpen}>
              {accountOpen && (
                <NewAccountDialog
                  account={accountDraft}
                  wallet={showInvestments}
                  today={today}
                  onClose={() => setAccountOpen(false)}
                  onSave={saveAccount}
                />
              )}
            </Dialog>
            <Dialog
              open={Boolean(installmentAction)}
              onOpenChange={(open) => {
                if (!open) setInstallmentAction(undefined);
              }}
            >
              {installmentAction && (
                <InstallmentDialog
                  action={installmentAction}
                  accounts={accounts}
                  cards={creditData?.cards ?? []}
                  categories={categories}
                  today={today}
                  onClose={() => setInstallmentAction(undefined)}
                  onSaved={(id) => {
                    if (installmentAction.type === "create") window.history.pushState(null, "", planUrl(id));
                    setInstallmentAction(undefined);
                    setRevision((value) => value + 1);
                  }}
                />
              )}
            </Dialog>
            <Dialog
              open={Boolean(creditAction)}
              onOpenChange={(open) => {
                if (!open) setCreditAction(undefined);
              }}
            >
              {creditAction && (
                <CreditActionDialog
                  action={creditAction}
                  accounts={accounts}
                  categories={categories}
                  today={today}
                  defaultAccountId={
                    creditAction.type === "pay"
                      ? creditData?.cards.find((item) => item.id === creditAction.invoice.card_id)?.payment_account_id
                      : undefined
                  }
                  onClose={() => setCreditAction(undefined)}
                  onSaved={() => {
                    setActionError("");
                    setCreditAction(undefined);
                    setRevision((value) => value + 1);
                  }}
                />
              )}
            </Dialog>
            <Dialog
              open={Boolean(recurrenceAction)}
              onOpenChange={(open) => {
                if (!open) setRecurrenceAction(undefined);
              }}
            >
              {recurrenceAction && (
                <RecurrenceDialog
                  action={recurrenceAction}
                  accounts={accounts}
                  categories={categories}
                  today={today}
                  onClose={() => setRecurrenceAction(undefined)}
                  onSaved={() => {
                    setRecurrenceAction(undefined);
                    setFeedback("Recorrência atualizada.");
                    setRevision((value) => value + 1);
                  }}
                />
              )}
            </Dialog>
          </PageHeader>

          {favorites.length > 0 && (
            <nav aria-label="Lançamentos favoritos" className="flex max-w-full gap-2 overflow-x-auto pb-1">
              {favorites.map((favorite) => (
                <Button
                  key={favorite.id}
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  onClick={() =>
                    setGlobalPreset({
                      kind: favorite.kind,
                      description: favorite.description,
                      amount: favorite.amount ?? undefined,
                      categoryId: categories.find((c) => !c.archived_at && c.id === favorite.category_id)?.id,
                      sourceId: accounts.find((a) => !a.archived_at && a.id === favorite.account_id)?.id,
                      cardId: creditData?.cards.find((c) => !c.archived_at && c.id === favorite.card_id)?.id,
                      paymentMethod: favorite.method ?? undefined,
                    })
                  }
                  style={{ borderColor: favorite.color ?? undefined }}
                >
                  {favorite.icon} {favorite.name}
                </Button>
              ))}
            </nav>
          )}

          {tab === "transactions" && (
            <nav aria-label="Visões de transações" className="flex flex-wrap gap-1">
              {[
                ["all", "Todas"],
                ["recurring", "Recorrentes"],
                ["installments", "Parceladas"],
              ].map(([value, label]) => (
                <Button
                  key={value}
                  variant="ghost"
                  className="aria-pressed:bg-primary-subtle aria-pressed:text-primary-ink"
                  aria-pressed={value === "all" ? allTransactions : transactionView === value}
                  onClick={() => setTransactionView(value)}
                >
                  {label}
                </Button>
              ))}
            </nav>
          )}
          {showHome && (
            <p className="text-sm text-muted-foreground">
              Acompanhe o fluxo do mês, os saldos e os próximos vencimentos.
            </p>
          )}
          {tab !== "categories" &&
            tab !== "cards" &&
            !(tab === "transactions" && transactionView === "installments") &&
            !(allTransactions && customRange) && (
              <MonthSelector
                label={monthLabel}
                value={start.slice(0, 7)}
                onChange={
                  showHome || tab === "reports"
                    ? (value) => {
                        const [y, m] = value.split("-").map(Number);
                        chooseMonth(new Date(y, m - 1, 1));
                      }
                    : undefined
                }
                onPrevious={() => chooseMonth(new Date(year, month - 1, 1))}
                onNext={() => chooseMonth(new Date(year, month + 1, 1))}
              />
            )}

          {allTransactions && (
            <TransactionFilters
              query={query}
              onQuery={setQuery}
              kind={filter}
              onKind={setFilter}
              accounts={accounts}
              cards={creditData?.cards ?? []}
              categories={categories}
              value={{
                status: statusFilter,
                card: cardFilter,
                timing: timingFilter,
                account: accountFilter,
                category: categoryFilter,
                subcategory: subCategoryFilter,
                from,
                to,
              }}
              onApply={(values) => {
                setStatusFilter(values.status);
                setCardFilter(values.card);
                setAccountFilter(values.account);
                setCategoryFilter(values.category);
                setSubCategoryFilter(values.subcategory);
                setFrom(values.from);
                setTo(values.to);
                if (values.timing !== timingFilter) setDrillCutOff("");
                setTimingFilter(values.timing);
              }}
              onClear={() => {
                setFilter("all");
                setQuery("");
                setFrom("");
                setTo("");
                setStatusFilter("all");
                setCategoryFilter("all");
                setSubCategoryFilter("all");
                setAccountFilter("all");
                setCardFilter("all");
                setTimingFilter("all");
                setDrillCutOff("");
              }}
            />
          )}

          {allTransactions && selectedTransactions.length > 0 && (
            <Card className="flex flex-wrap items-center gap-3 rounded-card border-primary/30 p-3">
              <span className="text-sm font-medium">
                {selectedTransactions.length} selecionado(s) ·{" "}
                {formatCents(selectedRows.reduce((sum, t) => sum + cents(t.amount), 0n))}
              </span>
              <Button
                size="sm"
                disabled={selectedRows.length > 200 || selectedRows.some((t) => t.status !== "pending")}
                onClick={() => setReview(selectedRows)}
              >
                Revisar pendentes
              </Button>
              <FinanceSelect
                id="bulk-category"
                label="Nova categoria"
                value={bulkCategory}
                onChange={setBulkCategory}
                options={[
                  { value: "none", label: "Sem categoria" },
                  ...categories
                    .filter((item) => !item.archived_at)
                    .map((item) => ({ value: item.id, label: item.name })),
                ]}
              />
              <Button size="sm" onClick={() => void applyBulkCategory()} disabled={selectedTransactions.length > 200}>
                Aplicar categoria
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => void applyBulkDelete()}
                disabled={selectedTransactions.length > 200 || selectedRows.some((t) => t.status !== "pending")}
              >
                Excluir selecionados
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelectedTransactions([])}>
                Limpar seleção
              </Button>
              <span className="text-xs text-muted-foreground">
                Conta, observações, liquidação e exclusão exigem pendências simples. Apenas a categoria pode mudar após
                liquidação. Até 200 itens. Cartões, parcelas e recorrências não são elegíveis.
              </span>
            </Card>
          )}

          {budgetNotice && <Notice>{budgetNotice}</Notice>}
          {actionError && <Notice tone="error">{actionError}</Notice>}
          {feedback && !actionError && <Notice tone="success">{feedback}</Notice>}
          {loaded !== loadKey &&
          !(tab === "cards" && creditData) &&
          !(tab === "transactions" && transactionView === "installments" && installmentData) &&
          !(tab === "transactions" && transactionView === "recurring" && recurring) ? (
            <LoadingSkeleton label={`Carregando ${monthLabel.toLowerCase()}`} />
          ) : loadError ? (
            <Card className="flex flex-wrap items-center gap-3 border-border p-5">
              <Notice tone="error">{loadError}</Notice>
              <Button variant="outline" onClick={() => setRevision((value) => value + 1)}>
                Tentar novamente
              </Button>
            </Card>
          ) : tab === "cards" && creditData ? (
            <CreditWorkspace
              onDuplicate={(id) => purchaseAction(id)}
              onFavorite={(id) => purchaseAction(id, true)}
              initialCycle={searchParams.get("ciclo")}
              key={(searchParams.get("cartao") ?? "cards") + searchParams.get("ciclo")}
              initialSelected={searchParams.get("cartao") ?? undefined}
              {...creditData}
              accounts={accounts}
              categories={categories}
              today={today}
              revision={revision}
              onAction={setCreditAction}
              onArchive={archiveCreditCard}
              onNewEntry={(card) => setGlobalPreset({ cardId: card.id })}
              renderInstallments={(card) =>
                installmentData && (
                  <InstallmentWorkspace
                    key={card.id}
                    embedded
                    plans={installmentData.plans.filter((item) => item.card_id === card.id)}
                    parts={installmentData.parts.filter((item) => item.card_id === card.id)}
                    cards={[card]}
                    accounts={accounts}
                    categories={categories}
                    today={today}
                    revision={revision}
                    selectedId={null}
                    onAction={(action) =>
                      action.type === "create"
                        ? setGlobalPreset({ mode: "installment", cardId: card.id })
                        : setInstallmentAction(action)
                    }
                    onCreditAction={setCreditAction}
                  />
                )
              }
            />
          ) : tab === "transactions" && transactionView === "recurring" && recurring ? (
            <RecurrenceWorkspace
              {...recurring}
              cards={creditData?.cards ?? []}
              accounts={accounts}
              today={today}
              start={queryStart}
              end={queryEnd}
              horizon={horizon}
              selectedOccurrence={searchParams.get("ocorrencia")}
              onNew={() => setGlobalPreset({ mode: "recurring" })}
              onAction={setRecurrenceAction}
              onChange={() => setRevision((value) => value + 1)}
              onExtend={(date) => {
                if (date > maxHorizon) {
                  setActionError("A projeção pode ser estendida em até cinco anos.");
                  return;
                }
                setActionError("");
                setExtendedHorizon(date);
              }}
            />
          ) : tab === "transactions" && transactionView === "installments" && installmentData ? (
            <InstallmentWorkspace
              {...installmentData}
              cards={creditData?.cards ?? []}
              accounts={accounts}
              categories={categories}
              today={today}
              revision={revision}
              selectedId={selectedPlanId}
              onAction={(action) =>
                action.type === "create" ? setGlobalPreset({ mode: "installment" }) : setInstallmentAction(action)
              }
              onCreditAction={setCreditAction}
            />
          ) : tab === "categories" ? (
            <CategoryManager
              categories={categories}
              save={saveCategory}
              archive={(category) => archive("categories", category)}
            />
          ) : showHome ? (
            <>
              {!prefs.hidden.includes("due") && notificationEntries.some((t) => !t.investment_nature) && (
                <Card className="space-y-2 p-4">
                  <h2>Pendências e vencimentos</h2>
                  {notificationEntries
                    .filter((t) => !t.investment_nature)
                    .slice(0, 4)
                    .map((t) => (
                      <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span className="break-words">
                          {t.description} · {shortDate(t.due_date ?? t.date)}{" "}
                          {(t.due_date ?? t.date) < today ? "· Em atraso" : ""}
                        </span>
                        <Button size="sm" variant="outline" onClick={() => pay(t)}>
                          {t.kind === "income" ? "Receber" : "Pagar"}
                        </Button>
                      </div>
                    ))}
                </Card>
              )}
              <FinanceOverview
                hidden={prefs.hidden}
                month={start}
                today={today}
                asOf={asOf}
                revision={revision}
                accounts={accounts}
                categories={categories}
                balances={todayBalances}
                cards={creditData?.cards ?? []}
                limits={creditData?.limits ?? []}
                invoices={creditData?.invoices ?? []}
                recent={recent}
                budget={budget}
                available={availableTotal}
                net={netAssetsToday}
                monthInvestment={monthInvestment}
                goals={shownGoals.map(({ goal, metrics }) => ({
                  id: goal.id,
                  name: goal.name,
                  reserved: metrics.reserved,
                  target: metrics.target,
                }))}
                reserved={goalTotals.reserved}
                availableAfterGoals={goalTotals.availableCash}
                goalAlerts={goalTotals.shortfalls > 0 || goalPlanAlert}
                go={navigateSection}
                onEntries={(range, category) =>
                  reportEntries(range, { ...defaultReportFilters, kind: category ? "expense" : "all" }, category, asOf)
                }
              />
            </>
          ) : tab === "reports" ? (
            <ReportsWorkspace
              selected={searchParams.get("relatorio") ?? ""}
              onTab={(key) => navigateSection("reports", key)}
              month={start}
              today={today}
              revision={revision}
              accounts={accounts}
              categories={categories}
              cards={creditData?.cards ?? []}
              limits={creditData?.limits ?? []}
              invoices={creditData?.invoices ?? []}
              goals={goalData.goals}
              events={goalData.events}
              obligations={bankInstallmentDebt + cents(obligations.card_debt) + cents(obligations.other_debt)}
              activePlans={activeReportPlans}
              onEntries={reportEntries}
              onInvestments={() => setTab("investments")}
              onCards={() => setTab("cards")}
            />
          ) : tab === "budgets" && budget ? (
            <BudgetsWorkspace
              data={budget}
              categories={categories}
              month={start}
              planning={budgetPlan}
              onTransactions={showBudgetTransactions}
              onSaved={(message) => {
                setActionError("");
                setFeedback(message);
                setRevision((value) => value + 1);
              }}
            />
          ) : showGoals ? (
            <FinancialGoalsWorkspace
              {...goalData}
              accounts={accounts}
              series={recurring?.series ?? []}
              scheduled={goalSchedule.planned}
              month={start}
              today={today}
              income={goalIncome}
              investmentPlan={overallInvestmentPlan}
              projectedResources={projectedGoalResources}
              overbooked={goalSchedule.overbooked}
              onNewContribution={contributeToGoal}
              onSaved={() => {
                setActionError("");
                setFeedback("Meta atualizada.");
                setRevision((value) => value + 1);
              }}
            />
          ) : showInvestments ? (
            <InvestmentWorkspace
              {...investments}
              goalAvailability={goalData.availability}
              accounts={accounts}
              balances={balances}
              transactions={transactions}
              positions={positions}
              categories={categories}
              month={start}
              today={today}
              onEntry={setGlobalPreset}
              onAccount={(account) => {
                setAccountDraft(account);
                setAccountOpen(true);
              }}
              onArchive={(account) => archive("accounts", account)}
              onTransaction={manageInvestment}
              onCancel={removeTransaction}
              onSaved={() => {
                setRevision((value) => value + 1);
                setFeedback("Investimentos atualizados.");
              }}
            />
          ) : tab === "accounts" ? (
            <>
              <Card className="grid gap-4 border-border p-5 sm:grid-cols-3">
                <div>
                  <p className="text-sm text-muted-foreground">Saldo disponível acumulado</p>
                  <FinancialValue value={availableTotal} />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Saldo disponível previsto</p>
                  <FinancialValue value={forecastTotal} />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Patrimônio total</p>
                  <FinancialValue value={netWorth} />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Patrimônio líquido estimado hoje</p>
                  <FinancialValue value={netAssetsToday} />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">
                    Previsto após parcelas e cobranças previstas no cartão
                  </p>
                  <FinancialValue value={forecastTotal - cardInstallmentForecast - recurringCardForecast} />
                </div>
              </Card>
              <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Contas cadastradas">
                {accounts.map((account) => {
                  const values = balanceMap.get(account.id);
                  const reserve = availabilityMap.get(account.id);
                  return (
                    <Card
                      key={account.id}
                      id={`finance-account-${account.id}`}
                      tabIndex={-1}
                      className="rounded-card border-border p-5 focus:border-primary"
                    >
                      <h2 className="flex items-center gap-3 font-semibold">
                        <Wallet className="size-5 text-primary-ink" />
                        {account.name}
                      </h2>
                      {account.type !== "investment" && !account.archived_at && (
                        <Button variant="outline" size="sm" onClick={() => setAdjustment(account)}>
                          Ajustar saldo
                        </Button>
                      )}
                      <p className="mt-1 text-sm text-muted-foreground">
                        {accountTypes[account.type]}
                        {account.archived_at ? " · Arquivada" : ""}
                      </p>
                      <dl className="mt-5 space-y-3 text-sm">
                        <div className="flex justify-between gap-2">
                          <dt className="text-muted-foreground">Saldo inicial</dt>
                          <dd>{formatCents(cents(account.initial_balance))}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-muted-foreground">Movimentação efetiva do mês</dt>
                          <dd>{formatCents(cents(values?.period_movement ?? "0"))}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-muted-foreground">Saldo bancário acumulado</dt>
                          <dd>{formatCents(cents(values?.accumulated ?? "0"))}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-muted-foreground">Saldo previsto</dt>
                          <dd>{formatCents(cents(values?.forecast ?? "0"))}</dd>
                        </div>
                        {reserve && (reserve.eligible || cents(reserve.reserved) > 0n) && (
                          <>
                            <div className="flex justify-between gap-2">
                              <dt className="text-muted-foreground">Saldo efetivo hoje</dt>
                              <dd>{formatCents(cents(reserve.balance))}</dd>
                            </div>
                            <div className="flex justify-between gap-2">
                              <dt className="text-muted-foreground">Reservado em metas</dt>
                              <dd>{formatCents(cents(reserve.reserved))}</dd>
                            </div>
                            {reserve.eligible && (
                              <div className="flex justify-between gap-2">
                                <dt className="text-muted-foreground">Livre para alocar</dt>
                                <dd>{formatCents(cents(reserve.available))}</dd>
                              </div>
                            )}
                          </>
                        )}
                      </dl>
                      {reserve && cents(reserve.shortfall) > 0n && (
                        <p className="mt-2 text-sm text-expense">
                          Reserva acima do saldo em {formatCents(cents(reserve.shortfall))}.
                        </p>
                      )}
                      <div className="mt-4 flex flex-wrap gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setAccountDraft(account);
                            setAccountOpen(true);
                          }}
                        >
                          Editar
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => archive("accounts", account)}>
                          {account.archived_at ? "Restaurar" : "Arquivar"}
                        </Button>
                      </div>
                    </Card>
                  );
                })}
                <Button
                  variant="outline"
                  onClick={() => {
                    setAccountDraft(undefined);
                    setAccountOpen(true);
                  }}
                  className="min-h-32 rounded-card border-dashed bg-card/60 text-primary-ink"
                >
                  <Plus /> Nova conta
                </Button>
              </section>
            </>
          ) : (
            <>
              <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Resumo do mês">
                {metrics.map(({ label, actual, total, icon, tone }) => (
                  <FinancialSummaryCard key={label} label={label} value={actual} icon={icon} tone={tone}>
                    <p>
                      Realizado · Previsto final <span className="tabular-nums">{formatCents(total)}</span>
                    </p>
                    {tone !== "balance" && (
                      <p>
                        A efetivar <span className="tabular-nums">{formatCents(total - actual)}</span>
                      </p>
                    )}
                  </FinancialSummaryCard>
                ))}
              </section>

              <Card className="overflow-hidden rounded-card border-border">
                <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                  <h2 className="font-semibold">{customRange ? "Movimentações do período" : "Movimentações do mês"}</h2>
                  <FinanceSelect
                    id="entry-sort"
                    label="Ordenar por"
                    hideLabel
                    value={sort}
                    onChange={setSort}
                    options={[
                      { value: "newest", label: "Mais recentes" },
                      { value: "oldest", label: "Mais antigas" },
                      { value: "highest", label: "Maior valor" },
                    ]}
                  />
                </div>
                <div className="overflow-x-auto" role="region" aria-label="Tabela de transações" tabIndex={0}>
                  <table role="table" className="financial-table sm:min-w-[40rem]">
                    <thead role="rowgroup">
                      <tr role="row">
                        {allTransactions && (
                          <th role="columnheader" scope="col" className="px-3">
                            <input
                              type="checkbox"
                              aria-label="Selecionar lançamentos visíveis"
                              checked={
                                displayRows
                                  .flat()
                                  .filter(
                                    (item) =>
                                      item.entry_source === "core" &&
                                      !item.investment_nature &&
                                      item.kind !== "transfer" &&
                                      !item.installment_plan_id &&
                                      !item.recurring_occurrence_id,
                                  )
                                  .every((item) => selectedTransactions.includes(item.id)) &&
                                displayRows
                                  .flat()
                                  .some(
                                    (item) =>
                                      item.entry_source === "core" &&
                                      !item.investment_nature &&
                                      item.kind !== "transfer" &&
                                      !item.installment_plan_id &&
                                      !item.recurring_occurrence_id,
                                  )
                              }
                              onChange={(event) => {
                                const eligible = displayRows
                                  .flat()
                                  .filter(
                                    (item) =>
                                      item.entry_source === "core" &&
                                      !item.investment_nature &&
                                      item.kind !== "transfer" &&
                                      !item.installment_plan_id &&
                                      !item.recurring_occurrence_id,
                                  )
                                  .map((item) => item.id);
                                setSelectedTransactions((current) =>
                                  event.target.checked
                                    ? [...new Set([...current, ...eligible])]
                                    : current.filter((id) => !eligible.includes(id)),
                                );
                              }}
                            />
                          </th>
                        )}
                        <th role="columnheader" scope="col" className="px-5 py-3 font-medium">
                          Descrição
                        </th>
                        <th role="columnheader" scope="col" className="px-3 py-3 font-medium">
                          Competência
                        </th>
                        <th role="columnheader" scope="col" className="px-3 py-3 font-medium">
                          Status
                        </th>
                        <th role="columnheader" scope="col" className="px-3 py-3 font-medium">
                          Categoria
                        </th>
                        <th role="columnheader" scope="col" className="px-3 py-3 font-medium">
                          Conta / cartão
                        </th>
                        <th
                          role="columnheader"
                          scope="col"
                          className="whitespace-nowrap px-5 py-3 text-right font-medium"
                        >
                          Valor
                        </th>
                        {tab === "transactions" && (
                          <th role="columnheader" scope="col" className="px-3 py-3 text-right font-medium">
                            Ações
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody role="rowgroup">
                      {displayRows.map((group) => (
                        <Fragment key={`${group[0].entry_source}:${group[0].id}`}>
                          {group.length > 1 && group[0].installment_plan_id && (
                            <tr role="row" className="border-t border-border bg-secondary/30">
                              <td
                                role="cell"
                                data-primary
                                colSpan={allTransactions ? 8 : 7}
                                className="px-5 py-2 text-sm font-medium"
                              >
                                <Link
                                  className="text-primary-ink hover:underline"
                                  href={planUrl(group[0].installment_plan_id)}
                                >
                                  {installmentData?.plans.find((plan) => plan.id === group[0].installment_plan_id)
                                    ?.description ?? "Compra parcelada"}
                                </Link>
                              </td>
                            </tr>
                          )}
                          {group.map((transaction) => {
                            const category = categoryMap.get(transaction.category_id ?? "");
                            const incoming = transaction.kind === "income";
                            const transfer = transaction.kind === "transfer";
                            const movement = cents(transaction.amount);
                            const relatedGoals = goalLinks.get(`${transaction.kind}:${transaction.id}`);
                            const creditMovement = transaction.entry_source !== "core";
                            const overdue =
                              (transaction.status === "pending" || transaction.status === "forecast") &&
                              (transaction.entry_source === "card_forecast"
                                ? transaction.date
                                : (transaction.due_date ?? transaction.date)) < today;
                            return (
                              <tr
                                tabIndex={-1}
                                id={"entry-" + transaction.id}
                                role="row"
                                key={`${transaction.entry_source}:${transaction.kind}:${transaction.id}`}
                                className="border-t border-border"
                              >
                                {allTransactions && (
                                  <td role="cell" className="px-3">
                                    {transaction.entry_source === "core" &&
                                      !transaction.investment_nature &&
                                      transaction.kind !== "transfer" &&
                                      !transaction.installment_plan_id &&
                                      !transaction.recurring_occurrence_id && (
                                        <input
                                          type="checkbox"
                                          aria-label={`Selecionar ${transaction.description}`}
                                          checked={selectedTransactions.includes(transaction.id)}
                                          onChange={(event) =>
                                            setSelectedTransactions((current) =>
                                              event.target.checked
                                                ? [...current, transaction.id]
                                                : current.filter((id) => id !== transaction.id),
                                            )
                                          }
                                        />
                                      )}
                                  </td>
                                )}
                                <td role="cell" data-primary className="max-w-72 break-words px-5 py-3 font-medium">
                                  {transaction.installment_plan_id ? (
                                    <Link
                                      className="text-primary-ink hover:underline"
                                      href={planUrl(transaction.installment_plan_id)}
                                    >
                                      {transaction.description}
                                    </Link>
                                  ) : transaction.recurring_occurrence_id ? (
                                    <Link
                                      className="text-primary-ink hover:underline"
                                      href={occurrenceUrl(transaction.recurring_occurrence_id)}
                                    >
                                      {transaction.description}
                                    </Link>
                                  ) : (
                                    transaction.description
                                  )}
                                  <span className="block text-xs text-muted-foreground">
                                    {transaction.investment_nature
                                      ? investmentLabels[transaction.investment_nature]
                                      : transfer
                                        ? "Transferência"
                                        : transaction.installment_plan_id
                                          ? "Parcelado"
                                          : transaction.recurring_occurrence_id
                                            ? "Recorrente"
                                            : creditMovement
                                              ? "Cartão de crédito"
                                              : "Único"}
                                  </span>
                                  {relatedGoals?.size ? (
                                    <button
                                      type="button"
                                      className="block text-left text-xs text-primary-ink hover:underline"
                                      onClick={() => setTab("goals")}
                                    >
                                      Metas · {[...relatedGoals].join(", ")}
                                    </button>
                                  ) : null}
                                </td>
                                <td
                                  role="cell"
                                  data-label="Competência"
                                  className="whitespace-nowrap px-3 py-3 text-muted-foreground"
                                >
                                  {transaction.date.split("-").reverse().join("/")}
                                </td>
                                <td
                                  role="cell"
                                  data-label="Status"
                                  className="whitespace-nowrap px-3 py-3 text-muted-foreground"
                                >
                                  <StatusBadge
                                    status={overdue ? "overdue" : transaction.status}
                                    label={
                                      overdue
                                        ? "Atrasado"
                                        : transfer && transaction.status === "pending"
                                          ? "Previsto"
                                          : statusLabels[transaction.status]
                                    }
                                  />
                                  {!transfer && transaction.due_date && (
                                    <span className="block text-xs">
                                      Venc. {transaction.due_date.split("-").reverse().join("/")}
                                    </span>
                                  )}
                                  {!transfer && transaction.settled_date && (
                                    <span className="block text-xs">
                                      Efetivo {transaction.settled_date.split("-").reverse().join("/")}
                                    </span>
                                  )}
                                </td>
                                <td role="cell" data-label="Categoria" className="px-3 py-3 text-muted-foreground">
                                  <span className="inline-flex items-center gap-2">
                                    {category && <CategoryIcon category={category} />}
                                    {category?.name ?? (transfer ? "—" : "Sem categoria")}
                                  </span>
                                </td>
                                <td
                                  role="cell"
                                  data-label="Conta ou cartão"
                                  className="px-3 py-3 text-muted-foreground"
                                >
                                  {accountMap.get(transaction.account_id ?? "") ??
                                    cardMap.get(transaction.card_id ?? "") ??
                                    "Sem conta"}
                                  {transfer && (
                                    <span className="block">
                                    &rarr; {accountMap.get(transaction.destination_account_id ?? "")}
                                    </span>
                                  )}
                                </td>
                                <td
                                  role="cell"
                                  data-label="Valor"
                                  data-numeric
                                  className={`whitespace-nowrap px-5 py-3 text-right font-medium tabular-nums ${transfer ? "text-transfer" : transaction.kind === "card_payment" ? "text-primary-ink" : incoming || movement < 0n ? "text-income" : "text-expense"}`}
                                >
                              {transfer ? "" : incoming || movement < 0n ? "+" : "\u2212"}{" "}
                                  {formatCents(movement < 0n ? -movement : movement)}
                                </td>
                                {tab === "transactions" &&
                                  !creditMovement &&
                                  !transaction.installment_plan_id &&
                                  !transaction.recurring_occurrence_id && (
                                    <td role="cell" data-actions className="px-3 py-2">
                                      <div className="flex flex-wrap justify-start gap-1 sm:justify-end">
                                        {!transfer &&
                                          !transaction.investment_nature &&
                                          transaction.status === "pending" && (
                                            <Button size="sm" onClick={() => pay(transaction)}>
                                              {incoming ? "Receber" : "Pagar"}
                                            </Button>
                                          )}
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          aria-label={`Editar ${transaction.description}`}
                                          onClick={() => {
                                            setEntryDraft({ entry: transaction, mode: "edit" });
                                            setTransactionOpen(true);
                                          }}
                                        >
                                          Editar
                                        </Button>
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          aria-label={`Duplicar ${transaction.description}`}
                                          onClick={() => duplicate(transaction)}
                                        >
                                          Duplicar
                                        </Button>
                                        {!transfer && !transaction.investment_nature && (
                                          <Button
                                            variant="ghost"
                                            size="sm"
                                            aria-label={`Salvar ${transaction.description} como favorito`}
                                            onClick={() => saveFavorite(transaction)}
                                          >
                                            Favorito
                                          </Button>
                                        )}
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          aria-label={`Excluir ${transaction.description}`}
                                          onClick={() => removeTransaction(transaction)}
                                        >
                                          {transfer ? "Cancelar" : "Excluir"}
                                        </Button>
                                      </div>
                                    </td>
                                  )}
                                {tab === "transactions" &&
                                  (creditMovement ||
                                    transaction.installment_plan_id ||
                                    transaction.recurring_occurrence_id) && (
                                    <td role="cell" data-actions>
                                      {!creditMovement && (
                                        <>
                                          <Button size="sm" variant="ghost" onClick={() => duplicate(transaction)}>
                                            Duplicar
                                          </Button>
                                          {!transfer && transaction.status === "pending" && (
                                            <Button size="sm" onClick={() => pay(transaction)}>
                                              {incoming ? "Receber" : "Pagar"}
                                            </Button>
                                          )}
                                        </>
                                      )}
                                    </td>
                                  )}
                              </tr>
                            );
                          })}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!coreVisible.length && (
                  <EmptyState
                    title={transactions.length ? "Sem resultados na tabela" : "Sem transações neste período"}
                    description={
                      tab === "transactions" && invoicesInPeriod.length
                        ? "Os lançamentos de cartão estão nas faturas abaixo."
                        : transactions.length
                          ? "Altere os filtros para ver outras transações."
                          : undefined
                    }
                  />
                )}
              </Card>
              {tab === "transactions" && invoicesInPeriod.length > 0 && (
                <section className="space-y-3" aria-label="Faturas de cartão">
                  <h2 className="font-semibold">Faturas de cartão</h2>
                  {invoicesInPeriod.map((invoice) => {
                    const activity = invoiceActivity.get(invoice.id);
                    const matching = visible.filter((item) => item.invoice_id === invoice.id);
                    const subtotal = matching
                      .filter((item) => item.entry_source === "card_purchase" || item.entry_source === "card_forecast")
                      .reduce((sum, item) => sum + cents(item.amount), 0n);
                    const expanded = expandedInvoices[invoice.id] ?? !unconstrained;
                    return (
                      <Card key={invoice.id} className="rounded-card border-border">
                        <details
                          open={expanded}
                          onToggle={(event) => {
                            const expanded = event.currentTarget.open;
                            setExpandedInvoices((previous) =>
                              previous[invoice.id] === expanded ? previous : { ...previous, [invoice.id]: expanded },
                            );
                          }}
                        >
                          <summary className="cursor-pointer px-5 py-4 text-sm font-medium">
                            <span>
                              {cardMap.get(invoice.card_id)} · {cycleLabel(invoice.cycle_month)}{" "}
                              <StatusBadge status={invoice.status} label={invoiceStatus[invoice.status]} />
                            </span>
                            <span className="mt-1 block text-xs text-muted-foreground">
                              Vence {shortDate(invoice.due_on)} · Total{" "}
                              {formatCents(cents(invoice.payments) + cents(invoice.remaining))}
                              {" · "}Pago {money(invoice.payments)} · Restante {money(invoice.remaining)} ·{" "}
                              {activity?.item_count ?? 0} lançamento(s)
                            </span>
                            {activity && cents(activity.projected) > 0n && (
                              <span className="block text-xs text-primary-ink">
                                Previsto adicional {money(activity.projected)}
                              </span>
                            )}
                            {!unconstrained && (
                              <span className="block text-xs text-muted-foreground">
                                Subtotal das compras no filtro {formatCents(subtotal)}
                              </span>
                            )}
                          </summary>
                          {expanded && (
                            <div className="border-t border-border p-5">
                              <InvoiceDetails
                                onDuplicate={(id) => purchaseAction(id)}
                                onFavorite={(id) => purchaseAction(id, true)}
                                invoice={invoice}
                                accounts={accounts}
                                categories={categories}
                                revision={revision}
                                onAction={setCreditAction}
                                activity={activity}
                                goalLabels={goalLinks}
                                matchingIds={unconstrained ? undefined : new Set(matching.map((item) => item.id))}
                              />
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
