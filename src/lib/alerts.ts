export type Alert = { id: string; group: string; title: string; detail: string; url: string };
export function daysUntil(today: string, date: string) {
  return (Date.parse(date) - Date.parse(today)) / 86400000;
}
export function dueAlert(
  today: string,
  days: number,
  entry: {
    id: string;
    date: string;
    due_date: string | null;
    description: string;
    kind: string;
    status: string;
    amount: string;
  },
): Alert[] {
  if (!["income", "expense"].includes(entry.kind) || entry.status !== "pending") return [];
  const due = entry.due_date ?? entry.date,
    d = daysUntil(today, due);
  if (d > days) return [];
  const title =
    entry.kind === "income"
      ? d < 0
        ? "Receita atrasada"
        : d === 0
          ? "Receita prevista hoje"
          : "Receita próxima"
      : d < 0
        ? "Despesa atrasada"
        : d === 0
          ? "Despesa vence hoje"
          : "Despesa próxima";
  return [
    {
      id: [entry.id, entry.kind, due, entry.amount, Math.sign(d)].join(":"),
      group: entry.kind,
      title,
      detail: entry.description + " · " + due.split("-").reverse().join("/"),
      url: "/?aba=transactions&mes=" + entry.date.slice(0, 7) + "&registro=" + entry.id,
    },
  ];
}
export function activeAlerts(alerts: Alert[], muted: string[], dismissed: Set<string>) {
  return [
    ...new Map(alerts.filter((a) => !muted.includes(a.group) && !dismissed.has(a.id)).map((a) => [a.id, a])).values(),
  ];
}
