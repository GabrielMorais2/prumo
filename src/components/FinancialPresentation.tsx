import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { formatCents } from "@/lib/money";

const tones = {
  brand: "bg-primary-subtle text-primary-ink",
  balance: "bg-primary-subtle text-primary-ink dark:bg-transfer-mark/15 dark:text-transfer-mark",
  credit: "bg-primary-subtle text-primary-ink dark:bg-secondary-mark/15 dark:text-secondary-mark",
  income: "bg-income-mark/15 text-income dark:text-income-mark",
  expense: "bg-expense-mark/15 text-expense dark:text-expense-mark",
  transfer: "bg-transfer-mark/15 text-transfer",
  neutral: "bg-surface-secondary text-icon",
};

export function FinancialValue({ value, large, className }: { value: bigint; large?: boolean; className?: string }) {
  return <span data-money className={cn("block break-words font-semibold tabular-nums", large ? "text-value-lg" : "text-value", className)}>{formatCents(value)}</span>;
}

export function FinancialSummaryCard({ label, value, icon: Icon, tone = "brand", children, compact, action }: {
  label: string; value: bigint; icon: LucideIcon; tone?: keyof typeof tones; children?: ReactNode; compact?: boolean; action?: () => void;
}) {
  return (
    <Card className="p-5">
      <div className="flex items-center gap-3">
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-control", tones[tone])}><Icon className="size-5" aria-hidden strokeWidth={1.75} /></span>
        {action ? <Button variant="link" className="h-auto whitespace-normal p-0 text-left" onClick={action}>{label}</Button> : <span className="text-card-title font-medium">{label}</span>}
      </div>
      <FinancialValue className="mt-3" value={value} large={!compact} />
      {children && <div className="mt-1 space-y-1 text-caption text-muted-foreground">{children}</div>}
    </Card>
  );
}

export function MonthSelector({ label, onPrevious, onNext, value, onChange }: { label: string; onPrevious: () => void; onNext: () => void; value?:string; onChange?:(value:string)=>void }) {
  return <div className="inline-flex items-center gap-1 rounded-popover border border-border bg-surface p-1 shadow-card">
    <Button type="button" variant="ghost" size="icon" aria-label="Mês anterior" onClick={onPrevious}><ChevronLeft aria-hidden /></Button>
    {onChange?<input type="month" aria-label="Mês e ano" className="min-w-28 max-w-44 rounded-control bg-surface px-1 text-label font-medium tabular-nums"
      value={value} onChange={(event)=>{if(event.target.value)onChange(event.target.value)}} />:
      <span className="min-w-28 text-center text-label font-medium tabular-nums" aria-live="polite">{label}</span>}
    <Button type="button" variant="ghost" size="icon" aria-label="Próximo mês" onClick={onNext}><ChevronRight aria-hidden /></Button>
  </div>;
}
