import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/lib/supabase";
import { decimalInput, cents, formatCents, formatMoneyInput } from "@/lib/money";
import type { Transaction, Account } from "@/lib/types";
type Common = { today: string; close: () => void; saved: () => void };
export function Review({ rows, accounts, today, close, saved }: Common & { rows: Transaction[]; accounts: Account[] }) {
  const [action, setAction] = useState("settle"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const data = rows.map((t) => ({
      id: t.id,
      kind: t.kind,
      expected: t.amount,
      account: fields.get(t.id + "account") || null,
      day: fields.get(t.id + "day"),
      amount: decimalInput(String(fields.get(t.id + "amount"))),
      notes: fields.get(t.id + "notes"),
    }));
    if (action === "settle" && data.some((r) => !r.amount || cents(r.amount) <= 0n))
      return setError("Confira os valores efetivos.");
    setBusy(true);
    const { error } = await supabase.rpc("finance_review", { p_action: action, p_rows: data });
    setBusy(false);
    if (error) return setError("Nada foi alterado. Confira os dados e se os lançamentos continuam pendentes.");
    saved();
  }
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="settings max-h-[90dvh] overflow-y-auto">
        <DialogTitle>Revisar lançamentos</DialogTitle>
        <form onSubmit={submit}>
          <label>
            Ação
            <select value={action} onChange={(e) => setAction(e.target.value)}>
              <option value="settle">Pagar ou receber</option>
              <option value="account">Alterar conta</option>
              <option value="notes">Alterar observações</option>
            </select>
          </label>
          {rows.map((t) => (
            <fieldset key={t.id} className="grid gap-2 rounded-card border border-border p-3">
              <legend>
                {t.kind === "income" ? "Receber" : "Pagar"} · {t.description}
              </legend>
              {action === "settle" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <label>
                    Valor efetivo
                    <input required inputMode="decimal" name={t.id + "amount"} defaultValue={formatMoneyInput(t.amount)} />
                  </label>
                  <label>
                    Data efetiva
                    <input required type="date" max={today} name={t.id + "day"} defaultValue={today} />
                  </label>
                </div>
              )}
              {action !== "notes" && (
                <label>
                  Conta
                  <select required name={t.id + "account"} defaultValue={t.account_id ?? ""}>
                    <option value="">Selecione</option>
                    {accounts
                      .filter((a) => !a.archived_at && a.type !== "investment")
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {action !== "account" && (
                <label>
                  Observações
                  <input name={t.id + "notes"} defaultValue={t.notes} />
                </label>
              )}
            </fieldset>
          ))}
          {error && <p role="alert">{error}</p>}
          <Button loading={busy}>Confirmar</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
type Adjustment = { id: string; effective_on: string; reason: string; delta: string; reversal: string | null };
export function Adjust({ account, today, close, saved }: Common & { account: Account }) {
  const [request] = useState(() => crypto.randomUUID());
  const [day, date] = useState(today),
    [real, value] = useState(""),
    [reason, note] = useState(""),
    [before, set] = useState<string>(),
    [history, setHistory] = useState<Adjustment[]>([]),
    [undo, setUndo] = useState<string>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    set(undefined);
    if (!day) return;
    void Promise.all([
      supabase
        .rpc("finance_balances", { p_as_of: day, p_horizon: day })
        .eq("account_id", account.id)
        .single<{ accumulated: string }>(),
      supabase
        .from("balance_adjustments")
        .select("id,effective_on,reason,delta::text,reversal")
        .eq("account_id", account.id)
        .order("created_at", { ascending: false }),
    ]).then(([a, b]) => {
      if (!active) return;
      if (a.error || b.error) return setError("Não foi possível consultar o saldo.");
      set(a.data.accumulated);
      setHistory(b.data);
      setError("");
    });
    return () => {
      active = false;
    };
  }, [account.id, day]);
  const amount = decimalInput(real),
    original = history.find((a) => a.id === undo);
  const delta = original ? -cents(original.delta) : before && amount ? cents(amount) - cents(before) : 0n;
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.rpc("finance_adjust", {
      p_id: request,
      p_account: account.id,
      p_day: day,
      p_expected: before,
      p_real: original ? null : amount,
      p_reason: reason,
      p_reverse: undo ?? null,
    });
    setBusy(false);
    if (error) return setError("Confira os dados. Se o saldo mudou, reabra o ajuste.");
    saved();
  }
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="settings max-h-[90dvh] overflow-y-auto">
        <DialogTitle>Ajustar saldo · {account.name}</DialogTitle>
        <form onSubmit={submit}>
          <label>
            Data de referência
            <input
              type="date"
              required
              min={account.initial_on ?? undefined}
              max={today}
              disabled={!!undo}
              value={day}
              onChange={(e) => date(e.target.value)}
            />
          </label>
          <p>Saldo no Prumo · {before ? formatCents(cents(before)) : "Consultando…"}</p>
          {!undo && (
            <label>
              Saldo real
              <input required inputMode="decimal" value={real} onChange={(e) => value(e.target.value)} />
            </label>
          )}
          <p>Diferença · {formatCents(delta)}</p>
          <label>
            Motivo
            <input required maxLength={500} value={reason} onChange={(e) => note(e.target.value)} />
          </label>
          {error && <p role="alert">{error}</p>}
          <Button loading={busy} disabled={!before || !delta}>
            {undo ? "Confirmar reversão" : "Registrar ajuste"}
          </Button>
        </form>
        <h3>Histórico de ajustes</h3>
        {!history.length && <p>Nenhum ajuste registrado.</p>}
        {history.map((a) => (
          <div key={a.id} className="break-words border-t pt-2">
            {a.effective_on} · {a.reason} · {formatCents(cents(a.delta))}
            {!a.reversal && !history.some((r) => r.reversal === a.id) && (
              <Button
                variant="outline"
                onClick={() => {
                  setUndo(a.id);
                  date(a.effective_on);
                  note("Reversão de ajuste");
                }}
              >
                Reverter
              </Button>
            )}
          </div>
        ))}
      </DialogContent>
    </Dialog>
  );
}
