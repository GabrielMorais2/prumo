"use client";
import { useEffect, useMemo, useState } from "react";
import { Bell, Check, CreditCard as CardIcon, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { type CreditCard, type Invoice } from "@/lib/credit";
import type { Transaction } from "@/lib/types";

type Alert={id:string;title:string;detail:string;kind:"expense"|"income"|"card";target:"transactions"|"cards"};
type NoticeTransaction=Pick<Transaction,"id"|"description"|"kind"|"status"|"date"|"due_date">;
export default function NotificationCenter({transactions,invoices,cards,today,onNavigate}:{transactions:NoticeTransaction[];invoices:Invoice[];cards:CreditCard[];today:string;onNavigate:(target:"transactions"|"cards")=>void}){
 const [read,setRead]=useState<string[]>([]);const [open,setOpen]=useState(false);
 useEffect(()=>{try{setRead(JSON.parse(localStorage.getItem("prumo:notification-read")??"[]"))}catch{setRead([])}},[]);
 const alerts=useMemo(()=>{
  const days=(date:string)=>Math.round((Date.parse(`${date}T12:00:00Z`)-Date.parse(`${today}T12:00:00Z`))/86400000);
  const entries:Alert[]=transactions.flatMap((row)=>{
   if(row.status!=="pending"&&row.status!=="forecast")return[];const due=row.due_date??row.date;const delta=days(due);if(delta>3)return[];
   const income=row.kind==="income";return[{id:`entry:${row.id}:${due}`,title:delta<0?(income?"Recebimento atrasado":"Despesa em atraso"):delta===0?(income?"Recebimento previsto para hoje":"Despesa vence hoje"):(income?"Recebimento prÃ³ximo":"Despesa prÃ³xima do vencimento"),detail:`${row.description} Â· ${delta<0?`${Math.abs(delta)} dia(s) em atraso`:delta===0?"Hoje":`em ${delta} dia(s)`}`,kind:income?"income":"expense",target:"transactions"}];
  });
  const cardAlerts=invoices.flatMap((invoice)=>{const delta=days(invoice.due_on);if(delta>3||Number(invoice.remaining)<=0)return[];return[{id:`invoice:${invoice.id}:${invoice.due_on}`,title:delta<0?"Fatura vencida":delta===0?"Fatura vence hoje":"Fatura prÃ³xima do vencimento",detail:`${cards.find((card)=>card.id===invoice.card_id)?.name??"CartÃ£o"}`,kind:"card" as const,target:"cards" as const}];});
  return [...entries,...cardAlerts].sort((a,b)=>a.id.localeCompare(b.id));
 },[transactions,invoices,cards,today]);
 const unread=alerts.filter((item)=>!read.includes(item.id)).length;
 function mark(ids:string[]){const next=[...new Set([...read,...ids])];setRead(next);localStorage.setItem("prumo:notification-read",JSON.stringify(next));}
 return <div className="relative"><Button type="button" variant="outline" size="icon" aria-label={`NotificaÃ§Ãµes${unread?`, ${unread} nÃ£o lidas`:""}`} aria-expanded={open} onClick={()=>setOpen(!open)}><Bell aria-hidden/>{unread>0&&<span className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-expense px-1 text-[10px] leading-5 text-white">{unread}</span>}</Button>
 {open&&<><button className="fixed inset-0 z-overlay cursor-default" aria-label="Fechar notificaÃ§Ãµes" onClick={()=>setOpen(false)}/><section aria-label="Central de notificaÃ§Ãµes" className="absolute right-0 top-12 z-dialog w-[min(22rem,calc(100vw-2rem))] rounded-card border border-border bg-surface p-3 shadow-dialog"><header className="mb-2 flex items-center justify-between"><h2 className="text-card-title">NotificaÃ§Ãµes</h2>{unread>0&&<Button size="sm" variant="ghost" onClick={()=>mark(alerts.map((item)=>item.id))}><Check/>Ler todas</Button>}</header>{alerts.length===0?<p className="p-4 text-sm text-muted-foreground">Nenhum vencimento prÃ³ximo.</p>:<ul className="max-h-[65dvh] space-y-1 overflow-y-auto">{alerts.map((alert)=>{const seen=read.includes(alert.id);const Icon=alert.kind==="card"?CardIcon:Wallet;return <li key={alert.id}><button className={`w-full rounded-control p-3 text-left hover:bg-surface-hover ${seen?"opacity-70":"bg-primary-subtle/50"}`} onClick={()=>{mark([alert.id]);setOpen(false);onNavigate(alert.target)}}><span className="flex gap-3"><Icon className="mt-0.5 size-4 shrink-0 text-primary-ink" aria-hidden/><span><strong className="block text-sm">{alert.title}</strong><span className="mt-1 block text-xs text-muted-foreground">{alert.detail}</span></span></span></button></li>})}</ul>}</section></>}
 </div>
}


