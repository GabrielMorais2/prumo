"use client";

import { useState } from "react";
import CreditActionDialog from "@/components/CreditActionDialog";
import InstallmentDialog from "@/components/InstallmentDialog";
import NewTransactionDialog from "@/components/NewTransactionDialog";
import RecurrenceDialog from "@/components/RecurrenceDialog";
import { FinanceSelect } from "@/components/FinanceSelect";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { CreditCard, Invoice } from "@/lib/credit";
import type { Account, Category, EntryKind, TransactionWrite } from "@/lib/types";

export type EntryMode = "single" | "installment" | "recurring";
export type EntryPreset = { cardId?: string; mode?: EntryMode };
const kinds = [{ value:"expense",label:"Despesa" },{ value:"income",label:"Receita" },{ value:"transfer",label:"Transferência" }];
const modes = [{ value:"single",label:"Único" },{ value:"installment",label:"Parcelado" },{ value:"recurring",label:"Recorrente" }];

export default function GlobalEntryDialog({ preset, cards, invoices, accounts, categories, today, defaultDate, onClose, saveBank, onSaved }: {
  preset: EntryPreset;
  cards: CreditCard[]; invoices: Invoice[]; accounts: Account[]; categories: Category[];
  today: string; defaultDate:string; onClose:()=>void;
  saveBank:(entry:TransactionWrite)=>Promise<void>; onSaved:(mode:EntryMode,id?:string)=>void;
}) {
  const [kind,setKind]=useState<EntryKind>("expense");
  const [mode,setMode]=useState<EntryMode>(preset.mode??"single");
  const [source,setSource]=useState(preset.cardId?"card":"bank");
  const [cardId,setCardId]=useState(preset.cardId??cards.find((item)=>!item.archived_at)?.id??"");
  const [busy,setBusy]=useState(false);
  const credit=kind==="expense" && source==="card";
  const selectedCard=credit?cards.find((item)=>item.id===cardId&&!item.archived_at):undefined;
  const common={accounts,categories,onClose,embedded:true,onBusy:setBusy};
  const formKey=`${kind}:${mode}:${credit?cardId:"bank"}`;

  return (
    <DialogContent className="max-w-lg" onEscapeKeyDown={(event)=>{if(busy)event.preventDefault();}} onInteractOutside={(event)=>event.preventDefault()}>
      <DialogTitle className="text-lg font-semibold">Novo lançamento</DialogTitle>
      <DialogDescription className="sr-only">Selecione o tipo, a forma de pagamento e a frequência do lançamento.</DialogDescription>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <FinanceSelect id="global-kind" label="Tipo" value={kind} disabled={busy} options={kinds}
          onChange={(value)=>{
            setKind(value as EntryKind);
            if(value!=="expense")setSource("bank");
            if(value==="transfer"||(value==="income"&&mode==="installment"))setMode("single");
          }} />
        {kind==="expense"&&<FinanceSelect id="global-source" label="Forma de pagamento" value={source} disabled={busy} onChange={setSource}
          options={[{value:"bank",label:"Conta financeira"},{value:"card",label:"Cartão de crédito"}]}/>}
        {kind!=="transfer"&&<FinanceSelect id="global-mode" label="Lançamento" value={mode} disabled={busy}
          onChange={(value)=>setMode(value as EntryMode)} options={modes.filter((item)=>kind==="expense"||item.value!=="installment")}/>}
        {credit&&<FinanceSelect id="global-card" label="Cartão" value={cardId} disabled={busy} onChange={setCardId}
          options={cards.filter((item)=>!item.archived_at).map((item)=>({value:item.id,label:item.name}))}/>}
      </div>
      {credit&&!selectedCard ? (
        <div className="mt-4 space-y-3"><p className="text-sm text-muted-foreground">Cadastre um cartão ativo para lançar compras.</p>
          <Button variant="outline" onClick={onClose}>Fechar</Button></div>
      ) : mode==="installment" ? (
        <InstallmentDialog key={formKey} {...common} action={{type:"create",cardId:selectedCard?.id}} cards={cards} invoices={invoices}
          today={today} onSaved={(id)=>onSaved("installment",id)}/>
      ) : mode==="recurring"&&kind!=="transfer" ? (
        <RecurrenceDialog key={formKey} {...common} action={{type:"create",kind,cardId:selectedCard?.id}} today={today} onSaved={()=>onSaved("recurring")}/>
      ) : selectedCard ? (
        <CreditActionDialog key={formKey} {...common} action={{type:"purchase",card:selectedCard}} today={defaultDate} onSaved={()=>onSaved("single")}/>
      ) : (
        <NewTransactionDialog key={formKey} {...common} forcedKind={kind} defaultDate={defaultDate} mode="new"
          onSave={async(entry)=>{await saveBank(entry);onSaved("single");}}/>
      )}
    </DialogContent>
  );
}
