create table public.balance_adjustments(
 user_id uuid not null default auth.uid() references auth.users on delete cascade,
 id uuid not null, primary key(user_id,id),
 account_id uuid not null, foreign key(user_id,account_id) references public.accounts(user_id,id),
 effective_on date not null, delta numeric(16,2) not null check(delta<>0),
 reason text not null check(length(trim(reason)) between 1 and 500),
 reversal uuid, unique(user_id,reversal), foreign key(user_id,reversal) references public.balance_adjustments(user_id,id),
 created_at timestamptz not null default now()
);
create index balance_adjustments_history on public.balance_adjustments(user_id,account_id,effective_on);
alter table public.balance_adjustments enable row level security;
create policy own on public.balance_adjustments for select to authenticated using(user_id=(select auth.uid()));
revoke all on public.balance_adjustments from public,anon,authenticated;
grant select on public.balance_adjustments to authenticated;

create function public.finance_adjust(p_id uuid,p_account uuid,p_day date,p_expected numeric,p_real numeric,p_reason text,p_reverse uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare owner uuid:=auth.uid(); current_amount numeric; change numeric;
begin
 perform 1 from public.accounts where user_id=owner and id=p_account and archived_at is null and type<>'investment'
 and (initial_on is null or initial_on<=p_day) for update;
 if not found or p_day>(now() at time zone coalesce((select zone from public.prumo_preferences where user_id=owner),'America/Recife'))::date then raise exception 'Conta ou data indisponível';end if;
 if exists(select from public.balance_adjustments where user_id=owner and id=p_id) then return;end if;
 select accumulated into strict current_amount from public.finance_balances(p_day,p_day) where account_id=p_account;
 if current_amount is distinct from p_expected then raise exception 'Saldo alterado' using errcode='40001';end if;
 if p_reverse is null then
 if p_real::text in ('NaN','Infinity','-Infinity') or p_real<>round(p_real,2) then raise exception 'Valor inválido';end if;
 change:=p_real-current_amount;
 else
 select -delta into strict change from public.balance_adjustments where user_id=owner and account_id=p_account and id=p_reverse and reversal is null and effective_on=p_day;
 end if;
 insert into public.balance_adjustments(user_id,id,account_id,effective_on,delta,reason,reversal) values(owner,p_id,p_account,p_day,change,p_reason,p_reverse);
end $$;
revoke all on function public.finance_adjust(uuid,uuid,date,numeric,numeric,text,uuid) from public,anon,authenticated;
grant execute on function public.finance_adjust(uuid,uuid,date,numeric,numeric,text,uuid) to authenticated;

create function public.finance_review(p_action text,p_rows jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare owner uuid:=auth.uid(); n int:=jsonb_array_length(p_rows); item record; done int:=0;
begin
 if owner is null or n is null or n not between 1 and 200 or p_action is null or p_action not in ('settle','account','notes') then raise exception 'Seleção inválida';end if;
 for item in select * from jsonb_to_recordset(p_rows) as x(id uuid,amount numeric,day date,account uuid,notes text,expected numeric,kind text) order by id loop
 perform 1 from public.transactions t where user_id=owner and t.id=item.id and t.status='pending' and t.amount=item.expected and t.kind::text=item.kind and not investment_return
 and not exists(select from public.recurring_occurrences where user_id=owner and transaction_id=t.id)
 and not exists(select from public.installment_parts where user_id=owner and transaction_id=t.id)
 and not exists(select from public.financial_goal_events where user_id=owner and expense_id=t.id)
 for update;
 if not found or (p_action<>'notes' and not exists(select from public.accounts where user_id=owner and id=item.account and archived_at is null and type<>'investment')) then raise exception 'Lançamento incompatível';end if;
 if p_action='settle' then
 if item.day is null or item.day>(now() at time zone coalesce((select zone from public.prumo_preferences where user_id=owner),'America/Recife'))::date or item.amount::text in ('NaN','Infinity','-Infinity') or item.amount<>round(item.amount,2) then raise exception 'Liquidação inválida';end if;
 update public.transactions set status=case when kind='income' then 'received' else 'paid' end,settled_date=item.day,amount=item.amount,account_id=item.account,notes=item.notes where user_id=owner and id=item.id;
 elsif p_action='notes' then update public.transactions set notes=item.notes where user_id=owner and id=item.id;
 else update public.transactions set account_id=item.account where user_id=owner and id=item.id;
 end if;
 done:=done+1;
 end loop;
 if done<>n or n<>(select count(distinct row->>'id') from jsonb_array_elements(p_rows) row) then raise exception 'Seleção inválida';end if;
 return done;
end $$;
revoke all on function public.finance_review(text,jsonb) from public,anon,authenticated;
grant execute on function public.finance_review(text,jsonb) to authenticated;


create or replace function public.finance_scope_balances(p_as_of date,p_horizon date)
returns table(account_id uuid,position_id uuid,accumulated numeric,forecast numeric,period_movement numeric)
language sql stable security invoker set search_path='' as $$
  with scopes as (
    select a.user_id,a.id as account_id,null::uuid as position_id,a.initial_balance as opening,a.initial_on as opened_on
    from public.accounts a where a.user_id=(select auth.uid())
    union all
    select p.user_id,p.account_id,p.id,p.initial_value,p.reference_on
    from public.investment_positions p where p.user_id=(select auth.uid())
  ), effects as (
    select f.account_id,f.position_id,f.delta,f.effective_on,f.due_on,true as cash
    from public.finance_cash_effects f where f.user_id=(select auth.uid())
    union all
    select v.account_id,v.position_id,v.value-v.previous_value,v.valued_on,null,false
    from public.investment_valuations v where v.user_id=(select auth.uid())
    union all
    select account_id,null::uuid,delta,effective_on,null,false from public.balance_adjustments where user_id=(select auth.uid())
  ), totals as (
    select e.account_id,e.position_id,
      sum(delta) filter(where effective_on<=p_as_of) realized,
      sum(delta) filter(where effective_on<=p_horizon or (effective_on is null and due_on<=p_horizon)) projected,
      sum(delta) filter(where cash and effective_on between date_trunc('month',p_horizon)::date and p_as_of) moved
    from effects e group by e.account_id,e.position_id
  )
  select s.account_id,s.position_id,
    case when s.opened_on is null or s.opened_on<=p_as_of then s.opening else 0 end + coalesce(t.realized,0),
    case when s.opened_on is null or s.opened_on<=p_horizon then s.opening else 0 end + coalesce(t.projected,0),
    coalesce(t.moved,0)
  from scopes s left join totals t on t.account_id=s.account_id and t.position_id is not distinct from s.position_id;
$$;
create or replace function public.finance_wealth_history(p_start date,p_end date)
returns table(observed_on date,gross text,net text,available text)
language sql stable security invoker set search_path='' as $$
  with evidence as (
    select initial_on as day from public.accounts
    union select effective_on from public.finance_cash_effects
    union select effective_on from public.balance_adjustments where user_id=(select auth.uid())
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

-- Retries from a single entry form cannot create another movement.
alter table public.transactions add column client_request uuid;
create unique index transactions_client_request on public.transactions(user_id,client_request) where client_request is not null;
grant insert(client_request) on public.transactions to authenticated;
