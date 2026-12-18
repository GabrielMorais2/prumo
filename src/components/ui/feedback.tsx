import { AlertCircle, AlertTriangle, CheckCircle2, CircleDashed, Clock, Info, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const tones = {
  success: { icon: CheckCircle2, style: "border-success-mark/40 bg-success-mark/10 text-success" },
  error: { icon: AlertCircle, style: "border-expense-mark/40 bg-expense-mark/10 text-expense" },
  warning: { icon: AlertTriangle, style: "border-warning-mark/40 bg-warning-mark/10 text-warning" },
  info: { icon: Info, style: "border-info-mark/40 bg-info-mark/10 text-info" },
  neutral: { icon: Clock, style: "border-border bg-surface-secondary text-text-secondary" },
};

type Tone = keyof typeof tones;

export function Notice({ children, tone = "info", className }: { children: ReactNode; tone?: Exclude<Tone, "neutral">; className?: string }) {
  const { icon: Icon, style } = tones[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex items-start gap-2 rounded-card border px-3 py-2 text-body", style, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

const statusTones: Record<string, Tone> = {
  paid: "success", received: "success", posted: "success", completed: "success", active: "success",
  pending: "warning", partial: "warning", overdue: "error", forecast: "info", scheduled: "info", transferred: "info",
  charged: "info", refunded: "info", open: "info", closed: "neutral", paused: "warning",
  skipped: "neutral", historical: "neutral", cancelled: "neutral", ended: "neutral",
};

export function StatusBadge({ status, label }: { status: string; label: string }) {
  const { icon: Icon, style } = tones[statusTones[status] ?? "neutral"];
  return <span className={cn("inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-caption font-medium", style)}>
    <Icon className="size-3.5 shrink-0" aria-hidden />{label}
  </span>;
}

export function EmptyState({ title, description, action, icon: Icon = CircleDashed, className }: {
  title: string; description?: string; action?: ReactNode; icon?: LucideIcon; className?: string;
}) {
  return <div className={cn("grid justify-items-center gap-2 px-4 py-8 text-center", className)}>
    <Icon className="mb-1 size-10 text-icon" aria-hidden />
    <p className="text-card-title font-medium">{title}</p>
    {description && <p className="max-w-sm text-body text-muted-foreground">{description}</p>}
    {action}
  </div>;
}

export function LoadingSkeleton({ label = "Carregando…", className }: { label?: string; className?: string }) {
  return <div role="status" aria-label={label} className={cn("grid gap-4 sm:grid-cols-3", className)}>
    <span className="sr-only">{label}</span>
    {[0, 1, 2].map((item) => <div key={item} className="h-28 rounded-card border border-border bg-surface motion-safe:animate-pulse" aria-hidden />)}
  </div>;
}
