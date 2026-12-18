begin;

create function public.finance_report(p_start date,p_end date,p_as_of date,
  p_account uuid default null,p_card uuid default null,p_category uuid default null,
  p_kind text default null,p_status text default null,p_timing text default 'actual')
returns jsonb language sql stable security invoker set search_path='' as $$
  with facts as materialized (
    select date_trunc('month',e.date)::date as month,e.kind,e.category_id,e.account_id,e.card_id,
      e.investment_nature,e.amount::numeric as amount,
      case when e.status in ('charged','refunded') then e.date<=p_as_of
        when e.status in ('paid','received','transferred') then coalesce(e.settled_date<=p_as_of,false) else false end as actual,
      case when r.kind='expense' then case when r.variable then 'variable' else 'fixed' end end as expense_class,
      case when e.investment_nature='redemption' then
        b.include_available and not b.restricted and b.type<>'meal_voucher'
      else coalesce(a.include_available,true) and not coalesce(a.restricted,false) and coalesce(a.type,'')<>'meal_voucher' end as available,
      coalesce(e.redemption_return::numeric,0) as included_return
    from public.financial_entries e
    left join public.accounts a on a.user_id=e.user_id and a.id=e.account_id
    left join public.accounts b on b.user_id=e.user_id and b.id=e.destination_account_id
    left join public.categories c on c.user_id=e.user_id and c.id=e.category_id
    left join public.recurring_occurrences o on o.user_id=e.user_id and o.id=e.recurring_occurrence_id
    left join public.recurring_rules r on r.user_id=o.user_id and r.id=o.rule_id
    where e.user_id=(select auth.uid()) and p_end-p_start between 0 and 365
      and e.date between p_start and p_end
      and (p_account is null or p_account in(e.account_id,e.destination_account_id))
      and (p_card is null or p_card=e.card_id)
      and (p_category is null or p_category in(e.category_id,c.parent_id))
      and (p_kind is null or p_kind=e.kind or p_kind=e.investment_nature)
      and (p_status is null or p_status=e.status)
      and e.kind in ('income','expense','transfer')
    union all
    select date_trunc('month',v.valued_on)::date,'incorporated_return',null::uuid,v.account_id,null::uuid,
      null::text, v.value-v.previous_value,v.valued_on<=p_as_of,null::text,false,0::numeric
    from public.investment_valuations v where v.user_id=(select auth.uid()) and v.kind='incorporated_return'
      and p_end-p_start between 0 and 365 and v.valued_on between p_start and p_end
      and p_card is null and p_category is null and p_status is null and (p_account is null or p_account=v.account_id)
      and (p_kind is null or p_kind='investment_return')
  ), filtered as materialized (
    select * from facts where p_timing='all' or p_timing='actual' and actual or p_timing='forecast' and not actual
  ), monthly as (
    select month,
      coalesce(sum(amount) filter(where kind='income'),0)::text as income,
      coalesce(sum(amount) filter(where kind='expense'),0)::text as expenses,
      coalesce(sum(amount) filter(where investment_nature='contribution'),0)::text as contributions,
      coalesce(sum(amount) filter(where investment_nature='redemption'),0)::text as redemptions,
      coalesce(sum(amount) filter(where investment_nature='investment_return'),0)::text as returns,
      coalesce(sum(amount) filter(where kind='incorporated_return'),0)::text as incorporated,
      coalesce(sum(amount) filter(where kind='transfer' and investment_nature in ('transfer','investment_transfer')),0)::text as transfers,
      coalesce(sum(amount) filter(where kind='expense' and expense_class='fixed'),0)::text as fixed,
      coalesce(sum(amount) filter(where kind='expense' and expense_class='variable'),0)::text as variable,
      coalesce(sum(amount) filter(where kind='expense' and expense_class is null),0)::text as unclassified,
      coalesce(sum(amount) filter(where available and kind='income'),0)::text as available_income,
      coalesce(sum(amount) filter(where available and kind='expense'),0)::text as available_expenses,
      coalesce(sum(case investment_nature when 'contribution' then amount when 'redemption' then included_return-amount else 0 end)
        filter(where available),0)::text as available_investment
    from filtered group by month
  ), ranked as (
    select group_type,id,sum(amount)::text as amount
    from filtered cross join lateral (values('category',category_id),('account',account_id),('card',card_id)) scope(group_type,id)
    where kind='expense' and (group_type<>'card' or id is not null)
    group by group_type,id
  )
  select jsonb_build_object('months',coalesce((select jsonb_agg(to_jsonb(m) order by month) from monthly m),'[]'::jsonb),
    'ranks',coalesce((select jsonb_agg(to_jsonb(r)) from ranked r),'[]'::jsonb));
$$;

-- Historical points are restricted to dates supported by observed activity and known opening balances.
-- Mutable bank installment amounts without reconstructable snapshots are omitted before later adjustments.
create function public.finance_wealth_history(p_start date,p_end date)
returns table(observed_on date,gross text,net text,available text)
language sql stable security invoker set search_path='' as $$
  with evidence as (
    select initial_on as day from public.accounts
    union select effective_on from public.finance_cash_effects
    union select reference_on from public.investment_positions
    union select valued_on from public.investment_valuations
    union select purchased_on from public.credit_purchases where voided_at is null
    union select refunded_on from public.credit_purchase_refunds
    union select p_end where p_end=current_date and (exists(select 1 from public.accounts where initial_balance<>0)
      or exists(select 1 from public.financial_entries where date<=p_end))
  ), dates as (
    select max(day) as day from evidence
    where day between p_start and least(p_end,current_date) and p_end-p_start between 0 and 365
    group by date_trunc('month',day)
  ), complete as (
    select d.day from dates d
    where d.day=current_date or (
      not exists(select 1 from public.accounts a where (a.include_net_worth or a.include_available)
        and a.initial_balance<>0 and a.initial_on is null)
      and not exists(select 1 from public.installment_events e join public.installment_plans p on p.user_id=e.user_id and p.id=e.plan_id
        where p.purchased_on<=d.day and e.action in ('edit','advance','cancel','cancel_plan')
          and greatest(e.effective_on,e.created_at::date)>d.day)
    )
  )
  select d.day,(assets.gross+ob.card_credit::numeric)::text,
    (assets.gross+ob.card_credit::numeric-ob.card_debt::numeric-standalone.debt-contracts.debt)::text,
    assets.available::text
  from complete d
  cross join lateral public.finance_recognized_obligations(d.day) ob
  cross join lateral (
    select coalesce(sum(b.accumulated::numeric) filter(where a.include_net_worth),0) as gross,
      coalesce(sum(b.accumulated::numeric) filter(where a.include_available and not a.restricted and a.type<>'meal_voucher'),0) as available
    from public.finance_balances(d.day,d.day) b join public.accounts a on a.id=b.account_id
  ) assets
  cross join lateral (
    select case when d.day=current_date then ob.other_debt::numeric else coalesce(sum(e.amount::numeric),0) end as debt
    from public.financial_entries e where e.kind='expense' and e.entry_source='core' and e.date<=d.day
      and e.recurring_occurrence_id is null and e.installment_plan_id is null
      and (e.status='pending' or e.status='paid' and e.settled_date>d.day)
  ) standalone
  cross join lateral (
    select coalesce(sum(b.amount),0) as debt
    from public.installment_parts i join public.installment_plans p on p.id=i.plan_id and p.user_id=i.user_id
    join public.transactions b on b.id=i.transaction_id and b.user_id=i.user_id
    where p.card_id is null and p.purchased_on<=d.day and not i.historical and i.cancelled_at is null
      and b.voided_at is null and (b.status='pending' or b.status='paid' and b.settled_date>d.day)
  ) contracts
  where (select auth.uid()) is not null
  order by d.day;
$$;

create function public.finance_report_budgets(p_start date,p_end date,p_as_of date)
returns table(month date,planned text,actual text,committed text)
language sql stable security invoker set search_path='' as $$
  select m.month,
    (case when b.mode='percentage' then round((d.summary->>'income_forecast')::numeric*b.value/100,2) else b.value end)::text,
    totals.actual::text,totals.committed::text
  from (select tick::date as month from generate_series(date_trunc('month',p_start),
    date_trunc('month',least(p_end,p_start+365)),interval '1 month') tick) m
  cross join lateral (select public.budget_month(m.month,p_as_of) as summary offset 0) d
  cross join lateral jsonb_to_recordset(d.summary->'limits') b(category_id uuid,mode text,value numeric)
  cross join lateral (
    select coalesce(sum(s.actual),0) as actual,coalesce(sum(s.actual+s.future),0) as committed
    from jsonb_to_recordset(d.summary->'spending') s(actual numeric,future numeric)
  ) totals where b.category_id is null order by m.month;
$$;

revoke all on function public.finance_report(date,date,date,uuid,uuid,uuid,text,text,text),public.finance_wealth_history(date,date),
  public.finance_report_budgets(date,date,date) from public,anon,authenticated;
grant execute on function public.finance_report(date,date,date,uuid,uuid,uuid,text,text,text),public.finance_wealth_history(date,date),
  public.finance_report_budgets(date,date,date) to authenticated;

create function public.finance_report_commitments(p_today date,p_card uuid default null)
returns jsonb language sql stable security invoker set search_path='' as $$
  with commitments as materialized (
    select e.id,e.description,e.due_date as due_on,e.amount::numeric as amount,
      case when e.kind='income' then 'income' when e.investment_nature='contribution' then 'investment'
        when e.installment_plan_id is not null then 'installment' else 'expense' end as kind
    from public.financial_entries e
    where p_card is null and e.user_id=(select auth.uid()) and e.status='pending'
      and (e.kind in ('income','expense') or e.investment_nature='contribution')
      and e.due_date between p_today and (p_today+interval '12 months'-interval '1 day')::date
    union all
    select i.id,'Fatura · '||c.name,i.due_on,i.remaining::numeric+coalesce(a.projected::numeric,0),'invoice'
    from public.credit_invoice_statements i join public.credit_cards c on c.id=i.card_id
    left join public.credit_invoice_activity a on a.invoice_id=i.id
    where i.due_on between p_today and (p_today+interval '12 months'-interval '1 day')::date
      and (p_card is null or p_card=i.card_id)
      and i.remaining::numeric+coalesce(a.projected::numeric,0)>0
  ), summary as (
    select date_trunc('month',due_on)::date as month,
      coalesce(sum(amount) filter(where kind='income'),0)::text as income,
      coalesce(sum(amount) filter(where kind in ('expense','installment')),0)::text as expenses,
      coalesce(sum(amount) filter(where kind='investment'),0)::text as investments,
      coalesce(sum(amount) filter(where kind='invoice'),0)::text as invoices
    from commitments group by 1
  )
  select jsonb_build_object('months',coalesce((select jsonb_agg(to_jsonb(s) order by s.month) from summary s),'[]'::jsonb),
    'next',coalesce((select jsonb_agg(to_jsonb(c)-'amount'||jsonb_build_object('amount',c.amount::text) order by c.due_on,c.id)
      from (select * from commitments where due_on<=p_today+30 order by due_on,id limit 7) c),'[]'::jsonb));
$$;
revoke all on function public.finance_report_commitments(date,uuid) from public,anon,authenticated;
grant execute on function public.finance_report_commitments(date,uuid) to authenticated;

commit;
