"use client";

import { useState, type FormEvent } from "react";
import { Notice } from "@/components/ui/feedback";
import { EntryActions,EntryAmount,EntryForm,EntryNotes,EntryOptions,EntryPicker,EntrySection,FinancialEntryFrame } from "@/components/FinancialEntryForm";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { decimalInput } from "@/lib/money";
import { accountTypes, type Account } from "@/lib/types";

export type AccountWrite = Pick<Account, "name" | "type" | "include_available" | "include_net_worth" | "institution" | "initial_on" | "color" | "icon" | "notes" | "liquidity" | "restricted" | "investment_mode"> & { initial_balance: string };

export default function NewAccountDialog({ account, wallet = false, today, onClose, onSave }: {
  account?: Account;
  wallet?: boolean;
  today: string;
  onClose: () => void;
  onSave: (values: AccountWrite) => Promise<void>;
}) {
  const [type, setType] = useState<string>(account?.type ?? (wallet ? "investment" : "checking"));
  const [restricted, setRestricted] = useState(account?.restricted ?? false);
  const [available, setAvailable] = useState(account?.include_available ?? !wallet);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get("name")).trim();
    const initial_balance = decimalInput(String(fields.get("balance")).trim() || "0");
    if (!name || initial_balance === null) {
      setError("Informe um nome e um saldo inicial com até duas casas decimais.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      await onSave({
        name, initial_balance, type: type as Account["type"],
        include_available: available && !restricted, include_net_worth: fields.has("net-worth"),
        institution: String(fields.get("institution") ?? "").trim(),
        initial_on: String(fields.get("initial-on") ?? "") || null,
        color: String(fields.get("color")),
        icon: String(fields.get("icon")),
        liquidity: String(fields.get("liquidity") ?? "").trim(),
        notes: String(fields.get("notes") ?? "").trim(),
        restricted, investment_mode: type === "investment" && fields.get("mode") === "positions" ? "positions" : "consolidated",
      });
    } catch (error) {
      setError((error as { code?: string; message?: string }).code === "22023" ? (error as { message: string }).message : "Não foi possível salvar a conta.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <FinancialEntryFrame saving={saving} onClose={onClose}
      title={wallet ? account ? "Editar carteira" : "Nova carteira" : account ? "Editar conta" : "Nova conta"}
      description="Configure o saldo inicial e a participação nos totais.">
      <EntryForm onSubmit={submit}>
      <fieldset disabled={saving} className="grid gap-4">
        <EntryAmount id="account-balance" name="balance" label="Saldo inicial" defaultValue={account?.initial_balance} required={false} />
        <div className="space-y-2">
          <Label htmlFor="account-name">Nome</Label>
          <Input id="account-name" name="name" defaultValue={account?.name} maxLength={80} required disabled={saving} />
        </div>
        <EntryPicker id="account-type" label="Tipo" value={type} onChange={(value) => { setType(value); if (value === "investment" && !account) setAvailable(false); }} disabled={saving || wallet}
          options={Object.entries(accountTypes).map(([value, label]) => ({ value, label }))} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0 space-y-2"><Label htmlFor="account-institution">Instituição</Label><Input id="account-institution" name="institution" maxLength={80} defaultValue={account?.institution} /></div>
          <div className="min-w-0 space-y-2"><Label htmlFor="account-reference">Data do saldo inicial</Label><Input id="account-reference" name="initial-on" type="date" required={type === "investment" && !account} defaultValue={account?.initial_on ?? (account ? "" : today)} /></div>
        </div>
        <EntryOptions label="Aparência e notas">
          <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0 space-y-2"><Label htmlFor="account-color">Cor</Label><Input id="account-color" name="color" type="color" defaultValue={account?.color ?? "#6366f1"} /></div>
          <div className="min-w-0 space-y-2"><Label htmlFor="account-icon">Ícone</Label><select id="account-icon" name="icon" className="field-control" defaultValue={account?.icon ?? "wallet"}>
            <option value="wallet">Carteira</option><option value="landmark">Instituição</option><option value="chart">Investimento</option><option value="lock">Reserva</option>
          </select></div>
          </div>
          <EntryNotes id="account-notes" label={type==="investment"?"Notas da carteira":"Notas da conta"} defaultValue={account?.notes} />
        </EntryOptions>
        {type === "investment" && <div className="space-y-2"><Label htmlFor="account-mode">Controle de saldo</Label>
          <select id="account-mode" name="mode" className="field-control" defaultValue={account?.investment_mode ?? "consolidated"}>
            <option value="consolidated">Saldo consolidado</option><option value="positions">Posições e caixa da carteira</option>
          </select>
          <p className="mt-1 text-xs text-muted-foreground">Em carteiras detalhadas, informe no saldo inicial somente o caixa sem posição.</p>
        </div>}
        <div className="space-y-2"><Label htmlFor="account-liquidity">Liquidez</Label><Input id="account-liquidity" name="liquidity" maxLength={140} defaultValue={account?.liquidity} /></div>
        <EntrySection title="Participação nos saldos">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={restricted} onChange={(event) => setRestricted(event.target.checked)} disabled={saving} /> Liquidez restrita
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={available && !restricted} onChange={(event) => setAvailable(event.target.checked)} disabled={saving || restricted} /> Incluir no saldo disponível
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="net-worth" defaultChecked={account?.include_net_worth ?? true} disabled={saving} /> Incluir no patrimônio total
        </label>
        </EntrySection>
      </fieldset>
      {error&&<div className="mt-3"><Notice tone="error">{error}</Notice></div>}
      <EntryActions saving={saving} label={account?"Salvar alterações":wallet?"Criar carteira":"Criar conta"} />
      </EntryForm>
    </FinancialEntryFrame>
  );
}
