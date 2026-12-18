"use client";

import { useEffect,useState } from "react";
import { supabase } from "@/lib/supabase";
import type { DateRange, ReportFilters } from "@/lib/reports";

export type Commitment={id:string;description:string;due_on:string;amount:string;kind:"income"|"expense"|"installment"|"investment"|"invoice"};
export type CommitmentData={next:Commitment[];months:{month:string;income:string;expenses:string;investments:string;invoices:string}[]};

const all=(value:string)=>value==="all"?null:value;
export function reportParams(range:DateRange,today:string,filter:ReportFilters){
  return {p_start:range.start,p_end:range.end,p_as_of:today,p_account:all(filter.account),
    p_card:all(filter.card),p_category:all(filter.category),p_kind:all(filter.kind),p_status:all(filter.status),p_timing:filter.timing};
}

export function useReportQuery<T>(rpc:string,params:Record<string,string|null>|null,revision:number){
  const key=params?JSON.stringify(params):null;
  const [attempt,setAttempt]=useState(0);
  const [result,setResult]=useState<{key:string;data?:T;error?:boolean}>();
  const request=key&&`${rpc}:${key}:${revision}:${attempt}`;
  useEffect(()=>{
    if(!key||!request)return;
    let active=true;
    void supabase.rpc(rpc,JSON.parse(key)).then(({data,error})=>{
      if(active)setResult({key:request,data:error?undefined:data as T,error:Boolean(error)});
    },()=>{if(active)setResult({key:request,error:true})});
    return ()=>{active=false};
  },[request,key,rpc]);
  const current=key&&result?.key===request?result:undefined;
  return {data:current?.data,error:current?.error,loading:Boolean(key&&!current),retry:()=>setAttempt((count)=>count+1)};
}
