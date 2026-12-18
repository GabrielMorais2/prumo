"use client";

import { FinanceSelect } from "@/components/FinanceSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { GoalAllocation, GoalEntryOptions } from "@/lib/financial-goals";

export function GoalAllocationFields({ options, allocations, onChange }: {
  options: GoalEntryOptions; allocations: GoalAllocation[]; onChange:(value:GoalAllocation[])=>void;
}) {
  function update(index:number, values:Partial<GoalAllocation>) {
    onChange(allocations.map((row,position)=>position===index?{...row,...values}:row));
  }
  const next = options.goals.find((goal)=>!allocations.some((row)=>row.goal_id===goal.id));
  return <div className="space-y-3 rounded-control border p-3">
    <p className="text-sm font-medium">Destinar o aporte a metas</p>
    <p className="text-xs text-muted-foreground">Deixe o valor em branco para destinar todo o aporte à meta selecionada.</p>
    {allocations.map((row,index)=><div key={index} className="grid gap-2 sm:grid-cols-2">
      <FinanceSelect id={`contribution-goal-${index}`} label="Meta" value={row.goal_id}
        options={options.goals.filter((goal)=>goal.id===row.goal_id||!allocations.some((item)=>item.goal_id===goal.id))
          .map((goal)=>({value:goal.id,label:goal.name}))} onChange={(goal_id)=>update(index,{goal_id})} />
      <div className="space-y-2"><Label htmlFor={`contribution-amount-${index}`}>Valor reservado (R$)</Label>
        <Input id={`contribution-amount-${index}`} inputMode="decimal" required={allocations.length>1}
          value={row.amount} onChange={(event)=>update(index,{amount:event.target.value})} /></div>
      {allocations.length>1&&<Button type="button" variant="ghost" size="sm" onClick={()=>onChange(allocations.filter((_,position)=>position!==index))}>Remover meta</Button>}
    </div>)}
    {next&&<Button type="button" variant="outline" size="sm" onClick={()=>onChange([...allocations,{goal_id:next.id,amount:""}])}>Adicionar outra meta</Button>}
  </div>;
}
