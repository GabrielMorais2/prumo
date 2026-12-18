import { cents } from "./money.ts";

export const goalKinds = {
  emergency:"Reserva de emergência", home:"Compra de imóvel", vehicle:"Compra de veículo",
  travel:"Viagem", education:"Educação", retirement:"Aposentadoria", furniture:"Compra de móveis",
  appliances:"Compra de eletrodomésticos", debt:"Quitação de dívidas", other:"Outro objetivo",
};
export const goalStatuses = { active:"Ativa", paused:"Pausada", completed:"Concluída", archived:"Arquivada", cancelled:"Cancelada" };
export const goalIcons = { target:"Alvo", shield:"Escudo", house:"Casa", car:"Carro", plane:"Avião", graduation:"Educação", wallet:"Carteira", sofa:"Sofá" };

export type Goal = {
  id: string; name: string; description: string; kind: keyof typeof goalKinds; target: string;
  starts_on: string; deadline: string | null; plan_mode: "fixed" | "percentage"; plan_value: string | null;
  priority: number; color: string; icon: keyof typeof goalIcons; account_id: string | null;
  emergency_cost: string | null; emergency_months: number | null; status: keyof typeof goalStatuses;
};
export type GoalEvent = {
  sequence: number; goal_id: string; account_id: string; transfer_id: string | null; expense_id: string | null; purchase_id: string | null;
  related_goal_id: string | null; kind: "reserve" | "contribution" | "release" | "move" | "use";
  delta: string; happened_on: string;
};
export type GoalAvailability = { account_id:string; balance:string; reserved:string; available:string; shortfall:string; eligible:boolean; available_for_consumption:boolean };
export type GoalFunding = { id:string; account_id:string|null; date:string; description:string; available:string; source?:"bank"|"card" };
export type GoalSeries = { goal_id:string; rule_id:string; amount:string };
export type GoalAllocation = { goal_id:string; amount:string };
export type GoalEntryOptions = { goalId:string; goals: Pick<Goal,"id"|"name">[] };

export const goalEventLabels = { reserve:"Reserva virtual", contribution:"Transferência destinada", release:"Liberação", move:"Realocação", use:"Utilização" };

const monthIndex = (value: string) => Number(value.slice(0,4))*12+Number(value.slice(5,7))-1;
const maxZero = (value: bigint) => value > 0n ? value : 0n;
const ceilDivide = (numerator: bigint, denominator: bigint) => (numerator + denominator - 1n) / denominator;

export function goalMetrics(goal: Goal, events: GoalEvent[], month: string, income: bigint, today: string) {
  const target = cents(goal.target);
  const reserved = events.reduce((sum,event) => sum + cents(event.delta), 0n);
  const contributed = events.reduce((sum,event) => sum + (
    event.happened_on.slice(0,7) === month.slice(0,7) && (event.kind === "reserve" || event.kind === "contribution") ? cents(event.delta) : 0n
  ), 0n);
  const used = events.reduce((sum,event) => sum + (event.kind === "use" ? -cents(event.delta) : 0n), 0n);
  const remaining = maxZero(target-reserved);
  const configured = cents(goal.plan_value ?? "0");
  const planned = goal.status === "active" && monthIndex(goal.starts_on) <= monthIndex(month)
    ? goal.plan_mode === "percentage" ? (income * configured + 5000n)/10000n : configured
    : 0n;
  const expired = Boolean(goal.deadline && goal.deadline < today);
  const monthsLeft = goal.deadline ? expired ? 0 : monthIndex(goal.deadline)-Math.max(monthIndex(today),monthIndex(goal.starts_on))+1 : null;
  const needed = monthsLeft && remaining > 0n ? ceilDivide(remaining, BigInt(monthsLeft)) : null;
  const estimateMonths = planned > 0n && remaining > 0n ? ceilDivide(remaining, planned) : null;
  const base = Math.max(monthIndex(today),monthIndex(goal.starts_on));
  const estimate = estimateMonths !== null && estimateMonths <= BigInt(9999*12+11-base+1)
    ? base + Number(estimateMonths) - 1 : null;
  const emergencyCost = cents(goal.emergency_cost ?? "0");
  return { target,reserved,contributed,used,remaining,planned,planRemaining:maxZero(planned-contributed),expired,monthsLeft,needed,
    estimate: estimate === null ? null : `${String(Math.floor(estimate/12)).padStart(4,"0")}-${String(estimate%12+1).padStart(2,"0")}-01`,
    surplus:maxZero(reserved-target), coveredTenths: emergencyCost > 0n ? reserved * 10n / emergencyCost : null };
}

export function groupGoalEvents(events: GoalEvent[]) {
  const groups=new Map<string,GoalEvent[]>();
  for(const event of events) {
    const group=groups.get(event.goal_id);
    if(group)group.push(event);
    else groups.set(event.goal_id,[event]);
  }
  return groups;
}

export function goalAccountTotals(rows: GoalAvailability[]) {
  return rows.reduce((total,row) => ({
    reserved:total.reserved+cents(row.reserved),
    reservedFromCash:total.reservedFromCash+(row.available_for_consumption?cents(row.reserved):0n),
    availableCash:total.availableCash+(row.available_for_consumption?cents(row.balance)-cents(row.reserved):0n),
    shortfalls:total.shortfalls+(cents(row.shortfall)>0n?1:0),
  }), {reserved:0n,reservedFromCash:0n,availableCash:0n,shortfalls:0});
}

export function goalFundingSeries(links: GoalSeries[], occurrences: {rule_id:string; state:string; due_on:string; amount:string}[], month:string) {
  const planned = new Map<string,bigint>();
  const byRule = new Map<string,GoalSeries[]>();
  for (const link of links) byRule.set(link.rule_id,[...(byRule.get(link.rule_id)??[]),link]);
  let overbooked = 0;
  for (const entry of occurrences) {
    const group = byRule.get(entry.rule_id);
    if (!group || entry.state !== "scheduled" || entry.due_on.slice(0,7) !== month.slice(0,7)) continue;
    if (group.reduce((sum,link)=>sum+cents(link.amount),0n)>cents(entry.amount)) overbooked++;
    for (const link of group) planned.set(link.goal_id,(planned.get(link.goal_id)??0n)+cents(link.amount));
  }
  return {planned,overbooked};
}

export function financialGoalError(error: unknown) {
  const issue=error as {code?:string;message?:string};
  return ["22023","42501","23505"].includes(issue.code??"") && issue.message
    ? issue.message : "Não foi possível salvar a operação. Confira os dados e tente novamente.";
}
