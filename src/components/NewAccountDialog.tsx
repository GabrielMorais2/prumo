"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FinanceSelect } from "@/components/FinanceSelect";
import { decimalInput } from "@/lib/money";
import { accountTypes, type Account } from "@/lib/types";

export type AccountWrite = Pick<Account, "name" | "type" | "include_available" | "include_net_worth"> & { initial_balance: string };

export default function NewAccountDialog({ account, onClose, onSave }: {
  account?: Account;
  onClose: () => void;
  onSave: (values: AccountWrite) => Promise<void>;
}) {
  const [type, setType] = useState<string>(account?.type ?? "checking");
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
        include_available: fields.has("available"), include_net_worth: fields.has("net-worth"),
      });
    } catch {
      setError("Não foi possível salvar a conta.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <DialogContent
      onEscapeKeyDown={(event) => { if (saving) event.preventDefault(); }}
      onInteractOutside={(event) => event.preventDefault()}
    >
      <DialogTitle className="text-lg font-semibold">{account ? "Editar conta" : "Nova conta"}</DialogTitle>
      <DialogDescription className="sr-only">Configure a conta e sua participação nos saldos.</DialogDescription>
      <form onSubmit={submit} className="mt-5 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="account-name">Nome</Label>
          <Input id="account-name" name="name" defaultValue={account?.name} maxLength={80} required disabled={saving} />
        </div>
        <FinanceSelect id="account-type" label="Tipo" value={type} onChange={setType} disabled={saving}
          options={Object.entries(accountTypes).map(([value, label]) => ({ value, label }))} />
        <div className="space-y-2">
          <Label htmlFor="account-balance">Saldo inicial (R$)</Label>
          <Input id="account-balance" name="balance" inputMode="decimal" placeholder="0,00" defaultValue={account?.initial_balance} disabled={saving} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="available" defaultChecked={account?.include_available ?? true} disabled={saving} /> Incluir no saldo disponível
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="net-worth" defaultChecked={account?.include_net_worth ?? true} disabled={saving} /> Incluir no patrimônio total
        </label>
        {error && <p role="alert" className="text-sm text-expense">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="submit" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
        </div>
      </form>
    </DialogContent>
  );
}
