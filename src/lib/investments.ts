import { cents } from "./money.ts";
import type { Account, InvestmentNature } from "./types";

export const investmentLabels: Record<InvestmentNature,string> = {
  transfer: "Transferência", contribution: "Aporte", redemption: "Resgate",
  investment_transfer: "Transferência patrimonial", investment_return: "Rendimento recebido", investment_fee: "Taxas e impostos",
};

export const positionKinds = {
  fixed_income: "Renda fixa", cdb: "CDB", treasury: "Tesouro Direto", lci_lca: "LCI e LCA", savings: "Poupança",
  funds: "Fundos de investimento", stocks: "Ações", reit: "Fundos imobiliários", etf: "ETFs", crypto: "Criptomoedas",
  pension: "Previdência privada", fgts: "FGTS", other: "Outros",
};

export function classifyTransfer(source?: Account, destination?: Account): InvestmentNature {
  if (source?.type === "investment") return destination?.type === "investment" ? "investment_transfer" : "redemption";
  return destination?.type === "investment" ? "contribution" : "transfer";
}

export type Position = {
  id: string; account_id: string; name: string; kind: keyof typeof positionKinds; reference_on: string;
  initial_value: string; maturity_on: string | null; liquidity: string; notes: string;
};

export type Valuation = {
  id: string; account_id: string; position_id: string | null; valued_on: string; value: string;
  previous_value: string; kind: "valuation" | "incorporated_return"; notes: string;
};

export type InvestmentMonth = {
  month: string; income: string; contributions: string; redemptions: string; planned_contributions: string;
  planned_redemptions: string; available_flow: string; projected_available_flow: string;
  restricted_result: string; projected_restricted_result: string;
  goal_mode: "fixed" | "percentage" | null; goal_target: string | null; income_categories: string[] | null;
};

export type InvestmentHistory = { observed_on: string; amount: string };
export type ScopeBalance = { position_id: string | null; account_id: string; accumulated: string | number };

export function percentage(numerator: bigint, denominator: bigint): string {
  if (denominator <= 0n) return "—";
  const absolute = numerator < 0n ? -numerator : numerator;
  const hundredths = (absolute * 1000n + denominator / 2n) / denominator;
  return `${numerator < 0n && hundredths > 0n ? "−" : ""}${hundredths / 10n},${hundredths % 10n}%`;
}

export function investmentMetrics(row?: InvestmentMonth) {
  const income = cents(row?.income ?? "0");
  const contributions = cents(row?.contributions ?? "0");
  const redemptions = cents(row?.redemptions ?? "0");
  const net = contributions - redemptions;
  const target = cents(row?.goal_target ?? "0");
  const planned = row?.goal_mode === "percentage" ? (income * target + 5000n) / 10000n : target;
  return { contributions, redemptions, net, planned, remaining: planned > net ? planned - net : 0n,
    share: percentage(contributions, income), completion: percentage(net > 0n ? net : 0n, planned) };
}

export function freeBalance(result: bigint, row?: InvestmentMonth, projected = false) {
  const flow = projected ? row?.projected_available_flow : row?.available_flow;
  const restricted = projected ? row?.projected_restricted_result : row?.restricted_result;
  return result - cents(flow ?? "0") - cents(restricted ?? "0");
}

