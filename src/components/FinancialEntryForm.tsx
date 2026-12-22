"use client";

import { createContext,useContext,useRef,useState,type ComponentProps,type ReactNode,type FormEvent } from "react";
import { ArrowDownLeft,ArrowLeftRight,ArrowUpRight,Check,ChevronDown,ChevronRight,CreditCard,Layers,List,Repeat2,Search,Wallet,X } from "lucide-react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { FinanceSelect,type Option } from "@/components/FinanceSelect";
import { Button } from "@/components/ui/button";
import { Dialog,DialogContent,DialogDescription,DialogTitle,DialogTrigger } from "@/components/ui/dialog";
import { useConfirmation } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cents,formatCents,formatMoneyInput } from "@/lib/money";
import type { Account,Category } from "@/lib/types";
import type { CreditCard as Card,Invoice } from "@/lib/credit";

const Interaction=createContext({ mark:()=>{}, close:()=>{} });
type Draft={fields:Record<string,string>;balances:ReadonlyMap<string,string>;write:(key:string,value:string)=>void};
const DraftContext=createContext<Draft|null>(null);

export function EntryDraftProvider({children,balances=[]}:{children:ReactNode;balances?:{account_id:string;accumulated:string}[]}){
  const [fields,setFields]=useState<Record<string,string>>({});
  return <DraftContext.Provider value={{fields,balances:new Map(balances.map((item)=>[item.account_id,item.accumulated])),write:(key,value)=>setFields((old)=>old[key]===value?old:{...old,[key]:value})}}>{children}</DraftContext.Provider>;
}

export function useEntryDraft(key:string,initial:string){
  const draft=useContext(DraftContext);
  const [local,setLocal]=useState<Record<string,string>>({});
  const value=draft?.fields[key]??local[key]??initial;
  function setValue(next:string){
    if(draft)draft.write(key,next);
    else setLocal((previous)=>({...previous,[key]:next}));
  }
  return [value,setValue] as const;
}

export function EntryText({draftKey,defaultValue,...props}:ComponentProps<typeof Input>&{draftKey:string;defaultValue?:string|number}){
  const [value,setValue]=useEntryDraft(draftKey,String(defaultValue??""));
  return <Input {...props} value={value} onChange={(event)=>setValue(event.target.value)} />;
}

export function EntryNotes({id,defaultValue,name="notes",label="Observações"}:{id:string;defaultValue?:string;name?:string;label?:string}){
  const [value,setValue]=useEntryDraft(name,defaultValue??"");
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label>
    <textarea id={id} name={name} value={value} onChange={(event)=>setValue(event.target.value)} maxLength={2000}
      className="field-control min-h-20 py-2 text-body" placeholder="Acrescente um detalhe, se precisar." />
  </div>;
}

export function FinancialEntryFrame({embedded,title,description,saving,onClose,header,children}:{
  embedded?:boolean;title:string;description:string;saving:boolean;onClose:()=>void;header?:ReactNode;children:ReactNode;
}){
  const confirm=useConfirmation();
  const dirty=useRef(false);
  const reopening=useRef(false);
  const titleRef=useRef<HTMLHeadingElement>(null);
  const opener=useRef<HTMLElement|null>(null);
  if(embedded)return <>{children}</>;
  async function close(){
    if(saving||reopening.current)return;
    if(dirty.current){
      reopening.current=true;
      const discard=await confirm({title:"Descartar alterações?",description:"Os dados preenchidos neste formulário serão perdidos.",destructive:true,label:"Descartar"});
      reopening.current=false;
      if(!discard)return;
    }
    onClose();
  }
  const mark=()=>{dirty.current=true};
  return <DialogContent appearance="entry" dismissible={false}
    onEscapeKeyDown={(event)=>{event.preventDefault();void close()}}
    onInteractOutside={(event)=>event.preventDefault()}
    onOpenAutoFocus={(event)=>{if(document.activeElement instanceof HTMLElement)opener.current=document.activeElement;event.preventDefault();titleRef.current?.focus()}}
    onCloseAutoFocus={(event)=>{if(opener.current?.isConnected&&!opener.current.closest('[role="dialog"]')){event.preventDefault();opener.current.focus()}}}>
    <Interaction.Provider value={{mark,close:()=>void close()}}>
      <header className="entry-header">
        <div className="min-w-0"><DialogTitle ref={titleRef} tabIndex={-1} className="pr-0 outline-none">{title}</DialogTitle>
          <DialogDescription className="mt-1 text-caption text-muted-foreground">{description}</DialogDescription></div>
        <Button type="button" size="icon" variant="ghost" aria-label="Fechar formulário" disabled={saving} onClick={()=>void close()}><X aria-hidden /></Button>
      </header>
      <div className="entry-scroll" onChangeCapture={mark} onInputCapture={mark} onClickCapture={(event)=>{
        if(event.target instanceof Element&&event.target.closest("[data-entry-change]"))mark();
      }}>
        {header&&<div className="entry-top">{header}</div>}
        {children}
      </div>
    </Interaction.Provider>
  </DialogContent>;
}

export function EntryForm({children,onSubmit}:{children:ReactNode;onSubmit:(event:FormEvent<HTMLFormElement>)=>void|Promise<void>}){
  const submitting=useRef(false);
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(submitting.current)return;
    submitting.current=true;
    try{await onSubmit(event)}finally{submitting.current=false}
  }
  return <form className="entry-form" onSubmit={submit}>{children}</form>;
}

export function EntryActions({saving,label,back="Cancelar",submitDisabled=false,destructive=false}:{saving:boolean;label:string;back?:string;submitDisabled?:boolean;destructive?:boolean}){
  const {close}=useContext(Interaction);
  return <div className="entry-actions">
    <Button type="button" variant="ghost" disabled={saving} onClick={close}>{back}</Button>
    <Button type="submit" variant={destructive?"destructive":"default"} disabled={submitDisabled} loading={saving} className="min-w-0 gap-2">{!saving&&<Check aria-hidden />}{saving?"Salvando…":label}</Button>
  </div>;
}

export function EntryOptions({children,label="Opções adicionais"}:{children:ReactNode;label?:string}){
  return <details className="entry-options" onInvalidCapture={(event)=>{event.currentTarget.open=true}}>
    <summary><ChevronRight size={15} aria-hidden />{label}</summary>
    <div className="entry-options-body">{children}</div>
  </details>;
}

export function EntrySection({title,children}:{title:string;children:ReactNode}){
  return <section className="entry-section"><h3 className="text-label font-semibold">{title}</h3>{children}</section>;
}

export function CurrencyInput({id,name,label,value,onValue,required=false,error}:{id:string;name:string;label:string;value:string;
  onValue:(value:string)=>void;required?:boolean;error?:string}){
  const [focused,setFocused]=useState(false);
  const {mark}=useContext(Interaction);
  const display=focused?value:value&&typeof document!=="undefined"&&document.documentElement.classList.contains("privacy-mode")?"••••":formatMoneyInput(value);
  return <div className="entry-currency">
    <Label htmlFor={id} required={required}>{label}</Label>
    <div className="entry-currency-control" data-long={display.length>12?true:undefined} data-invalid={Boolean(error)}>
      <span aria-hidden>R$</span>
      <input type="hidden" name={name} value={value}/><input id={id} value={display} required={required} aria-invalid={Boolean(error)} aria-describedby={error?`${id}-error`:undefined} autoComplete="off" inputMode="decimal" placeholder="0,00"
        onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}
        onChange={(event)=>{mark();onValue(event.target.value)}} />
    </div>
    {error&&<p id={`${id}-error`} role="alert" className="mt-2 text-caption text-expense">{error}</p>}
  </div>;
}

export function EntryAmount({id,name,label,defaultValue="",draftKey="amount",required=true,error}:{
  id:string;name:string;label:string;defaultValue?:string|number;draftKey?:string;required?:boolean;error?:string;
}){
  const [value,setValue]=useEntryDraft(draftKey,String(defaultValue));
  return <CurrencyInput id={id} name={name} label={label} value={value} onValue={setValue} required={required} error={error} />;
}

const icons={expense:ArrowDownLeft,income:ArrowUpRight,transfer:ArrowLeftRight,bank:Wallet,card:CreditCard,single:List,installment:Layers,recurring:Repeat2};
type Choice=Omit<Option,"icon">&{glyph?:keyof typeof icons;tone?:"expense"|"income"|"transfer"};
export const entryKinds:Choice[]=[
  {value:"expense",label:"Despesa",glyph:"expense",tone:"expense"},
  {value:"income",label:"Receita",glyph:"income",tone:"income"},
  {value:"transfer",label:"Transferência",glyph:"transfer",tone:"transfer"},
];
export const entrySources:Choice[]=[{value:"bank",label:"Conta financeira",glyph:"bank"},{value:"card",label:"Cartão de crédito",glyph:"card"}];
export const entryModes:Choice[]=[{value:"single",label:"Único",glyph:"single"},{value:"installment",label:"Parcelado",glyph:"installment"},{value:"recurring",label:"Recorrente",glyph:"recurring"}];

export function EntrySegment({id,label,value,options,onChange,disabled,showLabel=true}:{
  id:string;label:string;value:string;options:Choice[];onChange:(value:string)=>void;disabled?:boolean;showLabel?:boolean;
}){
  const {mark}=useContext(Interaction);
  return <fieldset className="entry-segment-group" disabled={disabled} id={id}>
    <legend className={showLabel?"text-label font-medium":"sr-only"}>{label}</legend>
    <div className="entry-segment" data-count={options.length}>
      {options.map((option)=>{
        const Icon=option.glyph?icons[option.glyph]:undefined;
        return <label key={option.value}>
          <input className="peer sr-only" type="radio" name={id} value={option.value} checked={value===option.value}
            onChange={()=>{mark();onChange(option.value)}} />
          <span className="entry-segment-option" data-tone={option.tone}>{Icon&&<Icon size={16} aria-hidden />}{option.label}</span>
        </label>;
      })}
    </div>
  </fieldset>;
}

type RichOption=Option&{account?:boolean};
export function EntryPicker({id,label,value,options:source,onChange,disabled}:{
  id:string;label:string;value:string;options:RichOption[];onChange:(value:string)=>void;disabled?:boolean;
}){
  const {mark}=useContext(Interaction);
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState("");
  const balances=useContext(DraftContext)?.balances;
  const options=source.map((row)=>{
    const balance=row.account?balances?.get(row.value):undefined;
    return balance===undefined?row:{...row,secondary:[row.secondary,formatCents(cents(balance))].filter(Boolean).join(" · ")};
  });
  const selected=options.find((row)=>row.value===value);
  function select(value:string){mark();onChange(value);}
  if(options.length<9)return <FinanceSelect id={id} label={label} value={selected?value:""} onChange={select} options={options} disabled={disabled} />;
  const normalize=(value:string)=>value.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLocaleLowerCase("pt-BR");
  const visible=options.filter((row)=>normalize([row.label,row.secondary].join(" ")).includes(normalize(query.trim())));
  return <div className="min-w-0 space-y-2">
    <Label htmlFor={id}>{label}</Label>
    <Dialog open={open} onOpenChange={(value)=>{setOpen(value);if(!value)setQuery("")}}>
      <DialogTrigger asChild><button id={id} type="button" disabled={disabled} className="field-control flex w-full items-center gap-2 text-left text-body">
        {selected?.icon}<span className="min-w-0 flex-1 truncate">{selected?.label??"Selecione"}{selected?.secondary&&<small className="ms-2 text-muted-foreground">{selected.secondary}</small>}</span><ChevronDown className="size-4 shrink-0 text-icon" aria-hidden />
      </button></DialogTrigger>
      <DialogContent stacked className="max-w-md">
        <DialogTitle>{label}</DialogTitle><DialogDescription className="sr-only">Pesquise e selecione uma opção.</DialogDescription>
        <div className="relative mt-4"><Search className="absolute left-3 top-3 size-4 text-icon" aria-hidden />
          <Input className="pl-9" aria-label={`Buscar ${label.toLocaleLowerCase("pt-BR")}`} placeholder="Buscar" value={query} onChange={(event)=>setQuery(event.target.value)} />
        </div>
        <div className="mt-2 max-h-64 space-y-1 overflow-auto" aria-label="Resultados da busca">
          {visible.map((row)=><button key={row.value} type="button" aria-pressed={row.value===value} className="entry-picker-row"
            onClick={()=>{select(row.value);setOpen(false)}}>
            {row.icon}<span className="min-w-0 flex-1">{row.label}{row.secondary&&<small className="block text-muted-foreground">{row.secondary}</small>}</span>
            {row.value===value&&<Check size={16} aria-hidden />}
          </button>)}
          {!visible.length&&<p className="px-3 py-4 text-sm text-muted-foreground">Nenhuma opção corresponde à busca.</p>}
        </div>
      </DialogContent>
    </Dialog>
  </div>;
}

export function categoryOption(category:Category,parent?:Category):RichOption{
  return {value:category.id,label:category.name,secondary:parent?.name,icon:<CategoryIcon category={category} />};
}
export function accountOption(account:Account):RichOption{
  return {value:account.id,label:account.name,account:true,secondary:account.institution||undefined,icon:<Wallet size={16} className="shrink-0 text-primary-ink" aria-hidden />};
}
export function cardOption(card:Card,invoice?:Invoice):RichOption{
  const cycle=invoice?`Fatura ${formatCents(cents(invoice.remaining))}`:undefined;
  return {value:card.id,label:card.name,secondary:[card.institution,cycle].filter(Boolean).join(" · ")||undefined,
    icon:<CreditCard size={16} className="shrink-0" style={{color:card.color}} aria-hidden />};
}
