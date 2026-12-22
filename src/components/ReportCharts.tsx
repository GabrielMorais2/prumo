"use client";

import { useId,useState,type ReactNode } from "react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import Donut from "@/components/Donut";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FinancialValue } from "@/components/FinancialPresentation";
import { cents,formatCents } from "@/lib/money";
import { percentage } from "@/lib/investments";
import { compactCategoryRank, incomeAllocation, monthDistance, monthLabel, type Rank,type WealthPoint } from "@/lib/reports";

export const seriesColors={income:"var(--viz-income)",expense:"var(--viz-expense)",investment:"var(--viz-investment)",
  wealth:"var(--viz-wealth)",secondary:"var(--viz-secondary)",neutral:"var(--viz-neutral)"};
export type Series={id:string;label:string;color:string};
export type PlotPoint={key:string;label:string;values:(bigint|null)[]};
const moneyAxis=new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL",notation:"compact",maximumFractionDigits:1});
const WIDTH=640, HEIGHT=200;

export function ChartCard({title,description,action,children,className=""}:{
  title:string;description?:string;action?:ReactNode;children:ReactNode;className?:string;
}){
  return <Card className={`min-w-0 space-y-4 p-4 sm:p-5 ${className}`}>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-section">{title}</h2>{description&&<p className="mt-1 text-caption text-muted-foreground">{description}</p>}</div>
      {action}
    </header>
    {children}
  </Card>;
}
export function ChartEmpty({children}:{children:ReactNode}){
  return <p className="grid min-h-36 place-items-center rounded-control border border-dashed border-divider px-4 text-center text-sm text-muted-foreground">{children}</p>;
}

export function TimelineChart({points,series,mode="bar",onPoint}:{
  points:PlotPoint[];series:Series[];mode?:"bar"|"area";onPoint?:(point:PlotPoint)=>void;
}){
  const [hover,setHover]=useState<string>();
  const gradient=useId();
  const values=points.flatMap((point)=>point.values.filter((value):value is bigint=>value!==null)).map(Number);
  if(!values.length)return <ChartEmpty>Sem registros no período selecionado.</ChartEmpty>;
  const min=Math.min(0,...values),max=Math.max(0,...values);
  const padding=Math.max(1,Math.ceil((max-min)*.08));
  const low=min<0?min-padding:0, high=max===0?min===0?100:0:max+padding;
  const scale=(value:number)=>HEIGHT-(value-low)/(high-low)*HEIGHT;
  const zero=scale(0);
  const ticks=[high,(high*3+low)/4,(high+low)/2,(high+low*3)/4,low];
  const step=WIDTH/points.length;
  const barWidth=Math.min(28,step*.76/series.length);
  const x=(index:number)=>(index+.5)*step;
  const active=points.find((point)=>point.key===hover)??[...points].reverse().find((point)=>point.values.some((value)=>value!==null));
  const segments:{x:number;y:number}[][]=[];
  if(mode==="area"){
    points.forEach((point,index)=>{
      const value=point.values[0];
      if(value===null)return;
      if(index===0||points[index-1].values[0]===null||monthDistance(points[index-1].key,point.key)>1)segments.push([]);
      segments.at(-1)?.push({x:x(index),y:scale(Number(value))});
    });
  }

  return <div className="space-y-3">
    <div className="grid grid-cols-[3.3rem_minmax(0,1fr)] gap-x-2 sm:grid-cols-[4.5rem_minmax(0,1fr)]">
      <div aria-hidden className="flex h-48 flex-col justify-between text-right text-[10px] text-muted-foreground sm:h-56 sm:text-caption">
        {ticks.map((tick,index)=><span key={index}>{typeof document!=="undefined"&&document.documentElement.classList.contains("privacy-mode")?"••••":moneyAxis.format(tick/100)}</span>)}
      </div>
      <div className="relative h-48 min-w-0 sm:h-56">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="size-full overflow-visible" aria-hidden>
          <defs><linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={series[0].color} stopOpacity=".25" /><stop offset="100%" stopColor={series[0].color} stopOpacity=".04" />
          </linearGradient></defs>
          {ticks.map((tick,index)=><line key={index} x1="0" x2={WIDTH} y1={scale(tick)} y2={scale(tick)} stroke="var(--viz-grid)" vectorEffect="non-scaling-stroke" />)}
          {min<0&&<line x1="0" x2={WIDTH} y1={zero} y2={zero} stroke="var(--viz-zero)" vectorEffect="non-scaling-stroke" />}
          {mode==="bar"?points.map((point,index)=><g key={point.key} opacity={!hover||hover===point.key?1:.57}>
            {point.values.map((value,s)=>{
              if(value===null||value===0n)return null;
              const y=scale(Number(value));
              return <rect key={series[s].id} x={x(index)+(s-series.length/2)*barWidth+1} y={Math.min(y,zero)}
                width={Math.max(1,barWidth-2)} height={Math.abs(zero-y)} rx={Math.min(3,barWidth/3)} fill={series[s].color} />;
            })}
          </g>):segments.map((segment,index)=>{
            const path=segment.map(({x,y},i)=>`${i?"L":"M"}${x} ${y}`).join(" ");
            return <g key={index}>
              {segment.length>1&&<><path d={`${path} L${segment.at(-1)!.x} ${zero} L${segment[0].x} ${zero} Z`} fill={`url(#${gradient})`} />
                <path d={path} stroke={series[0].color} fill="none" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></>}
              {segment.map(({x,y})=><circle key={x} cx={x} cy={y} r="3.6" fill={series[0].color} stroke="var(--viz-surface)" strokeWidth="2" vectorEffect="non-scaling-stroke" />)}
            </g>;
          })}
        </svg>
        <div className="absolute inset-0 flex" onPointerLeave={()=>setHover(undefined)}>
          {points.map((point)=><button key={point.key} type="button" className="min-w-0 flex-1 rounded-sm outline-offset-[-3px] hover:bg-primary/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            aria-label={`${point.label}. ${series.map((item,index)=>`${item.label} ${point.values[index]===null?"sem registro":formatCents(point.values[index])}`).join(", ")}${onPoint?". Abrir transações":""}`}
            onPointerEnter={()=>setHover(point.key)} onFocus={()=>setHover(point.key)} onBlur={()=>setHover(undefined)}
            onClick={()=>{setHover(point.key);onPoint?.(point)}} />)}
        </div>
      </div>
      <div />
      <div className="flex min-w-0 pt-2 text-center text-[10px] text-muted-foreground sm:text-caption" aria-hidden>
        {points.map((point,index)=><span className="min-w-0 flex-1 truncate" key={point.key}>
          <span className={points.length>6&&index%2!==0?"hidden lg:inline":""}>{monthLabel(point.key)}</span></span>)}
      </div>
    </div>
    <ul className="flex flex-wrap gap-x-4 gap-y-2 text-caption text-muted-foreground">
      {series.map((item)=><li key={item.id} className="flex items-center gap-2"><span className="size-2 rounded-full" style={{background:item.color}} />{item.label}</li>)}
    </ul>
    <div className="grid min-h-14 gap-1 rounded-control bg-surface-secondary px-3 py-2 text-caption sm:flex sm:flex-wrap sm:gap-x-4"
      aria-label="Detalhes do ponto selecionado">
      {active&&<><strong className="text-foreground">{active.label}</strong>
        {series.map((item,index)=><span className="tabular-nums text-muted-foreground" key={item.id}>{item.label} <strong className="text-foreground">
          {active.values[index]===null?"Sem registro":formatCents(active.values[index])}</strong></span>)}</>}
    </div>
  </div>;
}

export function WealthChart({points}:{points:WealthPoint[]}){
  return <TimelineChart mode="area" series={[{id:"net",label:"Patrimônio líquido",color:seriesColors.wealth}]}
    points={points.map((point)=>({key:point.observed_on,label:point.observed_on.split("-").reverse().join("/"),values:[cents(point.net)]}))} />;
}

export function ExpenseDonut({rows,onCategory}:{rows:Rank[];onCategory:(id:string)=>void}){
  const [active,setActive]=useState<string>();
  const [showOther,setShowOther]=useState(false);
  const {head,rest}=compactCategoryRank(rows,4);
  const positive=head.reduce((sum,row)=>sum+row.amount,0n);
  const negative=rows.filter((row)=>row.amount<0n);
  const net=rows.reduce((sum,row)=>sum+row.amount,0n);
  const selected=head.find((row)=>row.id===active);
  if(!rows.length)return <ChartEmpty>As despesas por categoria aparecem quando houver movimentações no período.</ChartEmpty>;
  return <div className="space-y-3">
    <div className="relative mx-auto size-40 sm:size-44">
      <Donut slices={head.map((row)=>({id:row.id,label:row.label,value:Number(row.amount),color:row.color??seriesColors.neutral}))}
        activeId={active} onHover={setActive} />
      <div className="pointer-events-none absolute inset-6 grid place-content-center gap-1 text-center">
        <span className="line-clamp-2 text-caption text-muted-foreground">{selected?.label??"Despesas líquidas"}</span>
        <strong className="text-sm tabular-nums sm:text-base">{formatCents(selected?.amount??net)}</strong>
        {selected&&<span className="text-caption text-muted-foreground">{percentage(selected.amount,positive)}</span>}
      </div>
    </div>
    <ul className="divide-y divide-divider">
      {head.map((row)=><li key={row.id}><button type="button"
        className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-control px-1 py-2 text-left text-sm hover:bg-surface-hover"
        aria-expanded={row.id==="other"?showOther:undefined} onFocus={()=>setActive(row.id)} onBlur={()=>setActive(undefined)}
        onPointerEnter={()=>setActive(row.id)} onPointerLeave={()=>setActive(undefined)}
        onClick={()=>row.id==="other"?setShowOther((value)=>!value):onCategory(row.id)}>
        <span aria-hidden className="size-2.5 rounded-full" style={{background:row.color??seriesColors.neutral}} />
        <span className="min-w-0 truncate">{row.label}</span>
        <span className="tabular-nums">{formatCents(row.amount)} <span className="text-caption text-muted-foreground">· {percentage(row.amount,positive)}</span>
          {row.id==="other"?<ChevronDown className="ms-1 inline size-3" aria-hidden />:<ArrowUpRight className="ms-1 inline size-3" aria-hidden />}</span>
      </button></li>)}
    </ul>
    {showOther&&<Ranking rows={rest} onRow={onCategory} />}
    {negative.length>0&&<details className="border-t border-divider pt-2 text-caption text-muted-foreground">
      <summary className="cursor-pointer">Categorias com estorno líquido</summary>
      <Ranking rows={negative} onRow={onCategory} />
    </details>}
  </div>;
}

export function Ranking({rows,onRow}:{rows:Rank[];onRow?:(id:string)=>void}){
  if(!rows.length)return <ChartEmpty>Nenhum valor para comparar neste período.</ChartEmpty>;
  const peak=rows.reduce((max,row)=>{const amount=row.amount<0n?-row.amount:row.amount;return amount>max?amount:max},1n);
  return <ul className="max-h-96 space-y-2 overflow-auto">
    {rows.map((row)=>{
      const value=Number((row.amount<0n?-row.amount:row.amount)*10000n/peak)/100;
      const body=<><span className="flex w-full justify-between gap-2 text-sm"><span className="min-w-0 truncate">{row.label}</span>
        <strong className="whitespace-nowrap tabular-nums">{formatCents(row.amount)}</strong></span>
        <span aria-hidden className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full"
          style={{width:`${value}%`,background:row.color??(row.amount<0n?seriesColors.expense:seriesColors.secondary)}} /></span></>;
      return <li key={row.id}>{onRow?<button type="button" className="block w-full rounded-control px-1 py-1.5 text-left hover:bg-surface-hover"
        onClick={()=>onRow(row.id)}>{body}</button>:<div className="px-1 py-1.5">{body}</div>}</li>;
    })}
  </ul>;
}

export function IncomeDistribution({income,expenses,investment}:{income:bigint;expenses:bigint;investment:bigint}){
  const {free,apportion}=incomeAllocation(income,expenses,investment);
  const values=[["Despesas",expenses,seriesColors.expense],["Aportes líquidos",investment,seriesColors.investment],["Saldo livre",free,seriesColors.income]] as const;
  return <div className="space-y-3">
    <div><p className="text-caption text-muted-foreground">Receitas reconhecidas em contas disponíveis</p><FinancialValue value={income} /></div>
    {apportion?<div className="flex h-3 overflow-hidden rounded-full bg-muted" aria-hidden>
      {values.map(([label,value,color])=><span key={label} style={{width:`${Number(value*10000n/income)/100}%`,background:color}} />)}
    </div>:<p className="rounded-control bg-surface-secondary p-2 text-caption text-muted-foreground">
      {income<=0n?"Percentuais indisponíveis sem receita disponível.":"Os valores deste mês incluem déficit, estornos líquidos ou resgates líquidos. Confira a distribuição em valores."}
    </p>}
    <dl className="divide-y divide-divider">
      {values.map(([label,value,color])=><div key={label} className="flex items-center justify-between gap-2 py-2 text-sm">
        <dt className="flex items-center gap-2"><span className="size-2 rounded-full" style={{background:color}} />{label}</dt>
        <dd className="text-right tabular-nums"><strong>{formatCents(value)}</strong>{income>0n&&<span className="ms-2 text-caption text-muted-foreground">{percentage(value,income)}</span>}</dd>
      </div>)}
    </dl>
  </div>;
}

export function ChartLink({children,onClick}:{children:ReactNode;onClick:()=>void}){
  return <Button type="button" size="sm" variant="ghost" className="h-auto gap-1 text-primary-ink" onClick={onClick}>{children}<ArrowUpRight className="size-4" aria-hidden /></Button>;
}
