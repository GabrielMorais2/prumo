"use client";

import { useState } from "react";
import CreditActionDialog from "@/components/CreditActionDialog";
import InstallmentDialog from "@/components/InstallmentDialog";
import NewTransactionDialog from "@/components/NewTransactionDialog";
import RecurrenceDialog from "@/components/RecurrenceDialog";
import {
  EntryDraftProvider,
  EntryForm,
  EntryActions,
  EntryPicker,
  EntrySegment,
  FinancialEntryFrame,
  cardOption,
  entryKinds,
  entryModes,
  entrySources,
} from "@/components/FinancialEntryForm";
import { Notice } from "@/components/ui/feedback";
import { currentCycle } from "@/lib/credit";
import type { BudgetEntry } from "@/lib/budgets";
import type { GoalEntryOptions } from "@/lib/financial-goals";
import type { Position } from "@/lib/investments";
import type { CreditCard, Invoice } from "@/lib/credit";
import type { Account, Category, EntryKind, TransactionWrite } from "@/lib/types";

export type EntryMode = "single" | "installment" | "recurring";
import type { Preferences } from "@/lib/personal";
export type EntryPreset = {
  sourcePosition?: string;
  destinationPosition?: string;
  fee?: string;
  realizedReturn?: string;
  duplicate?: boolean;
  notes?: string;
  cardId?: string;
  mode?: EntryMode;
  kind?: EntryKind;
  sourceId?: string;
  destinationId?: string;
  investmentReturn?: boolean;
  goalEntry?: GoalEntryOptions;
  description?: string;
  amount?: string;
  categoryId?: string;
  paymentMethod?: string;
};

export default function GlobalEntryDialog({
  preferences,
  preset,
  cards,
  invoices,
  accounts,
  positions,
  categories,
  balances,
  today,
  defaultDate,
  onClose,
  saveBank,
  onSaved,
}: {
  preferences: Preferences;
  preset: EntryPreset;
  cards: CreditCard[];
  invoices: Invoice[];
  accounts: Account[];
  positions: Position[];
  categories: Category[];
  balances?: { account_id: string; accumulated: string }[];
  today: string;
  defaultDate: string;
  onClose: () => void;
  saveBank: (entry: TransactionWrite) => Promise<string | undefined>;
  onSaved: (mode: EntryMode, id?: string, budgetEntry?: BudgetEntry) => void;
}) {
  const [kind, setKind] = useState<EntryKind>(preset.kind ?? "expense");
  const [mode, setMode] = useState<EntryMode>(preset.mode ?? "single");
  const preferredCard = cards.find((c) => !c.archived_at && c.id === preferences.card)?.id;
  const preferredAccount =
    kind !== "transfer" ? accounts.find((a) => !a.archived_at && a.id === preferences[kind])?.id : undefined;
  const draft = { ...(preset.kind === kind || !preset.kind ? preset : {}) };
  const [source, setSource] = useState(
    preset.cardId || (!preset.kind && preferences.method === "credit" && preferredCard) ? "card" : "bank",
  );
  const [cardId, setCardId] = useState(
    preset.cardId ?? preferredCard ?? cards.find((item) => !item.archived_at)?.id ?? "",
  );
  const [busy, setBusy] = useState(false);
  const credit = kind === "expense" && source === "card";
  const selectedCard = credit ? cards.find((item) => item.id === cardId && !item.archived_at) : undefined;
  function restore(id: string) {
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>(`#${id} input:checked`)?.focus({ preventScroll: true }),
    );
  }
  const configuration = (
    <div className="grid gap-3">
      {kind === "expense" && (
        <EntrySegment
          id="global-source"
          label="Forma de pagamento"
          value={source}
          disabled={busy}
          options={entrySources}
          onChange={(value) => {
            setSource(value);
            restore("global-source");
          }}
        />
      )}
      {credit && (
        <EntryPicker
          id="global-card"
          label="Cartão da compra"
          value={cardId}
          disabled={busy}
          onChange={(value) => {
            setCardId(value);
            requestAnimationFrame(() => document.getElementById("global-card")?.focus({ preventScroll: true }));
          }}
          options={cards
            .filter((item) => !item.archived_at)
            .map((item) =>
              cardOption(
                item,
                invoices.find(
                  (invoice) =>
                    invoice.card_id === item.id && invoice.cycle_month === currentCycle(item, today, invoices),
                ),
              ),
            )}
        />
      )}
      <EntrySegment
        id="global-mode"
        label="Frequência do lançamento"
        value={mode}
        disabled={busy || Boolean(preset.goalEntry)}
        options={entryModes.filter((item) => kind === "expense" || item.value !== "installment")}
        onChange={(value) => {
          setMode(value as EntryMode);
          restore("global-mode");
        }}
      />
    </div>
  );
  const common = { accounts, categories, onClose, embedded: true, onBusy: setBusy, configuration };
  const formKey = `${kind}:${mode}:${credit ? cardId : "bank"}`;

  return (
    <EntryDraftProvider balances={balances}>
      <FinancialEntryFrame
        saving={busy}
        onClose={onClose}
        title="Novo lançamento"
        description="Registre uma movimentação nas suas finanças."
        header={
          <EntrySegment
            id="global-kind"
            label="Tipo de movimentação"
            value={kind}
            options={entryKinds}
            showLabel={false}
            disabled={busy || Boolean(preset.goalEntry)}
            onChange={(value) => {
              setKind(value as EntryKind);
              if (value !== "expense" && mode === "installment") setMode("single");
            }}
          />
        }
      >
        {credit && !selectedCard ? (
          <EntryForm onSubmit={(event) => event.preventDefault()}>
            {configuration}
            <Notice>Cadastre um cartão ativo para lançar compras.</Notice>
            <EntryActions saving={false} label="Adicionar despesa" submitDisabled />
          </EntryForm>
        ) : mode === "installment" ? (
          <InstallmentDialog
            key={formKey}
            {...common}
            action={{ type: "create", accountId: preferredAccount, cardId: selectedCard?.id }}
            cards={cards}
            invoices={invoices}
            today={today}
            onSaved={(id) => onSaved("installment", id, { id, source: "installment" })}
          />
        ) : mode === "recurring" ? (
          <RecurrenceDialog
            key={formKey}
            {...common}
            action={{
              type: "create",
              accountId: preferredAccount,
              method: preferences.method === "credit" ? undefined : (preferences.method ?? undefined),
              kind,
              cardId: selectedCard?.id,
              destinationId: preset.destinationId,
            }}
            today={today}
            onSaved={(id) =>
              onSaved("recurring", undefined, kind === "expense" && id ? { id, source: "recurring" } : undefined)
            }
          />
        ) : selectedCard ? (
          <CreditActionDialog
            key={formKey}
            {...common}
            action={{ type: "purchase", card: selectedCard, preset: draft }}
            today={defaultDate}
            onSaved={(id) => onSaved("single", undefined, id ? { id, source: "entry" } : undefined)}
          />
        ) : (
          <NewTransactionDialog
            key={formKey}
            {...common}
            positions={positions}
            preset={{
              ...draft,
              sourceId: draft.sourceId ?? preferredAccount,
              paymentMethod:
                draft.paymentMethod ??
                (preferences.method === "credit" ? undefined : (preferences.method ?? undefined)),
            }}
            forcedKind={kind}
            defaultDate={defaultDate}
            mode="new"
            onSave={async (entry) => {
              const id = await saveBank(entry);
              onSaved("single", undefined, entry.kind === "expense" && id ? { id, source: "entry" } : undefined);
            }}
          />
        )}
      </FinancialEntryFrame>
    </EntryDraftProvider>
  );
}
