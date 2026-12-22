"use client";
import { useState, useEffect } from "react";
import { Bell, Check, X, CreditCard, Wallet, Target, ChartPie } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";
import { activeAlerts, type Alert } from "@/lib/alerts";
import { readPages } from "@/lib/credit";
export default function NotificationCenter({ items, muted, user }: { items: Alert[]; muted: string[]; user: string }) {
  type Seen = {
    event: string;
    dismissed: boolean;
    title: string;
    detail: string;
    alert_group: string;
    seen_at: string;
  };
  const [history, setHistory] = useState<Seen[]>([]);
  const [seen, set] = useState<Map<string, boolean>>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void readPages<Seen>((from, to) =>
      supabase
        .from("prumo_reads")
        .select("event,dismissed,title,detail,alert_group,seen_at")
        .order("seen_at", { ascending: false })
        .order("event")
        .range(from, to),
    )
      .then((rows) => {
        if (live) setHistory(rows);
        if (live) set(new Map(rows.map((r) => [r.event, r.dismissed])));
      })
      .catch(() => setError("Falha ao consultar leituras."));
    return () => {
      live = false;
    };
  }, [user]);
  const alerts = activeAlerts(items, muted, new Set([...(seen ?? [])].filter(([, v]) => v).map(([id]) => id))).sort(
    (a, b) => Number(seen?.has(a.id)) - Number(seen?.has(b.id)),
  );
  const recent = history
    .filter((h) => !seen?.get(h.event) && !muted.includes(h.alert_group) && !items.some((a) => a.id === h.event))
    .slice(0, 10);
  const unread = seen ? alerts.filter((a) => !seen.has(a.id)).length : 0;
  async function mark(rows: Alert[], dismissed = false, url?: string) {
    setBusy(true);
    const { error } = await supabase.from("prumo_reads").upsert(
      rows.map((a) => ({
        user_id: user,
        event: a.id,
        title: a.title,
        detail: a.detail,
        alert_group: a.group,
        dismissed,
      })),
      { ignoreDuplicates: !dismissed },
    );
    setBusy(false);
    if (error) return setError("Não foi possível salvar a leitura.");
    set((prev) => new Map([...(prev ?? []), ...rows.map((a) => [a.id, dismissed] as const)]));
    setError("");
    if (url) location.assign(url);
  }
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          className="relative"
          variant="outline"
          size="icon"
          aria-label={"Notificações, " + unread + " não lidas"}
        >
          <Bell />
          {unread > 0 && (
            <span className="absolute -right-1 -top-1 rounded-full bg-expense px-1.5 text-xs text-white">{unread}</span>
          )}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogTitle>Notificações</DialogTitle>
        {error && <p role="alert">{error}</p>}
        {!seen && !error && "Consultando…"}
        {unread > 0 && (
          <Button variant="outline" disabled={busy} onClick={() => mark(alerts.filter((a) => !seen?.has(a.id)))}>
            Marcar todas como lidas
          </Button>
        )}
        {seen && !alerts.length && <p>Nenhum alerta ativo. Você pode ajustar os avisos em Configurações.</p>}
        {seen &&
          alerts.map((a) => {
            const Icon =
              a.group === "card" ? CreditCard : a.group === "goal" ? Target : a.group === "budget" ? ChartPie : Wallet;
            return (
              <div
                key={a.id}
                className={"flex items-center gap-1 rounded-control p-2 " + (seen.has(a.id) ? "" : "bg-primary-subtle")}
              >
                <Icon className="size-4 shrink-0" />
                <button
                  disabled={busy}
                  className="min-w-0 flex-1 break-words p-2 text-left text-sm"
                  onClick={() => mark([a], false, a.url)}
                >
                  <strong>{a.title}</strong>
                  <span className="block">{a.detail}</span>
                </button>
                {!seen.has(a.id) && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={"Marcar como lida " + a.title}
                    disabled={busy}
                    onClick={() => mark([a])}
                  >
                    <Check />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={"Dispensar " + a.title}
                  disabled={busy}
                  onClick={() => mark([a], true)}
                >
                  <X />
                </Button>
              </div>
            );
          })}
        {recent.length > 0 && (
          <details>
            <summary className="cursor-pointer">Leituras recentes sem alerta ativo</summary>
            {recent.map((h) => (
              <p className="mt-2 text-sm" key={h.event}>
                {h.title} · {h.detail} · {h.seen_at.slice(0, 10)}
              </p>
            ))}
          </details>
        )}
      </DialogContent>
    </Dialog>
  );
}
