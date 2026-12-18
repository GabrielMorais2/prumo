begin;

create table public.financial_goals (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check(length(btrim(name)) between 1 and 80),
  description text not null default '' check(length(description)<=2000),
  kind text not null check(kind in ('emergency','home','vehicle','travel','education','retirement','furniture','appliances','debt','other')),
  target numeric(12,2) not null check(target>0 and target<>'NaN'),
  starts_on date not null check(isfinite(starts_on)),
  deadline date check(isfinite(deadline) and deadline>=starts_on),
  plan_mode text not null check(plan_mode in ('fixed','percentage')),
  plan_value numeric(12,2) check(plan_value>=0 and plan_value<>'NaN' and (plan_mode='fixed' or plan_value<=100)),
  priority integer not null check(priority between 1 and 3),
  color text not null check(color ~ '^#[a-fA-F0-9]{6}$'),
  icon text not null check(icon in ('target','shield','house','car','plane','graduation','wallet','sofa')),
  account_id uuid,
  emergency_cost numeric(12,2) check(emergency_cost>0 and emergency_cost<>'NaN'),
  emergency_months integer check(emergency_months between 1 and 120),
  status text not null default 'active' check(status in ('active','paused','completed','archived','cancelled')),
  unique(user_id,id),
  foreign key(user_id,account_id) references public.accounts(user_id,id),
  check((emergency_cost is null and emergency_months is null) or
    (kind='emergency' and emergency_cost is not null and emergency_months is not null and target=emergency_cost*emergency_months))
);

create table public.financial_goal_requests (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  action text not null,
  data jsonb not null,
  primary key(user_id,id)
);

create table public.financial_goal_events (
  sequence bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  goal_id uuid not null,
  account_id uuid not null,
  related_goal_id uuid,
  transfer_id uuid,
  expense_id uuid,
  purchase_id uuid,
  kind text not null check(kind in ('reserve','contribution','release','move','use')),
  delta numeric(12,2) not null check(delta<>0 and delta<>'NaN'),
  happened_on date not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key(user_id,goal_id) references public.financial_goals(user_id,id),
  foreign key(user_id,related_goal_id) references public.financial_goals(user_id,id),
  foreign key(user_id,account_id) references public.accounts(user_id,id),
  foreign key(user_id,transfer_id) references public.transfers(user_id,id),
  foreign key(user_id,expense_id) references public.transactions(user_id,id),
  foreign key(user_id,purchase_id) references public.credit_purchases(user_id,id),
  foreign key(user_id,operation_id) references public.financial_goal_requests(user_id,id),
  check(case kind when 'reserve' then delta>0 and transfer_id is null when 'contribution' then delta>0 and transfer_id is not null
    when 'move' then related_goal_id is not null else delta<0 end),
  check(num_nonnulls(expense_id,purchase_id)<=1 and (num_nonnulls(expense_id,purchase_id)=0 or kind='use'))
);
create index financial_goal_events_goal on public.financial_goal_events(user_id,goal_id,sequence);
create index financial_goal_events_account on public.financial_goal_events(user_id,account_id);
create index financial_goal_events_transfer on public.financial_goal_events(user_id,transfer_id) where transfer_id is not null;
create index financial_goal_events_expense on public.financial_goal_events(user_id,expense_id) where expense_id is not null;
create index financial_goal_events_purchase on public.financial_goal_events(user_id,purchase_id) where purchase_id is not null;
create index financial_goal_events_month on public.financial_goal_events(user_id,happened_on);

create table public.financial_goal_series (
  user_id uuid not null references auth.users(id) on delete cascade,
  goal_id uuid not null,
  rule_id uuid not null,
  amount numeric(12,2) not null check(amount>0 and amount<>'NaN'),
  primary key(user_id,goal_id,rule_id),
  foreign key(user_id,goal_id) references public.financial_goals(user_id,id),
  foreign key(user_id,rule_id) references public.recurring_rules(user_id,id)
);
create index financial_goal_series_rule on public.financial_goal_series(user_id,rule_id);

alter table public.financial_goals enable row level security;
alter table public.financial_goal_events enable row level security;
alter table public.financial_goal_requests enable row level security;
alter table public.financial_goal_series enable row level security;
create policy financial_goals_read on public.financial_goals for select to authenticated using(user_id=(select auth.uid()));
create policy financial_goal_events_read on public.financial_goal_events for select to authenticated using(user_id=(select auth.uid()));
create policy financial_goal_series_read on public.financial_goal_series for select to authenticated using(user_id=(select auth.uid()));
revoke all on public.financial_goals,public.financial_goal_events,public.financial_goal_requests,public.financial_goal_series from public,anon,authenticated;
grant select on public.financial_goals,public.financial_goal_events,public.financial_goal_series to authenticated;

create view public.financial_goal_sources with (security_invoker=true) as
select user_id,goal_id,account_id,transfer_id,sum(delta) as reserved
from public.financial_goal_events group by user_id,goal_id,account_id,transfer_id having sum(delta)>0;
revoke all on public.financial_goal_sources from public,anon,authenticated;
grant select on public.financial_goal_sources to authenticated;

create function public.financial_goal_availability(p_today date)
returns table(account_id uuid,balance text,reserved text,available text,shortfall text,eligible boolean,available_for_consumption boolean)
language sql stable security invoker set search_path='' as $$
  select a.id,b.accumulated,coalesce(r.reserved,0)::text,
    greatest(b.accumulated::numeric-coalesce(r.reserved,0),0)::text,
    greatest(coalesce(r.reserved,0)-greatest(b.accumulated::numeric,0),0)::text,
    a.archived_at is null and a.type<>'meal_voucher',
    a.include_available and not a.restricted and a.type<>'meal_voucher'
  from public.finance_balances(p_today,p_today) b
  join public.accounts a on a.id=b.account_id and a.user_id=(select auth.uid())
  left join lateral (select sum(s.reserved) reserved from public.financial_goal_sources s
    where s.account_id=a.id and s.user_id=a.user_id) r on true;
$$;

create function finance_credit.goal_add(p_owner uuid,p_request uuid,p_goal uuid,p_account uuid,p_amount numeric,p_transfer uuid)
returns void language plpgsql set search_path='' as $$
declare
  source public.transfers;
  available numeric;
  previously_reserved numeric;
begin
  perform finance_credit.validate_amount(p_amount);
  if not exists(select 1 from public.financial_goals where user_id=p_owner and id=p_goal
    and status='active' and starts_on<=current_date) then
    raise exception 'Selecione uma meta ativa que já tenha começado.' using errcode='22023';
  end if;
  if p_transfer is not null then
    select * into source from public.transfers where user_id=p_owner and id=p_transfer and not planned
      and cancelled_at is null and date<=current_date and nature in ('contribution','transfer','investment_transfer') for share;
    if not found or (p_account is not null and p_account<>source.destination_account_id) then
      raise exception 'Selecione uma transferência realizada e elegível.' using errcode='22023';
    end if;
    p_account:=source.destination_account_id;
    select coalesce(sum(reserved),0) into previously_reserved from public.financial_goal_sources
      where user_id=p_owner and transfer_id=p_transfer;
    if previously_reserved+p_amount>source.amount-source.fee then
      raise exception 'Valor superior ao saldo ainda não destinado do lançamento.' using errcode='22023';
    end if;
  end if;
  perform 1 from public.accounts a where a.id=p_account and a.user_id=p_owner and a.archived_at is null
    and a.type<>'meal_voucher' for share;
  if not found then raise exception 'Conta indisponível para alocação.' using errcode='22023'; end if;
  select a.available::numeric into available from public.financial_goal_availability(current_date) a
    where a.account_id=p_account and a.eligible;
  if available is null or available<p_amount then
    raise exception 'Saldo insuficiente para reservar este valor.' using errcode='22023';
  end if;
  insert into public.financial_goal_events(user_id,operation_id,goal_id,account_id,transfer_id,kind,delta,happened_on)
  values(p_owner,p_request,p_goal,p_account,p_transfer,case when p_transfer is null then 'reserve' else 'contribution' end,p_amount,current_date);
end $$;

create function finance_credit.goal_take(p_owner uuid,p_request uuid,p_goal uuid,p_account uuid,p_amount numeric,
  p_destination uuid,p_kind text,p_expense uuid,p_purchase uuid)
returns void language plpgsql set search_path='' as $$
declare remaining numeric:=p_amount; item record; taken numeric; expense public.transactions; purchase public.credit_purchases; used numeric; refunded numeric;
begin
  if p_destination is not null and (p_destination=p_goal or not exists(select 1 from public.financial_goals
    where user_id=p_owner and id=p_destination and status='active' and starts_on<=current_date)) then
    raise exception 'Selecione outra meta ativa.' using errcode='22023';
  end if;
  if p_kind='use' and p_expense is not null then
    select * into expense from public.transactions where user_id=p_owner and id=p_expense and kind='expense'
      and status='paid' and voided_at is null and settled_date<=current_date and account_id=p_account for share;
    select coalesce(-sum(delta),0) into used from public.financial_goal_events where user_id=p_owner and expense_id=p_expense;
    if expense.id is null or used+p_amount>expense.amount then
      raise exception 'A despesa não está disponível por esse valor na conta selecionada.' using errcode='22023';
    end if;
  end if;
  if p_kind='use' and p_purchase is not null then
    select * into purchase from public.credit_purchases where user_id=p_owner and id=p_purchase
      and voided_at is null and purchased_on<=current_date for share;
    select coalesce(-sum(delta),0) into used from public.financial_goal_events where user_id=p_owner and purchase_id=p_purchase;
    select coalesce(sum(amount),0) into refunded from public.credit_purchase_refunds
      where user_id=p_owner and purchase_id=p_purchase and refunded_on<=current_date;
    if purchase.id is null or used+p_amount>purchase.amount-refunded then
      raise exception 'A compra no cartão não está disponível por esse valor.' using errcode='22023';
    end if;
  end if;
  for item in select account_id,transfer_id,reserved from public.financial_goal_sources
    where user_id=p_owner and goal_id=p_goal and (p_account is null or account_id=p_account)
    order by account_id,transfer_id nulls first
  loop
    exit when remaining<=0;
    taken:=least(item.reserved,coalesce(remaining,item.reserved));
    insert into public.financial_goal_events(user_id,operation_id,goal_id,account_id,transfer_id,related_goal_id,expense_id,purchase_id,kind,delta,happened_on)
    values(p_owner,p_request,p_goal,item.account_id,item.transfer_id,p_destination,p_expense,p_purchase,p_kind,-taken,current_date);
    if p_destination is not null then
      insert into public.financial_goal_events(user_id,operation_id,goal_id,account_id,transfer_id,related_goal_id,kind,delta,happened_on)
      values(p_owner,p_request,p_destination,item.account_id,item.transfer_id,p_goal,'move',taken,current_date);
    end if;
    remaining:=remaining-taken;
  end loop;
  if remaining>0 then raise exception 'Valor superior à reserva da meta na conta.' using errcode='22023'; end if;
end $$;

create function public.financial_goal_mutate(p_request uuid,p_action text,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  owner uuid:=auth.uid();
  goal uuid:=coalesce((p_data->>'goal_id')::uuid,p_request);
  account uuid:=(p_data->>'account_id')::uuid;
  amount numeric:=(p_data->>'amount')::numeric;
  destination uuid:=(p_data->>'destination_id')::uuid;
  target_status text:=p_data->>'status';
  disposition text:=p_data->>'disposition';
  series_id uuid:=(p_data->>'rule_id')::uuid;
  prior public.financial_goal_requests;
  item public.financial_goals;
  desired numeric:=(p_data->>'target')::numeric;
  plan numeric:=(p_data->>'plan_value')::numeric;
  cost numeric:=(p_data->>'emergency_cost')::numeric;
  months integer:=(p_data->>'emergency_months')::integer;
begin
  if owner is null then raise exception 'Sessão necessária.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner::text||':investment',0));
  select * into prior from public.financial_goal_requests where user_id=owner and id=p_request;
  if found then
    if prior.action=p_action and prior.data=p_data then return goal; end if;
    raise exception 'Identificador da operação já utilizado.' using errcode='23505';
  end if;
  insert into public.financial_goal_requests(user_id,id,action,data) values(owner,p_request,p_action,p_data);
  select * into item from public.financial_goals where user_id=owner and id=goal;
  if p_action<>'create' and item.id is null then raise exception 'Meta indisponível.' using errcode='42501'; end if;
  if p_action in ('create','edit') then
    if p_action='edit' and item.status in ('archived','cancelled') then
      raise exception 'Reative a meta antes de editar.' using errcode='22023';
    end if;
    if account is not null and not exists(select 1 from public.accounts where id=account and user_id=owner
      and (archived_at is null or id=item.account_id) and type<>'meal_voucher') then
      raise exception 'Conta associada indisponível.' using errcode='22023';
    end if;
    if cost is not null or months is not null then desired:=cost*months; end if;
    perform finance_credit.validate_amount(desired);
    if plan<>round(plan,2) or cost<>round(cost,2) then
      raise exception 'Use até duas casas decimais no planejamento e no custo mensal.' using errcode='22023';
    end if;
    if p_action='create' then
      insert into public.financial_goals(id,user_id,name,description,kind,target,starts_on,deadline,plan_mode,plan_value,priority,color,icon,
        account_id,emergency_cost,emergency_months) values(goal,owner,btrim(p_data->>'name'),coalesce(p_data->>'description',''),
        p_data->>'kind',desired,(p_data->>'starts_on')::date,(p_data->>'deadline')::date,coalesce(p_data->>'plan_mode','fixed'),
        plan,(p_data->>'priority')::integer,p_data->>'color',p_data->>'icon',account,cost,months);
      if amount is not null and amount<>0 then perform finance_credit.goal_add(owner,p_request,goal,account,amount,null); end if;
    else
      update public.financial_goals set name=btrim(p_data->>'name'),description=coalesce(p_data->>'description',''),kind=p_data->>'kind',
        target=desired,starts_on=(p_data->>'starts_on')::date,deadline=(p_data->>'deadline')::date,
        plan_mode=coalesce(p_data->>'plan_mode','fixed'),plan_value=plan,priority=(p_data->>'priority')::integer,
        color=p_data->>'color',icon=p_data->>'icon',account_id=account,emergency_cost=cost,emergency_months=months
      where id=goal and user_id=owner;
    end if;
  elsif p_action='reserve' then
    perform finance_credit.goal_add(owner,p_request,goal,account,amount,(p_data->>'transfer_id')::uuid);
  elsif p_action in ('release','move','use') then
    perform finance_credit.validate_amount(amount);
    if account is null or (p_action='move' and destination is null) then
      raise exception 'Informe a conta e o destino quando aplicável.' using errcode='22023';
    end if;
    perform finance_credit.goal_take(owner,p_request,goal,account,amount,case when p_action='move' then destination end,
      p_action,case when p_action='use' then (p_data->>'expense_id')::uuid end,
      case when p_action='use' then (p_data->>'purchase_id')::uuid end);
  elsif p_action='status' then
    if target_status not in ('active','paused','completed','archived','cancelled') or target_status is null then
      raise exception 'Status inválido.' using errcode='22023';
    end if;
    if target_status in ('archived','cancelled') then
      if disposition is null or disposition not in ('keep','release','move') or (disposition='move' and destination is null) then
        raise exception 'Escolha o destino dos recursos reservados.' using errcode='22023';
      end if;
      if disposition<>'keep' then
        perform finance_credit.goal_take(owner,p_request,goal,null,null,case when disposition='move' then destination end,disposition,null,null);
      end if;
    end if;
    update public.financial_goals set status=target_status where user_id=owner and id=goal;
  elsif p_action='series' then
    if amount is null then
      delete from public.financial_goal_series where user_id=owner and goal_id=goal and rule_id=series_id;
    else
      perform finance_credit.validate_amount(amount);
      if item.status<>'active' or not exists(select 1 from public.recurring_rules
        where user_id=owner and id=series_id and kind='transfer' and state<>'ended') then
        raise exception 'Selecione uma meta ativa e uma série de aportes disponível.' using errcode='22023';
      end if;
      insert into public.financial_goal_series(user_id,goal_id,rule_id,amount) values(owner,goal,series_id,amount)
      on conflict(user_id,goal_id,rule_id) do update set amount=excluded.amount;
    end if;
  else
    raise exception 'Operação de meta inválida.' using errcode='22023';
  end if;
  return goal;
end $$;

create function public.financial_goal_transfer(p_id uuid,p_source uuid,p_destination uuid,p_amount numeric,p_date date,
  p_description text,p_notes text,p_destination_position uuid,p_allocations jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare owner uuid:=auth.uid(); allocation record;
begin
  if owner is null then raise exception 'Sessão necessária.' using errcode='42501'; end if;
  if jsonb_typeof(p_allocations) is distinct from 'array' or jsonb_array_length(p_allocations) not between 1 and 50 then
    raise exception 'Informe ao menos uma destinação.' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(owner::text||':investment',0));
  perform public.finance_save_transfer(p_id,false,p_source,p_destination,p_amount,p_date,p_description,p_notes,false,0,null,p_destination_position);
  if not exists(select 1 from public.transfers where user_id=owner and id=p_id and nature='contribution') then
    raise exception 'Selecione uma conta de origem e uma carteira de investimento.' using errcode='22023';
  end if;
  if exists(select 1 from public.financial_goal_requests where user_id=owner and id=p_id) then
    if not exists(select 1 from public.financial_goal_requests where user_id=owner and id=p_id
      and action='transfer' and data=p_allocations) then raise exception 'Destinação já registrada para este identificador.' using errcode='23505'; end if;
    return p_id;
  end if;
  if not exists(select 1 from public.financial_goal_availability(current_date) a where a.account_id=p_source
    and a.eligible and a.balance::numeric>=a.reserved::numeric) then
    raise exception 'Saldo livre insuficiente na conta de origem do aporte.' using errcode='22023';
  end if;
  insert into public.financial_goal_requests(user_id,id,action,data) values(owner,p_id,'transfer',p_allocations);
  for allocation in select * from jsonb_to_recordset(p_allocations) as a(goal_id uuid,amount numeric) loop
    perform finance_credit.goal_add(owner,p_id,allocation.goal_id,p_destination,allocation.amount,p_id);
  end loop;
  return p_id;
end $$;

create function finance_credit.goal_post_recurring() returns trigger
language plpgsql set search_path='' as $$
declare allocation record;
begin
  if new.transfer_id is null or old.transfer_id is not null then return new; end if;
  if exists(select 1 from public.financial_goal_series link join public.financial_goals g using(user_id)
    where link.user_id=new.user_id and link.rule_id=new.rule_id and g.id=link.goal_id and g.status='active' and g.starts_on<=current_date) then
    if not exists(select 1 from public.transfers t join public.financial_goal_availability(current_date) a on a.account_id=t.source_account_id
      where t.user_id=new.user_id and t.id=new.transfer_id and a.eligible and a.balance::numeric>=a.reserved::numeric) then
      raise exception 'Saldo livre insuficiente na origem para confirmar o aporte destinado.' using errcode='22023';
    end if;
    insert into public.financial_goal_requests(user_id,id,action,data) values(new.user_id,new.id,'recurring',jsonb_build_object('rule_id',new.rule_id));
    for allocation in select link.goal_id,link.amount from public.financial_goal_series link
      join public.financial_goals g on g.user_id=link.user_id and g.id=link.goal_id
      where link.user_id=new.user_id and link.rule_id=new.rule_id and g.status='active' and g.starts_on<=current_date
      order by link.goal_id loop
      perform finance_credit.goal_add(new.user_id,new.id,allocation.goal_id,null,allocation.amount,new.transfer_id);
    end loop;
  end if;
  return new;
end $$;
create trigger financial_goal_post_recurring after update of transfer_id on public.recurring_occurrences
for each row execute function finance_credit.goal_post_recurring();

create function finance_credit.goal_guard_transfer() returns trigger
language plpgsql security definer set search_path='' as $$
declare total numeric;
begin
  select coalesce(sum(reserved),0) into total from public.financial_goal_sources where user_id=old.user_id and transfer_id=old.id;
  if total>0 then
    if tg_op='DELETE' or new.cancelled_at is not null or new.planned or new.date>current_date or new.amount-new.fee<total
      or new.destination_account_id<>old.destination_account_id or new.nature not in ('contribution','transfer','investment_transfer') then
      raise exception 'Libere as reservas vinculadas antes de alterar ou cancelar esta transferência.' using errcode='22023';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger zz_financial_goal_guard_transfer before update or delete on public.transfers
for each row execute function finance_credit.goal_guard_transfer();

create function finance_credit.goal_guard_expense() returns trigger
language plpgsql security definer set search_path='' as $$
declare total numeric;
begin
  select coalesce(-sum(delta),0) into total from public.financial_goal_events where user_id=old.user_id and expense_id=old.id;
  if total>0 then
    if tg_op='DELETE' or new.kind<>'expense' or new.status<>'paid' or new.voided_at is not null
      or new.settled_date>current_date or new.account_id is distinct from old.account_id or new.amount<total then
      raise exception 'Esta despesa possui utilização de recursos registrada em uma meta.' using errcode='22023';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger financial_goal_guard_expense before update or delete on public.transactions
for each row execute function finance_credit.goal_guard_expense();

create function public.financial_goal_funding(p_today date)
returns table(id uuid,account_id uuid,description text,date date,available text)
language sql stable security invoker set search_path='' as $$
  select t.id,t.destination_account_id,t.description,t.date,
    greatest(least(t.amount-t.fee-coalesce(r.used,0),a.available::numeric),0)::text
  from public.transfers t join public.financial_goal_availability(p_today) a on a.account_id=t.destination_account_id
  left join lateral (select sum(reserved) as used from public.financial_goal_sources s where s.user_id=t.user_id and s.transfer_id=t.id) r on true
  where not t.planned and t.cancelled_at is null and t.date<=p_today and t.nature in ('contribution','transfer','investment_transfer')
    and a.eligible and a.available::numeric>0 and t.amount-t.fee>coalesce(r.used,0)
  order by t.date desc,t.id;
$$;

create function public.financial_goal_expenses(p_today date)
returns table(id uuid,account_id uuid,description text,date date,available text,source text)
language sql stable security invoker set search_path='' as $$
  select t.id,t.account_id,t.description,t.settled_date,(t.amount-coalesce(e.used,0))::text,'bank'::text
  from public.transactions t
  left join lateral (select -sum(delta) as used from public.financial_goal_events where user_id=t.user_id and expense_id=t.id) e on true
  where t.kind='expense' and t.status='paid' and t.voided_at is null and t.settled_date<=p_today and t.account_id is not null
    and t.amount>coalesce(e.used,0)
  union all
  select c.id,null::uuid,c.description,c.purchased_on,(c.amount-coalesce(e.used,0)-coalesce(r.refunded,0))::text,'card'
  from public.credit_purchases c
  left join lateral (select -sum(delta) as used from public.financial_goal_events where user_id=c.user_id and purchase_id=c.id) e on true
  left join lateral (select sum(amount) as refunded from public.credit_purchase_refunds
    where user_id=c.user_id and purchase_id=c.id and refunded_on<=p_today) r on true
  where c.voided_at is null and c.purchased_on<=p_today and c.amount>coalesce(e.used,0)+coalesce(r.refunded,0)
  order by 4 desc,1;
$$;

revoke all on function public.financial_goal_availability(date),public.financial_goal_funding(date),
  public.financial_goal_expenses(date),public.financial_goal_mutate(uuid,text,jsonb),
  public.financial_goal_transfer(uuid,uuid,uuid,numeric,date,text,text,uuid,jsonb),
  finance_credit.goal_add(uuid,uuid,uuid,uuid,numeric,uuid),
  finance_credit.goal_take(uuid,uuid,uuid,uuid,numeric,uuid,text,uuid,uuid),
  finance_credit.goal_post_recurring(),finance_credit.goal_guard_transfer(),finance_credit.goal_guard_expense()
  from public,anon,authenticated;
grant execute on function public.financial_goal_availability(date),public.financial_goal_funding(date),public.financial_goal_expenses(date),
  public.financial_goal_mutate(uuid,text,jsonb),public.financial_goal_transfer(uuid,uuid,uuid,numeric,date,text,text,uuid,jsonb) to authenticated;

commit;
