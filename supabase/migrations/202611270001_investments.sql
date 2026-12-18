begin;

alter table public.accounts
  add column institution text not null default '' check(length(institution)<=80),
  add column initial_on date check(isfinite(initial_on)),
  add column color text not null default '#6366f1' check(color ~ '^#[0-9a-fA-F]{6}$'),
  add column icon text not null default 'wallet' check(length(icon) between 1 and 40),
  add column notes text not null default '' check(length(notes)<=2000),
  add column liquidity text not null default '' check(length(liquidity)<=140),
  add column restricted boolean not null default false,
  add column investment_mode text not null default 'consolidated' check(investment_mode in ('consolidated','positions'));

grant insert(institution,initial_on,color,icon,notes,liquidity,restricted,investment_mode),
  update(institution,initial_on,color,icon,notes,liquidity,restricted,investment_mode) on public.accounts to authenticated;

create table public.investment_positions (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id uuid not null,
  name text not null check(length(btrim(name)) between 1 and 80),
  kind text not null check(kind in ('fixed_income','cdb','treasury','lci_lca','savings','funds','stocks','reit','etf','crypto','pension','fgts','other')),
  initial_value numeric(12,2) not null check(initial_value>=0 and initial_value<>'NaN'),
  reference_on date not null check(isfinite(reference_on)),
  maturity_on date check(isfinite(maturity_on)),
  liquidity text not null default '' check(length(liquidity)<=140),
  notes text not null default '' check(length(notes)<=2000),
  unique(user_id,account_id,id),
  foreign key(user_id,account_id) references public.accounts(user_id,id)
);

create table public.investment_valuations (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id uuid not null,
  position_id uuid,
  valued_on date not null check(isfinite(valued_on)),
  value numeric(12,2) not null check(value>=0 and value<>'NaN'),
  previous_value numeric(16,2) not null,
  kind text not null check(kind in ('valuation','incorporated_return')),
  notes text not null default '' check(length(notes)<=2000),
  created_at timestamptz not null default now(),
  foreign key(user_id,account_id) references public.accounts(user_id,id),
  foreign key(user_id,account_id,position_id) references public.investment_positions(user_id,account_id,id)
);
create index investment_valuation_scope_idx on public.investment_valuations(user_id,account_id,position_id,valued_on desc,created_at desc,id desc);

create table public.investment_goals (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  month date not null check(isfinite(month) and extract(day from month)=1),
  mode text not null check(mode in ('fixed','percentage')),
  target numeric(12,2) not null check(target>=0 and target<>'NaN' and (mode='fixed' or target<=100)),
  income_categories uuid[],
  primary key(user_id,month)
);

alter table public.investment_positions enable row level security;
alter table public.investment_valuations enable row level security;
alter table public.investment_goals enable row level security;
create policy position_read on public.investment_positions for select to authenticated using(user_id=(select auth.uid()));
create policy valuation_read on public.investment_valuations for select to authenticated using(user_id=(select auth.uid()));
create policy goal_owner on public.investment_goals for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
revoke all on public.investment_positions,public.investment_valuations,public.investment_goals from public,anon,authenticated;
grant select on public.investment_positions,public.investment_valuations,public.investment_goals to authenticated;
grant insert(month,mode,target,income_categories),update(month,mode,target,income_categories) on public.investment_goals to authenticated;

alter table public.transactions add column investment_return boolean not null default false
  check(not investment_return or (kind='income' and account_id is not null));
grant insert(investment_return),update(investment_return) on public.transactions to authenticated;

alter table public.transfers
  add column nature text not null default 'transfer' check(nature in ('transfer','contribution','redemption','investment_transfer')),
  add column source_position_id uuid,
  add column destination_position_id uuid,
  drop constraint transfers_distinct_accounts,
  add constraint transfers_distinct_scopes check(source_account_id<>destination_account_id or source_position_id is distinct from destination_position_id),
  add column realized_return numeric(12,2) not null default 0 check(realized_return>=0 and realized_return<=amount and (realized_return=0 or nature='redemption')),
  add column fee numeric(12,2) not null default 0 check(fee>=0 and fee<amount and (fee=0 or nature='redemption')),
  add column planned boolean not null default false,
  add column cancelled_at timestamptz,
  add column registration jsonb,
  add column updated_at timestamptz not null default clock_timestamp(),
  add constraint transfer_owner_key unique(user_id,id),
  add foreign key(user_id,source_account_id,source_position_id) references public.investment_positions(user_id,account_id,id),
  add foreign key(user_id,destination_account_id,destination_position_id) references public.investment_positions(user_id,account_id,id);

update public.transfers t set nature=case
  when a.type='investment' and b.type='investment' then 'investment_transfer'
  when a.type='investment' then 'redemption'
  when b.type='investment' then 'contribution' else 'transfer' end
from public.accounts a,public.accounts b
where a.user_id=t.user_id and b.user_id=t.user_id and a.id=t.source_account_id and b.id=t.destination_account_id;

create policy preserve_investment_transfer on public.transfers as restrictive for delete to authenticated
  using(nature='transfer' and registration is null);
create policy manage_investment_transfer on public.transfers as restrictive for update to authenticated
  using(nature='transfer' and registration is null) with check(nature='transfer' and registration is null);
create policy register_investment_transfer on public.transfers as restrictive for insert to authenticated
  with check(nature='transfer');

alter table public.recurring_rules add column destination_account_id uuid,
  add foreign key(user_id,destination_account_id) references public.accounts(user_id,id),
  drop constraint recurring_rules_kind_check,
  add check(kind in ('income','expense','transfer')),
  add check((kind='transfer')=(destination_account_id is not null)),
  add check(destination_account_id is null or (account_id<>destination_account_id and card_id is null));
alter table public.recurring_occurrences add column transfer_id uuid unique,
  add foreign key(user_id,transfer_id) references public.transfers(user_id,id),
  add check(transfer_id is null or (kind='transfer' and transaction_id is null and purchase_id is null));

create view public.finance_cash_effects with (security_invoker=true) as
  select t.user_id,t.account_id,null::uuid as position_id,
    case when t.kind='income' then t.amount else -t.amount end as delta,t.settled_date as effective_on,t.due_date as due_on
  from public.transactions t where t.voided_at is null and t.account_id is not null
  union all
  select t.user_id,leg.account_id,leg.position_id,leg.delta,case when not t.planned then t.date end,t.date
  from public.transfers t cross join lateral (values
    (t.source_account_id,t.source_position_id,-t.amount),
    (t.destination_account_id,t.destination_position_id,t.amount-t.fee)) leg(account_id,position_id,delta)
  where t.cancelled_at is null
  union all
  select user_id,account_id,null::uuid,-amount,paid_on,null::date from public.credit_invoice_payments
  union all
  select o.user_id,leg.account_id,null::uuid,leg.delta,null::date,o.due_on
  from public.recurring_occurrences o join public.recurring_rules r on r.user_id=o.user_id and r.id=o.rule_id
  cross join lateral (values(r.account_id,-o.amount),(r.destination_account_id,o.amount)) leg(account_id,delta)
  where o.kind='transfer' and o.state='scheduled';

grant select on public.finance_cash_effects to authenticated;

-- An appraisal records the difference from the book balance at the time of entry.
-- Later corrections to transfers still reverse both legs, including before an appraisal.
create function public.finance_scope_balances(p_as_of date,p_horizon date)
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


create or replace function public.finance_balances(p_as_of date,p_horizon date)
returns table(account_id uuid,accumulated text,forecast text,period_movement text)
language sql stable security invoker set search_path='' as $$
  select b.account_id,sum(b.accumulated)::text,sum(b.forecast)::text,sum(b.period_movement)::text
  from public.finance_scope_balances(p_as_of,p_horizon) b group by b.account_id;
$$;

create function public.investment_account_guard() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.restricted then new.include_available:=false; end if;
  if new.type<>'investment' and new.investment_mode<>'consolidated' then
    raise exception 'Detalhamento disponível somente para carteiras.' using errcode='22023';
  end if;
  if tg_op='UPDATE' and (old.type='investment' or new.type='investment')
    and (old.type is distinct from new.type or old.investment_mode is distinct from new.investment_mode) then
    if exists(select 1 from public.investment_positions where user_id=old.user_id and account_id=old.id)
      or exists(select 1 from public.investment_valuations where user_id=old.user_id and account_id=old.id)
      or exists(select 1 from public.transfers where user_id=old.user_id and old.id in(source_account_id,destination_account_id))
      or exists(select 1 from public.recurring_rules where user_id=old.user_id and kind='transfer' and old.id in(account_id,destination_account_id)) then
      raise exception 'A carteira já possui histórico nesse modelo.' using errcode='22023';
    end if;
  end if;
  return new;
end $$;
create trigger investment_account_guard before insert or update on public.accounts
  for each row execute function public.investment_account_guard();

create function public.investment_transfer_guard() returns trigger
language plpgsql set search_path='' as $$
declare source_type text; destination_type text;
begin
  perform 1 from public.accounts where user_id=new.user_id
    and id in(new.source_account_id,new.destination_account_id) order by id for share;
  select type into source_type from public.accounts where user_id=new.user_id and id=new.source_account_id;
  select type into destination_type from public.accounts where user_id=new.user_id and id=new.destination_account_id;
  new.nature:=case when source_type='investment' and destination_type='investment' then 'investment_transfer'
    when source_type='investment' then 'redemption' when destination_type='investment' then 'contribution' else 'transfer' end;
  if tg_op='UPDATE' and new is distinct from old then new.updated_at:=clock_timestamp(); end if;
  if new.nature<>'transfer' and not new.planned and new.date>current_date then
    raise exception 'Use o status previsto para movimentações futuras.' using errcode='22023';
  end if;
  if exists(select 1 from public.investment_positions p where p.user_id=new.user_id
    and p.id in(new.source_position_id,new.destination_position_id) and p.reference_on>new.date) then
    raise exception 'A movimentação antecede a posição.' using errcode='22023';
  end if;
  return new;
end $$;
create trigger investment_transfer_guard before insert or update on public.transfers
  for each row execute function public.investment_transfer_guard();

create function public.finance_save_transfer(p_id uuid,p_edit boolean,p_source uuid,p_destination uuid,p_amount numeric,
  p_date date,p_description text,p_notes text,p_planned boolean,p_fee numeric,p_source_position uuid,p_destination_position uuid,
  p_expected_version text default null,p_realized_return numeric default 0)
returns uuid language plpgsql security definer set search_path='' as $$
declare owner uuid:=auth.uid(); existing public.transfers; material jsonb;
begin
  if owner is null then raise exception 'Sessão necessária.' using errcode='42501'; end if;
  perform finance_credit.validate_amount(p_amount);
  if p_fee is null or p_fee<0 or p_fee>=p_amount or p_fee<>round(p_fee,2) or p_realized_return is null or p_realized_return<0 or p_realized_return>p_amount
    or p_realized_return<>round(p_realized_return,2) or not isfinite(p_date) then
    raise exception 'Confira a data e as taxas.' using errcode='22023';
  end if;
  material:=jsonb_build_array(p_source,p_destination,p_amount,p_date,p_description,p_notes,p_planned,p_fee,p_source_position,p_destination_position,p_realized_return);
  perform pg_advisory_xact_lock(hashtextextended(owner::text||':investment',0));
  select * into existing from public.transfers where user_id=owner and id=p_id for update;
  if found and not p_edit then
    if existing.registration=material then return p_id; end if;
    raise exception 'Identificador de transferência já utilizado.' using errcode='23505';
  elsif p_edit then
    if not found or existing.cancelled_at is not null or (p_expected_version is not null and
      p_expected_version is distinct from existing.updated_at::text) then
      raise exception 'Transferência indisponível ou alterada.' using errcode='22023';
    end if;
    if exists(select 1 from public.recurring_occurrences where user_id=owner and transfer_id=p_id) then
      raise exception 'Gerencie a movimentação pela recorrência.' using errcode='22023';
    end if;
    update public.transfers set source_account_id=p_source,destination_account_id=p_destination,amount=p_amount,date=p_date,
      description=p_description,notes=p_notes,planned=p_planned,fee=p_fee,realized_return=p_realized_return,source_position_id=p_source_position,
      destination_position_id=p_destination_position,updated_at=clock_timestamp() where user_id=owner and id=p_id;
  else
    insert into public.transfers(id,user_id,source_account_id,destination_account_id,amount,date,description,notes,planned,fee,
      source_position_id,destination_position_id,registration,realized_return)
    values(p_id,owner,p_source,p_destination,p_amount,p_date,p_description,p_notes,p_planned,p_fee,
      p_source_position,p_destination_position,material,p_realized_return);
  end if;
  if not p_planned and exists(select 1 from public.accounts where id=p_source and user_id=owner and type='investment')
    and exists(select 1 from (values(p_date),(current_date)) cut(day)
      cross join lateral public.finance_scope_balances(cut.day,cut.day) b
      where b.account_id=p_source and b.position_id is not distinct from p_source_position and b.accumulated<0) then
    raise exception 'Saldo insuficiente na carteira ou posição de origem.' using errcode='22023';
  end if;
  return p_id;
end $$;

create function public.finance_cancel_transfer(p_id uuid,p_expected_version text default null)
returns void language plpgsql security definer set search_path='' as $$
declare owner uuid:=auth.uid();
begin
  if owner is null then raise exception 'Sessão necessária.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner::text||':investment',0));
  if exists(select 1 from public.recurring_occurrences where user_id=owner and transfer_id=p_id) then
    raise exception 'Gerencie a movimentação pela recorrência.' using errcode='22023';
  end if;
  update public.transfers set cancelled_at=clock_timestamp(),updated_at=clock_timestamp() where user_id=owner and id=p_id
    and cancelled_at is null and (p_expected_version is null or updated_at::text=p_expected_version);
  if not found and not exists(select 1 from public.transfers where user_id=owner and id=p_id and cancelled_at is not null) then
    raise exception 'Transferência indisponível ou alterada.' using errcode='22023';
  end if;
end $$;

create function public.investment_create_position(p_id uuid,p_account uuid,p_name text,p_kind text,p_initial numeric,p_current numeric,
  p_reference date,p_maturity date,p_liquidity text,p_notes text) returns uuid
language plpgsql security definer set search_path='' as $$
declare owner uuid:=auth.uid(); item public.investment_positions;
begin
  if owner is null then raise exception 'Sessão necessária.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner::text||':investment',0));
  select * into item from public.investment_positions where user_id=owner and id=p_id;
  if found then
    if row(item.account_id,item.name,item.kind,item.initial_value,item.reference_on,item.maturity_on,item.liquidity,item.notes)
      is not distinct from row(p_account,btrim(p_name),p_kind,p_initial,p_reference,p_maturity,p_liquidity,p_notes)
      and exists(select 1 from public.investment_valuations where user_id=owner and id=p_id and value=p_current) then return p_id; end if;
    raise exception 'Identificador de posição já utilizado.' using errcode='23505';
  end if;
  perform 1 from public.accounts where user_id=owner and id=p_account and type='investment'
    and investment_mode='positions' and archived_at is null and (initial_on is null or initial_on<=p_reference) for share;
  if not found then raise exception 'Selecione uma carteira detalhada ativa.' using errcode='22023'; end if;
  if p_reference>current_date or p_initial<>round(p_initial,2) or p_current<>round(p_current,2) then
    raise exception 'Confira a data de referência e os valores.' using errcode='22023';
  end if;
  insert into public.investment_positions(id,user_id,account_id,name,kind,initial_value,reference_on,maturity_on,liquidity,notes)
    values(p_id,owner,p_account,btrim(p_name),p_kind,p_initial,p_reference,p_maturity,p_liquidity,p_notes);
  insert into public.investment_valuations(id,user_id,account_id,position_id,valued_on,value,previous_value,kind)
    values(p_id,owner,p_account,p_id,p_reference,p_current,p_initial,'valuation');
  return p_id;
end $$;

create function public.investment_value(p_id uuid,p_account uuid,p_position uuid,p_date date,p_value numeric,p_kind text,p_notes text)
returns uuid language plpgsql security definer set search_path='' as $$
declare owner uuid:=auth.uid(); previous numeric; existing public.investment_valuations;
begin
  if owner is null then raise exception 'Sessão necessária.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner::text||':investment',0));
  select * into existing from public.investment_valuations where user_id=owner and id=p_id;
  if found then
    if row(existing.account_id,existing.position_id,existing.valued_on,existing.value,existing.kind,existing.notes)
      is not distinct from row(p_account,p_position,p_date,p_value,p_kind,p_notes) then return p_id; end if;
    raise exception 'Identificador de avaliação já utilizado.' using errcode='23505';
  end if;
  perform 1 from public.accounts where user_id=owner and id=p_account and type='investment' and archived_at is null
    and (initial_on is null or initial_on<=p_date) and (investment_mode='positions')=(p_position is not null) for share;
  if not found or not isfinite(p_date) or p_date>current_date or p_value<>round(p_value,2)
    or exists(select 1 from public.investment_valuations where user_id=owner and account_id=p_account
      and position_id is not distinct from p_position and valued_on>p_date) then
    raise exception 'Use uma data entre a última avaliação e hoje.' using errcode='22023';
  end if;
  if p_position is not null and not exists(select 1 from public.investment_positions where user_id=owner
    and account_id=p_account and id=p_position and reference_on<=p_date) then
    raise exception 'Posição indisponível para essa data.' using errcode='22023';
  end if;
  select b.accumulated into strict previous from public.finance_scope_balances(p_date,p_date) b
    where b.account_id=p_account and b.position_id is not distinct from p_position;
  if p_kind='incorporated_return' and p_value<=previous then
    raise exception 'O rendimento incorporado deve aumentar o valor atual.' using errcode='22023';
  end if;
  insert into public.investment_valuations(id,user_id,account_id,position_id,valued_on,value,previous_value,kind,notes)
    values(p_id,owner,p_account,p_position,p_date,p_value,previous,p_kind,p_notes);
  return p_id;
end $$;

create function public.investment_history(p_end date)
returns table(observed_on date,amount text)
language sql stable security invoker set search_path='' as $$
  with dates as (
    select a.initial_on as day from public.accounts a where a.type='investment'
    union select p.reference_on from public.investment_positions p
    union select v.valued_on from public.investment_valuations v
    union
      select e.effective_on from public.finance_cash_effects e
      join public.accounts a on a.id=e.account_id and a.user_id=e.user_id and a.type='investment'
  ), observed as (
    select max(day) as day from dates
    where day between (date_trunc('month',p_end)-interval '11 months')::date and p_end
    group by date_trunc('month',day)
  )
  select o.day,sum(b.accumulated::numeric)::text
  from observed o cross join lateral public.finance_balances(o.day,o.day) b
  join public.accounts a on a.id=b.account_id and a.type='investment'
  where coalesce(a.initial_on, (select min(v.valued_on) from public.investment_valuations v
    where v.account_id=a.id and v.user_id=a.user_id))<=o.day
  group by o.day order by o.day;
$$;

create or replace function finance_credit.generate_recurring(r public.recurring_rules,horizon date,skip_from date default null) returns void
language plpgsql set search_path='' as $$
declare
  position integer;
  due date;
  term public.recurring_terms;
  card public.credit_cards;
  invoice uuid;
  bank uuid;
  skipped boolean;
begin
  if r.state='ended' or (r.state='paused' and skip_from is null) then return; end if;
  if r.card_id is not null then
    card := finance_credit.lock_card(r.card_id,false);
    if card.archived_at is not null then return; end if;
  else
    perform 1 from public.accounts where id=r.account_id and user_id=r.user_id and archived_at is null for share;
    if not found then return; end if;
  end if;
  if r.kind='transfer' then
    perform 1 from public.accounts where id=r.destination_account_id and user_id=r.user_id and archived_at is null for share;
    if not found then return; end if;
  end if;
  select coalesce(max(o.position)+1,0) into position from public.recurring_occurrences o
    where o.rule_id=r.id and o.user_id=r.user_id;
  while position<least(coalesce(r.max_occurrences,10000),coalesce(r.stop_before,10000)) loop
    due := finance_credit.recurring_date(r,position);
    exit when due>horizon or due>r.end_on;
    select * into term from public.recurring_terms t where t.rule_id=r.id and t.user_id=r.user_id and t.from_index<=position
      order by t.from_index desc limit 1;
    skipped := skip_from is not null and due>=skip_from and due<current_date;
    -- Archived categories remain readable in history. A generated entry uses the category only while it is available.
    begin
      perform finance_credit.recurring_category(r.user_id,r.kind,term.category_id);
    exception when sqlstate '22023' then term.category_id:=null;
    end;
    invoice:=null;
    bank:=null;
    if not skipped and r.card_id is not null then
      invoice:=finance_credit.ensure_invoice(card,finance_credit.cycle_for(card,due));
    elsif not skipped and r.kind<>'transfer' then
      insert into public.transactions(user_id,kind,description,amount,date,due_date,status,account_id,category_id,notes,payment_method)
        values(r.user_id,r.kind,term.description,term.amount,due,due,'pending',r.account_id,term.category_id,term.notes,r.payment_method)
        returning id into bank;
    end if;
    insert into public.recurring_occurrences(user_id,rule_id,kind,position,scheduled_on,due_on,description,amount,category_id,notes,state,card_id,invoice_id,transaction_id)
      values(r.user_id,r.id,r.kind,position,due,due,term.description,term.amount,term.category_id,term.notes,
        case when skipped then 'skipped' else 'scheduled' end,r.card_id,invoice,bank);
    position:=position+1;
  end loop;
end $$;

create function finance_credit.create_recurring(p_id uuid,p_kind text,p_description text,p_amount numeric,p_start date,p_end date,
  p_count integer,p_frequency text,p_interval integer,p_unit text,p_variable boolean,p_account uuid,p_card uuid,p_category uuid,
  p_notes text,p_method text,p_destination uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  owner uuid:=auth.uid();
  r public.recurring_rules;
  material jsonb;
begin
  if owner is null then raise exception 'Sessão necessária.' using errcode='42501'; end if;
  if p_id is null or p_start is null or not isfinite(p_start) or p_start<'1900-01-01'
    or p_start>(current_date+interval '5 years')::date or (p_end is not null and not isfinite(p_end))
    or (p_end is not null and p_count is not null) then
    raise exception 'Confira o início e a forma de encerramento.' using errcode='22023';
  end if;
  perform finance_credit.validate_amount(p_amount);
  material:=jsonb_build_array(p_kind,btrim(p_description),p_amount,p_start,p_end,p_count,p_frequency,p_interval,p_unit,p_variable,
    p_account,p_card,p_category,coalesce(p_notes,''),p_method);
  if p_destination is not null then material:=material||jsonb_build_array(p_destination); end if;
  perform pg_advisory_xact_lock(hashtextextended(owner::text||p_id::text,0));
  select * into r from public.recurring_rules where id=p_id and user_id=owner;
  if found then
    if r.registration=material then return p_id; end if;
    raise exception 'Identificador da recorrência já utilizado.' using errcode='23505';
  end if;
  if p_kind='transfer' then
    if p_card is not null or p_category is not null or p_method is not null or not exists(
      select 1 from public.accounts a join public.accounts b on a.user_id=b.user_id
      where a.user_id=owner and a.id=p_account and b.id=p_destination and a.type<>'investment'
        and b.type='investment' and a.archived_at is null and b.archived_at is null) then
      raise exception 'Selecione uma conta de origem e uma carteira ativa.' using errcode='22023';
    end if;
  end if;
  perform finance_credit.recurring_category(owner,p_kind,p_category);
  if p_card is not null then perform finance_credit.lock_card(p_card,true);
  else
    perform 1 from public.accounts where user_id=owner and id=p_account and archived_at is null for share;
    if not found then raise exception 'Conta indisponível.' using errcode='42501'; end if;
  end if;
  insert into public.recurring_rules(id,user_id,kind,account_id,card_id,payment_method,frequency,repeat_every,custom_unit,start_on,end_on,max_occurrences,variable,registration,destination_account_id)
    values(p_id,owner,p_kind,p_account,p_card,p_method,p_frequency,p_interval,p_unit,p_start,p_end,p_count,p_variable,material,p_destination) returning * into r;
  insert into public.recurring_terms(user_id,rule_id,kind,from_index,description,amount,category_id,notes)
    values(owner,p_id,p_kind,0,btrim(p_description),p_amount,p_category,coalesce(p_notes,''));
  perform finance_credit.generate_recurring(r,(current_date+interval '12 months')::date);
  return p_id;
end $$;

create or replace function public.recurring_create(p_id uuid,p_kind text,p_description text,p_amount numeric,p_start date,p_end date,
  p_count integer,p_frequency text,p_interval integer,p_unit text,p_variable boolean,p_account uuid,p_card uuid,p_category uuid,
  p_notes text,p_method text) returns uuid
language sql security definer set search_path='' as $$
  select finance_credit.create_recurring(p_id,p_kind,p_description,p_amount,p_start,p_end,p_count,p_frequency,p_interval,p_unit,
    p_variable,p_account,p_card,p_category,p_notes,p_method,null);
$$;

create function public.recurring_create_contribution(p_id uuid,p_description text,p_amount numeric,p_start date,p_end date,
  p_count integer,p_frequency text,p_interval integer,p_unit text,p_variable boolean,p_account uuid,p_destination uuid,p_notes text)
returns uuid language sql security definer set search_path='' as $$
  select finance_credit.create_recurring(p_id,'transfer',p_description,p_amount,p_start,p_end,p_count,p_frequency,p_interval,p_unit,
    p_variable,p_account,null,null,p_notes,null,p_destination);
$$;

create or replace function public.recurring_post(p_occurrence uuid,p_amount numeric,p_date date) returns void
language plpgsql security definer set search_path='' as $$
declare
  r public.recurring_rules;
  o public.recurring_occurrences;
  invoice uuid;
begin
  select * into o from public.recurring_occurrences where id=p_occurrence and user_id=auth.uid();
  if not found then raise exception 'Ocorrência indisponível.' using errcode='42501'; end if;
  select * into r from public.recurring_rules where id=o.rule_id and user_id=auth.uid() for update;
  select * into o from public.recurring_occurrences where id=p_occurrence and user_id=r.user_id;
  perform finance_credit.validate_amount(p_amount);
  if p_date is null or not isfinite(p_date) or p_date>current_date or p_date<'1900-01-01' then
    raise exception 'Informe uma data efetiva válida.' using errcode='22023';
  end if;
  if o.state='posted' then
    if p_amount<>o.amount then raise exception 'O valor de uma ocorrência liquidada é preservado.' using errcode='22023'; end if;
    if o.transaction_id is not null then
      update public.transactions set settled_date=p_date where id=o.transaction_id and user_id=r.user_id;
    elsif o.transfer_id is not null then
      perform pg_advisory_xact_lock(hashtextextended(r.user_id::text||':investment',0));
      update public.transfers set date=p_date,updated_at=clock_timestamp() where user_id=r.user_id and id=o.transfer_id;
    elsif not exists(select 1 from public.credit_purchases where id=o.purchase_id and user_id=r.user_id and purchased_on=p_date) then
      raise exception 'Uma cobrança confirmada mantém a data da compra.' using errcode='22023';
    end if;
    return;
  end if;
  if o.state<>'scheduled' then raise exception 'Esta ocorrência não pode ser efetivada.' using errcode='22023'; end if;
  if r.kind='transfer' then
    perform public.finance_save_transfer(o.id,false,r.account_id,r.destination_account_id,p_amount,p_date,
      o.description,o.notes,false,0,null,null);
    update public.recurring_occurrences set transfer_id=o.id,amount=p_amount,state='posted' where id=o.id and user_id=r.user_id;
  elsif r.card_id is not null then
    perform public.credit_record_purchase(o.id,r.card_id,o.description,p_amount,p_date,o.category_id,null);
    update public.credit_purchases set notes=o.notes where user_id=r.user_id and id=o.id returning invoice_id into invoice;
    update public.recurring_occurrences set purchase_id=o.id,invoice_id=invoice,amount=p_amount,state='posted'
      where id=o.id and user_id=r.user_id;
  else
    update public.transactions set amount=p_amount,status=case when r.kind='income' then 'received' else 'paid' end,settled_date=p_date
      where id=o.transaction_id and user_id=r.user_id;
    update public.recurring_occurrences set state='posted',amount=p_amount where id=o.id and user_id=r.user_id;
  end if;
end $$;

create or replace view public.recurring_series with (security_invoker=true) as
select r.id,r.user_id,r.kind,r.account_id,r.card_id,r.frequency,r.repeat_every,r.custom_unit,r.start_on,r.end_on,
 r.max_occurrences,r.variable,
 case when r.state='active' and (r.end_on<current_date or (r.max_occurrences is not null and exists(
    select 1 from public.recurring_occurrences last where last.user_id=r.user_id and last.rule_id=r.id and last.position=r.max_occurrences-1
  ))) and not exists(select 1 from public.recurring_occurrences pending where pending.user_id=r.user_id and pending.rule_id=r.id
    and pending.state in ('scheduled','paused')) then 'ended' else r.state end as state,
 r.payment_method,t.description,t.amount::text,t.category_id,t.notes,r.destination_account_id
from public.recurring_rules r
join lateral (select * from public.recurring_terms t where t.rule_id=r.id and t.user_id=r.user_id order by t.from_index desc limit 1) t on true;

create or replace view public.recurring_occurrence_feed with (security_invoker=true) as
select o.id,o.user_id,o.rule_id,o.kind,o.position,o.due_on,o.description,o.amount::text,o.category_id,o.notes,
 o.state,o.card_id,o.invoice_id,o.purchase_id,o.transaction_id,coalesce(b.settled_date,x.date) as settled_date,c.purchased_on as charged_on,i.cycle_month,i.due_on as invoice_due,
 r.account_id,r.destination_account_id,o.transfer_id
from public.recurring_occurrences o
join public.recurring_rules r on r.id=o.rule_id and r.user_id=o.user_id
left join public.transfers x on x.id=o.transfer_id and x.user_id=o.user_id
left join public.transactions b on b.id=o.transaction_id and b.user_id=o.user_id
left join public.credit_purchases c on c.id=o.purchase_id and c.user_id=o.user_id
left join public.credit_invoices i on i.id=o.invoice_id and i.user_id=o.user_id;

create or replace view public.financial_entries with (security_invoker=true) as
  with entries as (
  select t.id,t.user_id,t.kind,t.description,t.amount::text,t.date,t.due_date,t.settled_date,t.status,t.category_id,t.account_id,
    null::uuid as destination_account_id,null::uuid as card_id,null::uuid as invoice_id,'core'::text as entry_source,
    ip.plan_id as installment_plan_id,o.id as recurring_occurrence_id,t.notes,t.payment_method
  from public.transactions t
  left join public.installment_parts ip on ip.transaction_id=t.id and ip.user_id=t.user_id
  left join public.recurring_occurrences o on o.transaction_id=t.id and o.user_id=t.user_id
  where t.voided_at is null
  union all
  select x.id,x.user_id,'transfer',x.description,x.amount::text,x.date,x.date,
    case when not x.planned then x.date end,case when x.planned then 'pending' else 'transferred' end,
    null::uuid,x.source_account_id,x.destination_account_id,null::uuid,null::uuid,'core',null::uuid,o.id,x.notes,null::text
  from public.transfers x left join public.recurring_occurrences o on o.user_id=x.user_id and o.transfer_id=x.id
  where x.cancelled_at is null
  union all
  select x.id,x.user_id,'expense','Taxas e impostos · '||x.description,x.fee::text,x.date,x.date,
    case when not x.planned then x.date end,case when x.planned then 'pending' else 'paid' end,
    null::uuid,x.destination_account_id,null::uuid,null::uuid,null::uuid,'investment_fee',null::uuid,null::uuid,x.notes,null::text
  from public.transfers x where x.cancelled_at is null and x.fee>0
  union all
  select x.id,x.user_id,'income','Rendimento no resgate · '||x.description,x.realized_return::text,x.date,x.date,
    case when not x.planned then x.date end,case when x.planned then 'pending' else 'received' end,
    null::uuid,x.destination_account_id,null::uuid,null::uuid,null::uuid,'redemption_return',null::uuid,null::uuid,x.notes,null::text
  from public.transfers x where x.cancelled_at is null and x.realized_return>0
  union all
  select o.id,o.user_id,'transfer',o.description,o.amount::text,o.due_on,o.due_on,null::date,'pending',
    null::uuid,r.account_id,r.destination_account_id,null::uuid,null::uuid,'core',null::uuid,o.id,o.notes,null::text
  from public.recurring_occurrences o join public.recurring_rules r on r.user_id=o.user_id and r.id=o.rule_id
  where o.kind='transfer' and o.state='scheduled'
  union all
  select p.id,p.user_id,'expense',p.description,p.amount::text,
    case when ip.id is null then p.purchased_on else i.cycle_month end,i.due_on,null::date,'charged',
    p.category_id,null::uuid,null::uuid,p.card_id,p.invoice_id,'card_purchase',ip.plan_id,o.id,p.notes,null::text
  from public.credit_purchases p join public.credit_invoices i on i.user_id=p.user_id and i.card_id=p.card_id and i.id=p.invoice_id
  left join public.installment_parts ip on ip.purchase_id=p.id and ip.user_id=p.user_id
  left join public.recurring_occurrences o on o.purchase_id=p.id and o.user_id=p.user_id
  where p.voided_at is null
  union all
  select r.id,r.user_id,'expense','Estorno · '||p.description,(-r.amount)::text,
    case when ip.id is null then r.refunded_on else greatest(r.refunded_on,i.cycle_month) end,null::date,null::date,'refunded',
    p.category_id,null::uuid,null::uuid,r.card_id,coalesce(r.credit_invoice_id,r.invoice_id),'card_refund',ip.plan_id,o.id,'',null::text
  from public.credit_purchase_refunds r join public.credit_purchases p on p.user_id=r.user_id and p.card_id=r.card_id and p.id=r.purchase_id
  join public.credit_invoices i on i.id=p.invoice_id and i.user_id=p.user_id
  left join public.installment_parts ip on ip.purchase_id=p.id and ip.user_id=p.user_id
  left join public.recurring_occurrences o on o.purchase_id=p.id and o.user_id=p.user_id
  union all
  select p.id,p.user_id,'card_payment','Pagamento de fatura · '||c.name,p.amount::text,p.paid_on,null::date,p.paid_on,'paid',
    null::uuid,p.account_id,null::uuid,p.card_id,p.invoice_id,'card_payment',null::uuid,null::uuid,'',null::text
  from public.credit_invoice_payments p join public.credit_cards c on c.user_id=p.user_id and c.id=p.card_id
  union all
  select o.id,o.user_id,'expense',o.description,o.amount::text,o.due_on,i.due_on,null::date,'forecast',
    o.category_id,null::uuid,null::uuid,o.card_id,o.invoice_id,'card_forecast',null::uuid,o.id,o.notes,null::text
  from public.recurring_occurrences o join public.credit_invoices i on i.id=o.invoice_id and i.user_id=o.user_id
  where o.card_id is not null and o.state='scheduled'
)
select e.*,
  case when e.kind='transfer' then coalesce(x.nature,'contribution')
    when coalesce(t.investment_return,false) or e.entry_source='redemption_return' then 'investment_return'
    when e.entry_source='investment_fee' then 'investment_fee' end as investment_nature,
  x.source_position_id,x.destination_position_id,x.fee::text as fee,x.updated_at::text as transfer_version,x.realized_return::text as redemption_return
from entries e
left join public.transfers x on e.kind='transfer' and x.user_id=e.user_id and x.id=e.id
left join public.transactions t on e.kind='income' and e.entry_source='core' and t.user_id=e.user_id and t.id=e.id;
revoke all on function public.investment_account_guard(),public.investment_transfer_guard(),
  finance_credit.create_recurring(uuid,text,text,numeric,date,date,integer,text,integer,text,boolean,uuid,uuid,uuid,text,text,uuid),
  public.finance_save_transfer(uuid,boolean,uuid,uuid,numeric,date,text,text,boolean,numeric,uuid,uuid,text,numeric),
  public.finance_cancel_transfer(uuid,text),
  public.investment_create_position(uuid,uuid,text,text,numeric,numeric,date,date,text,text),
  public.investment_value(uuid,uuid,uuid,date,numeric,text,text),
  public.finance_scope_balances(date,date),public.investment_history(date),
  public.recurring_create_contribution(uuid,text,numeric,date,date,integer,text,integer,text,boolean,uuid,uuid,text)
  from public,anon,authenticated;
grant execute on function
  public.finance_save_transfer(uuid,boolean,uuid,uuid,numeric,date,text,text,boolean,numeric,uuid,uuid,text,numeric),
  public.finance_cancel_transfer(uuid,text),
  public.investment_create_position(uuid,uuid,text,text,numeric,numeric,date,date,text,text),
  public.investment_value(uuid,uuid,uuid,date,numeric,text,text),
  public.finance_scope_balances(date,date),public.investment_history(date),
  public.recurring_create_contribution(uuid,text,numeric,date,date,integer,text,integer,text,boolean,uuid,uuid,text)
  to authenticated;

create function public.investment_monthly(p_month date,p_as_of date)
returns table(month date,income text,contributions text,redemptions text,planned_contributions text,
  planned_redemptions text,available_flow text,projected_available_flow text,restricted_result text,projected_restricted_result text,
  goal_mode text,goal_target text,income_categories uuid[])
language sql stable security invoker set search_path='' as $$
  with months as (
    select month_start::date as month,(month_start+interval '1 month')::date as next_month
    from generate_series(date_trunc('month',p_month)-interval '11 months',date_trunc('month',p_month),interval '1 month') month_start
  ), entries as (
    select e.*, (case when e.kind='transfer' and e.investment_nature='redemption' then b.include_available and not b.restricted and b.type<>'meal_voucher'
      else coalesce(a.include_available,true) and not coalesce(a.restricted,false) and coalesce(a.type,'')<>'meal_voucher' end) as available,
      (e.settled_date<=p_as_of and e.status in ('received','paid','transferred')) as realized
    from public.financial_entries e
    left join public.accounts a on a.user_id=e.user_id and a.id=e.account_id
    left join public.accounts b on b.user_id=e.user_id and b.id=e.destination_account_id
    where e.user_id=(select auth.uid()) and e.date>= (select min(m.month) from months m)
      and e.date<(select max(m.next_month) from months m)
      and (e.status in ('received','paid','transferred','pending') and e.kind in ('income','expense','transfer'))
  )
  select m.month,coalesce(sum(e.amount::numeric) filter(where e.kind='income' and e.available and e.realized
      and (g.income_categories is null or e.category_id=any(g.income_categories) or exists(
        select 1 from public.categories c where c.user_id=e.user_id and c.id=e.category_id and c.parent_id=any(g.income_categories)))),0)::text,
    coalesce(sum(e.amount::numeric) filter(where e.investment_nature='contribution' and e.realized),0)::text,
    coalesce(sum(e.amount::numeric) filter(where e.investment_nature='redemption' and e.realized),0)::text,
    coalesce(sum(e.amount::numeric) filter(where e.investment_nature='contribution' and e.realized is not true),0)::text,
    coalesce(sum(e.amount::numeric) filter(where e.investment_nature='redemption' and e.realized is not true),0)::text,
    coalesce(sum(case e.investment_nature when 'contribution' then e.amount::numeric when 'redemption' then coalesce(e.redemption_return::numeric,0)-e.amount::numeric end)
      filter(where e.available and e.realized),0)::text,
    coalesce(sum(case e.investment_nature when 'contribution' then e.amount::numeric when 'redemption' then coalesce(e.redemption_return::numeric,0)-e.amount::numeric end)
      filter(where e.available),0)::text,
    coalesce(sum(case e.kind when 'income' then e.amount::numeric when 'expense' then -e.amount::numeric end)
      filter(where not e.available and e.realized),0)::text,
    coalesce(sum(case e.kind when 'income' then e.amount::numeric when 'expense' then -e.amount::numeric end)
      filter(where not e.available),0)::text,
    g.mode,g.target::text,g.income_categories
  from months m
  left join lateral (
    select goal.mode,goal.target,goal.income_categories from public.investment_goals goal
    where goal.user_id=(select auth.uid()) and goal.month<=m.month order by goal.month desc limit 1
  ) g on true
  left join entries e on e.date>=m.month and e.date<m.next_month
  group by m.month,g.mode,g.target,g.income_categories order by m.month;
$$;

create function public.investment_save_return(p_id uuid,p_description text,p_amount numeric,p_date date,p_due date,p_settled date,
  p_status text,p_account uuid,p_category uuid,p_notes text,p_edit boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare owner uuid:=auth.uid(); existing public.transactions;
begin
  if owner is null then raise exception 'Sessão necessária.' using errcode='42501'; end if;
  perform finance_credit.validate_amount(p_amount);
  perform pg_advisory_xact_lock(hashtextextended(owner::text||':investment',0));
  select * into existing from public.transactions where user_id=owner and id=p_id and investment_return for update;
  if found then
    if p_edit then
      update public.transactions set description=p_description,amount=p_amount,date=p_date,due_date=p_due,
        settled_date=p_settled,status=p_status,account_id=p_account,category_id=p_category,notes=p_notes
      where user_id=owner and id=p_id;
    elsif row(existing.description,existing.amount,existing.date,existing.due_date,existing.settled_date,existing.status,
      existing.account_id,existing.category_id,existing.notes) is distinct from
      row(p_description,p_amount,p_date,p_due,p_settled,p_status,p_account,p_category,p_notes) then
      raise exception 'Identificador de rendimento já utilizado.' using errcode='23505';
    end if;
  elsif p_edit then
    raise exception 'Rendimento indisponível.' using errcode='42501';
  else
    insert into public.transactions(id,user_id,kind,description,amount,date,due_date,settled_date,status,account_id,category_id,notes,investment_return)
    values(p_id,owner,'income',p_description,p_amount,p_date,p_due,p_settled,p_status,p_account,p_category,p_notes,true);
  end if;
  return p_id;
end $$;

create function public.investment_goal_guard() returns trigger
language plpgsql set search_path='' as $$
begin
  if exists(select 1 from unnest(new.income_categories) as choice(id)
    where not exists(select 1 from public.categories where user_id=new.user_id and id=choice.id and kind='income')) then
    raise exception 'Categoria de receita indisponível.' using errcode='22023';
  end if;
  return new;
end $$;
create trigger investment_goal_guard before insert or update on public.investment_goals
  for each row execute function public.investment_goal_guard();
revoke all on function public.investment_goal_guard() from public,anon,authenticated;

revoke all on function public.investment_monthly(date,date),
  public.investment_save_return(uuid,text,numeric,date,date,date,text,uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.investment_monthly(date,date),
  public.investment_save_return(uuid,text,numeric,date,date,date,text,uuid,uuid,text,boolean) to authenticated;


create function public.finance_recognized_obligations(p_today date)
returns table(card_debt text,card_credit text,other_debt text)
language sql stable security invoker set search_path='' as $$
  with movements as (
    select card_id,amount as delta from public.credit_purchases where voided_at is null and purchased_on<=p_today
    union all select card_id,-amount from public.credit_invoice_payments where paid_on<=p_today
    union all select card_id,-amount from public.credit_purchase_refunds where refunded_on<=p_today
  ), card_net as (select sum(delta) as net from movements group by card_id)
  select coalesce((select sum(net) from card_net where net>0),0)::text,
    coalesce((select -sum(net) from card_net where net<0),0)::text,
    coalesce((select sum(amount::numeric) from public.financial_entries
      where kind='expense' and status='pending' and entry_source='core'
        and date<=p_today and recurring_occurrence_id is null and installment_plan_id is null),0)::text;
$$;
revoke all on function public.finance_recognized_obligations(date) from public,anon,authenticated;
grant execute on function public.finance_recognized_obligations(date) to authenticated;

commit;
