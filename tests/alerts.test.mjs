import { test } from "node:test";
import assert from "node:assert/strict";
import { dueAlert, activeAlerts } from "../src/lib/alerts.ts";
const today = "2026-12-22";
const row = {
  id: "a",
  date: today,
  due_date: "2026-12-25",
  amount: "12.50",
  description: "Teste",
  kind: "expense",
  status: "pending",
};
const alerts = (override = {}) => dueAlert(today, 3, { ...row, ...override });
test("antecedência inclusiva e avisos de hoje", () => {
  assert.equal(alerts().length, 1);
  assert.equal(alerts({ due_date: "2026-12-26" }).length, 0);
  assert.match(alerts({ due_date: today })[0].title, /hoje/);
  assert.match(alerts({ due_date: today, kind: "income" })[0].title, /hoje/);
});
test("atrasos e alterações relevantes identificam eventos diferentes", () => {
  assert.match(alerts({ due_date: "2026-11-30" })[0].title, /atrasada/);
  assert.match(alerts({ due_date: "2026-11-30", kind: "income" })[0].title, /Receita atrasada/);
  for (const patch of [{ amount: "15" }, { due_date: today }]) assert.notEqual(alerts(patch)[0].id, alerts()[0].id);
});
test("pagamento, recebimento e previsão de cartão não geram pendências bancárias", () => {
  for (const status of ["paid", "received", "forecast", "charged"]) assert.deepEqual(alerts({ status }), []);
});
test("deduplicação, dispensa e preferências por grupo", () => {
  const a = alerts()[0],
    b = alerts({ kind: "income" })[0];
  assert.deepEqual(activeAlerts([a, a, b], ["income"], new Set()), [a]);
  assert.deepEqual(activeAlerts([a, b], [], new Set([a.id])), [b]);
});
