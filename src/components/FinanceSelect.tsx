"use client";

import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type Option = { value: string; label: string; secondary?:string; icon?:ReactNode };

export function FinanceSelect({ id, label, value, onChange, options, disabled, hideLabel }: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  disabled?: boolean;
  hideLabel?: boolean;
}) {
  return (
    <div className={hideLabel?"min-w-0":"min-w-0 space-y-2"}>
      <Label htmlFor={id} className={hideLabel?"sr-only":undefined}>{label}</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled || !options.length}>
        <SelectTrigger id={id}><SelectValue placeholder="Selecione" /></SelectTrigger>
        <SelectContent>
          {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.icon||option.secondary?<span className="flex min-w-0 items-center gap-2 text-left">{option.icon}<span className="min-w-0 truncate">{option.label}{option.secondary&&<small className="ms-2 text-muted-foreground">{option.secondary}</small>}</span></span>:option.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}
