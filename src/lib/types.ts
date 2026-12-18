export type Kind = "income" | "expense";
export type EntryKind = Kind | "transfer";
export type EntryStatus = "pending" | "paid" | "received" | "transferred" | "charged" | "refunded" | "forecast";

export const bankMethods = { pix: "Pix", cash: "Dinheiro", debit: "Débito", boleto: "Boleto", other: "Outro" };

export const accountTypes = {
  checking: "Conta corrente",
  wallet: "Carteira",
  meal_voucher: "Vale-alimentação",
  savings: "Poupança",
  digital: "Conta digital",
  investment: "Conta de investimento",
  other: "Outra",
};

export const statusLabels = {
  pending: "Pendente",
  paid: "Pago",
  received: "Recebido",
  transferred: "Transferência",
  charged: "Compra no cartão",
  refunded: "Estorno",
  forecast: "Cobrança prevista",
};

export type Category = {
  id: string;
  name: string;
  kind: Kind;
  color: string;
  icon: string;
  parent_id: string | null;
  archived_at: string | null;
};

export type Account = {
  id: string;
  name: string;
  type: keyof typeof accountTypes;
  initial_balance: string | number;
  include_available: boolean;
  include_net_worth: boolean;
  archived_at: string | null;
  institution: string;
  initial_on: string | null;
  color: string;
  icon: string;
  notes: string;
  liquidity: string;
  restricted: boolean;
  investment_mode: "consolidated" | "positions";
};

export type InvestmentNature = "transfer" | "contribution" | "redemption" | "investment_transfer" | "investment_return" | "investment_fee";

export type AccountBalance = { account_id: string; accumulated: string; forecast: string; period_movement: string };

export type Transaction = {
  id: string;
  description: string;
  amount: string;
  kind: EntryKind | "card_payment";
  date: string;
  due_date: string | null;
  settled_date: string | null;
  status: EntryStatus;
  category_id: string | null;
  account_id: string | null;
  destination_account_id: string | null;
  card_id: string | null;
  invoice_id: string | null;
  entry_source: "core" | "card_purchase" | "card_refund" | "card_payment" | "card_forecast" | "investment_fee" | "redemption_return";
  investment_nature: InvestmentNature | null;
  source_position_id: string | null;
  destination_position_id: string | null;
  fee: string | null;
  redemption_return: string | null;
  transfer_version: string | null;
  installment_plan_id: string | null;
  recurring_occurrence_id: string | null;
  notes: string;
  payment_method: string | null;
};

export type TransactionWrite =
  | Pick<Transaction, "description" | "amount" | "date"> & {
      kind: Kind;
      request_id?: string;
      investment_return?: boolean;
      status: "pending" | "paid" | "received";
      due_date: string | null;
      settled_date: string | null;
      category_id: string | null;
      account_id: string | null;
      payment_method: string | null;
      notes: string;
    }
  | Pick<Transaction, "description" | "amount" | "date"> & {
      kind: "transfer";
      request_id: string;
      goal_allocations?: { goal_id: string; amount: string }[];
      planned: boolean;
      fee: string;
      redemption_return: string;
      source_position_id: string | null;
      destination_position_id: string | null;
      source_account_id: string;
      destination_account_id: string;
      notes: string;
    };
