begin;

create table public.monthly_budget_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  month date not null check(isfinite(month) and extract(day from month)=1),
  category_id uuid,
  category_kind text generated always as ('expense'::text) stored,
  repeats boolean not null,
  mode text check(mode in ('fixed','percentage')),
  value numeric(12,2) check(value>=0 and value<>'NaN' and (mode<>'percentage' or value<=100)),
  alert_percent numeric(5,2) not null default 80 check(alert_percent between 1 and 100),
  income_categories uuid[],
  notes text not null default '' check(length(notes)<=2000),
  unique nulls not distinct(user_id,category_id,month,repeats),
  foreign key(user_id,category_kind,category_id) references public.categories(user_id,kind,id),
  check((mode is null)=(value is null)),
  check(category_id is null or income_categories is null)
);
create index monthly_budget_user_period on public.monthly_budget_limits(user_id,month);
alter table public.monthly_budget_limits enable row level security;
create policy monthly_budget_read on public.monthly_budget_limits for select to authenticated using(user_id=(select auth.uid()));
revoke all on public.monthly_budget_limits from public,anon,authenticated;
grant select on public.monthly_budget_limits to authenticated;

create function public.budget_limits(p_month date)
returns setof public.monthly_budget_limits language sql stable security invoker set search_path='' as $$
  select (effective.rule).* from (
    select distinct on (b.category_id) b as rule
    from public.monthly_budget_limits b
    where b.user_id=(select auth.uid()) and (b.month=p_month or b.repeats and b.month<p_month)
    order by b.category_id,(not b.repeats) desc,b.month desc
  ) effective where (effective.rule).mode is not null;
$$;

create function public.budget_manage(p_month date,p_category uuid,p_action text,p_future boolean,p_mode text default null,
  p_value numeric default null,p_alert numeric default 80,p_income uuid[] default null,p_notes text default '',
  p_count integer default 1)
returns integer language plpgsql security definer set search_path='' as $$
declare owner uuid:=auth.uid(); n integer; copied integer; total integer:=0; destination date; source date;
begin
  if owner is null then raise exception 'Sessão necessária.' using errcode='42501'; end if;
  if p_month is null or not isfinite(p_month) or extract(day from p_month)<>1 or p_month<'1900-01-01' or p_month>'9998-12-01'
    or p_action is null or p_action not in ('create','edit','remove','previous','replicate') or p_future is null then
    raise exception 'Confira o mês e a operação.' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(owner::text||':budget',0));
  if p_action in ('previous','replicate') then
    if p_count is null or p_count not between 1 and 12 then raise exception 'Escolha de 1 a 12 meses.' using errcode='22023'; end if;
    source:=case when p_action='previous' then (p_month-interval '1 month')::date else p_month end;
    for n in 1..case when p_action='previous' then 1 else p_count end loop
      destination:=case when p_action='previous' then p_month else (p_month+n*interval '1 month')::date end;
      insert into public.monthly_budget_limits(user_id,month,category_id,repeats,mode,value,alert_percent,income_categories,notes)
      select owner,destination,b.category_id,false,b.mode,b.value,b.alert_percent,b.income_categories,b.notes
      from public.budget_limits(source) b
      where not exists(select 1 from public.budget_limits(destination) d where d.category_id is not distinct from b.category_id)
      on conflict do nothing;
      get diagnostics copied=row_count;
      total:=total+copied;
    end loop;
    return total;
  end if;
  if p_category is not null and not exists(select 1 from public.categories
    where user_id=owner and id=p_category and kind='expense' and (p_action<>'create' or archived_at is null)) then
    raise exception 'Categoria de despesa indisponível.' using errcode='22023';
  end if;
  if p_action='create' and exists(select 1 from public.budget_limits(p_month) b where b.category_id is not distinct from p_category) then
    raise exception 'Já existe um orçamento para este escopo no mês.' using errcode='23505';
  end if;
  if p_action<>'remove' then
    if p_mode is null or p_mode not in ('fixed','percentage') or p_value is null or p_value<0 or p_value='NaN'
      or round(p_value,2)<>p_value or (p_mode='percentage' and p_value>100)
      or p_alert is null or p_alert not between 1 and 100 or round(p_alert,2)<>p_alert then
      raise exception 'Confira o limite e o percentual de alerta.' using errcode='22023';
    end if;
    if (p_category is not null and p_income is not null) or exists(select 1 from unnest(p_income) as selected(id)
      where not exists(select 1 from public.categories c where c.user_id=owner and c.kind='income' and c.id=selected.id)) then
      raise exception 'Selecione categorias de receita da própria conta.' using errcode='22023';
    end if;
  end if;
  if p_future then
    delete from public.monthly_budget_limits where user_id=owner and category_id is not distinct from p_category and month>=p_month;
  end if;
  insert into public.monthly_budget_limits(user_id,month,category_id,repeats,mode,value,alert_percent,income_categories,notes)
    values(owner,p_month,p_category,p_future,case when p_action<>'remove' then p_mode end,
      case when p_action<>'remove' then p_value end,coalesce(p_alert,80),p_income,coalesce(p_notes,''))
  on conflict(user_id,category_id,month,repeats) do update set mode=excluded.mode,value=excluded.value,
    alert_percent=excluded.alert_percent,income_categories=excluded.income_categories,notes=excluded.notes;
  return 1;
end $$;

create function public.budget_month(p_month date,p_as_of date)
returns jsonb language sql stable security invoker set search_path='' as $$
  with limits as materialized (select * from public.budget_limits(p_month)),
  facts as materialized (
    select e.category_id,e.kind,e.amount::numeric amount,
      case when e.status in ('charged','refunded') then e.date<=p_as_of
        when e.status in ('received','paid') then coalesce(e.settled_date<=p_as_of,false) else false end as realized
    from public.financial_entries e
    left join public.accounts a on a.user_id=e.user_id and a.id=e.account_id
    left join public.categories c on c.user_id=e.user_id and c.id=e.category_id
    where e.user_id=(select auth.uid()) and e.date>=p_month and e.date<p_month+interval '1 month'
      and (e.kind='expense' and e.status in ('paid','pending','charged','refunded','forecast')
        or e.kind='income' and e.status in ('received','pending') and e.entry_source<>'redemption_return'
          and coalesce(a.include_available,true) and not coalesce(a.restricted,false) and coalesce(a.type,'')<>'meal_voucher'
          and not exists(select 1 from limits b where b.category_id is null and b.income_categories is not null
            and not coalesce(e.category_id=any(b.income_categories) or c.parent_id=any(b.income_categories),false)))
  ), spending as (
    select category_id,coalesce(sum(amount) filter(where realized),0)::text as actual,
      coalesce(sum(amount) filter(where not realized),0)::text as future
    from facts where kind='expense' group by category_id
  ), income as (
    select coalesce(sum(amount) filter(where realized),0)::text as actual,coalesce(sum(amount),0)::text as forecast
    from facts where kind='income'
  )
  select jsonb_build_object('income_actual',income.actual,'income_forecast',income.forecast,
    'limits',coalesce((select jsonb_agg(to_jsonb(b)-'user_id'-'category_kind' ||
      jsonb_build_object('value',b.value::text,'alert_percent',b.alert_percent::text)) from limits b),'[]'::jsonb),
    'spending',coalesce((select jsonb_agg(to_jsonb(s)) from spending s),'[]'::jsonb))
  from income;
$$;

create function public.budget_entry_alerts(p_id uuid,p_source text,p_as_of date)
returns table(month date,category_id uuid,category_name text,excess text)
language sql stable security invoker set search_path='' as $$
  with affected as (
    select distinct date_trunc('month',e.date)::date as month,e.category_id,c.parent_id
    from public.financial_entries e left join public.categories c on c.user_id=e.user_id and c.id=e.category_id
    where e.user_id=(select auth.uid()) and e.kind='expense'
      and (p_source='entry' and e.id=p_id or p_source='installment' and e.installment_plan_id=p_id
        or p_source='recurring' and exists(select 1 from public.recurring_occurrences o
          where o.user_id=e.user_id and o.id=e.recurring_occurrence_id and o.rule_id=p_id))
  ), months as materialized (
    select a.month,public.budget_month(a.month,p_as_of) as summary from (select distinct month from affected) a
  ), scopes as (
    select m.month,b.category_id,c.name,
      case when b.mode='percentage' then round((m.summary->>'income_forecast')::numeric*b.value/100,2) else b.value end as cap,
      (select coalesce(sum(s.actual+s.future),0) from jsonb_to_recordset(m.summary->'spending') s(category_id uuid,actual numeric,future numeric)
        left join public.categories leaf on leaf.user_id=(select auth.uid()) and leaf.id=s.category_id
        where b.category_id is null or b.category_id in (s.category_id,leaf.parent_id)) as amount
    from months m
    cross join lateral jsonb_to_recordset(m.summary->'limits') b(category_id uuid,mode text,value numeric)
    left join public.categories c on c.user_id=(select auth.uid()) and c.id=b.category_id
    where b.category_id is null or exists(select 1 from affected a where a.month=m.month and b.category_id in(a.category_id,a.parent_id))
  )
  select s.month,s.category_id,s.name,(s.amount-s.cap)::text from scopes s where s.amount>s.cap order by s.month,s.category_id nulls first;
$$;

revoke all on function public.budget_limits(date),public.budget_manage(date,uuid,text,boolean,text,numeric,numeric,uuid[],text,integer),
  public.budget_month(date,date),public.budget_entry_alerts(uuid,text,date) from public,anon,authenticated;
grant execute on function public.budget_limits(date),public.budget_manage(date,uuid,text,boolean,text,numeric,numeric,uuid[],text,integer),
  public.budget_month(date,date),public.budget_entry_alerts(uuid,text,date) to authenticated;

commit;
