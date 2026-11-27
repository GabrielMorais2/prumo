begin;

alter table public.transactions add column notes text not null default '' check(length(notes)<=2000),
  add column payment_method text check (payment_method in ('pix','cash','debit','boleto','other'));
alter table public.transfers add column notes text not null default '' check(length(notes)<=2000);
alter table public.credit_purchases add column notes text not null default '' check(length(notes)<=2000);
alter table public.credit_cards add column institution text check(length(institution)<=80),
  add column payment_account_id uuid,
  add constraint credit_cards_payment_owner_fk foreign key (user_id,payment_account_id) references public.accounts(user_id,id);
grant insert (notes,payment_method), update (notes,payment_method) on public.transactions to authenticated;
grant insert (notes), update (notes) on public.transfers to authenticated;
grant insert (institution,payment_account_id), update (institution,payment_account_id) on public.credit_cards to authenticated;

create table public.recurring_rules (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check(kind in ('income','expense')),
  account_id uuid,
  card_id uuid,
  payment_method text check(payment_method in ('pix','cash','debit','boleto','other')),
  frequency text not null check(frequency in ('weekly','fortnightly','monthly','bimonthly','quarterly','semiannual','annual','custom')),
  repeat_every integer not null check(repeat_every between 1 and 365),
  custom_unit text not null check(custom_unit in ('days','weeks','months')),
  start_on date not null,
  end_on date check(end_on>=start_on),
  max_occurrences integer check(max_occurrences between 1 and 10000),
  variable boolean not null,
  state text not null default 'active' check(state in ('active','paused','ended')),
  paused_on date,
  stop_before integer,
  registration jsonb not null,
  created_at timestamptz not null default now(),
  unique(user_id,id),
  unique(user_id,id,kind),
  unique(user_id,id,card_id),
  check((card_id is null and account_id is not null) or (kind='expense' and card_id is not null and account_id is null)),
  foreign key(user_id,account_id) references public.accounts(user_id,id),
  foreign key(user_id,card_id) references public.credit_cards(user_id,id)
);

create table public.recurring_terms (
  user_id uuid not null references auth.users(id) on delete cascade,
  rule_id uuid not null,
  kind text not null,
  from_index integer not null check(from_index>=0),
  description text not null check(length(btrim(description)) between 1 and 140),
  amount numeric(12,2) not null check(amount>0 and amount<>'NaN'::numeric),
  category_id uuid,
  notes text not null default '' check(length(notes)<=2000),
  primary key(rule_id,from_index),
  foreign key(user_id,rule_id,kind) references public.recurring_rules(user_id,id,kind),
  foreign key(user_id,kind,category_id) references public.categories(user_id,kind,id)
);

create table public.recurring_occurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  rule_id uuid not null,
  kind text not null,
  position integer not null check(position>=0),
  scheduled_on date not null,
  due_on date not null,
  description text not null check(length(btrim(description)) between 1 and 140),
  amount numeric(12,2) not null check(amount>0 and amount<>'NaN'::numeric),
  category_id uuid,
  notes text not null default '' check(length(notes)<=2000),
  state text not null default 'scheduled' check(state in ('scheduled','paused','posted','skipped','cancelled')),
  overridden boolean not null default false,
  card_id uuid,
  invoice_id uuid,
  transaction_id uuid unique,
  purchase_id uuid unique,
  unique(rule_id,position),
  check(transaction_id is null or card_id is null),
  check(purchase_id is null or (card_id is not null and invoice_id is not null)),
  foreign key(user_id,rule_id,kind) references public.recurring_rules(user_id,id,kind),
  foreign key(user_id,rule_id,card_id) references public.recurring_rules(user_id,id,card_id),
  foreign key(user_id,kind,category_id) references public.categories(user_id,kind,id),
  foreign key(user_id,card_id,invoice_id) references public.credit_invoices(user_id,card_id,id),
  foreign key(user_id,transaction_id) references public.transactions(user_id,id),
  foreign key(user_id,purchase_id) references public.credit_purchases(user_id,id)
);

create index recurring_rules_user_idx on public.recurring_rules(user_id,state);
create index recurring_terms_owner_idx on public.recurring_terms(user_id,kind,category_id);
create index recurring_occurrences_due_idx on public.recurring_occurrences(user_id,due_on);
create index recurring_occurrences_invoice_idx on public.recurring_occurrences(user_id,invoice_id) where card_id is not null;
create index recurring_occurrences_category_idx on public.recurring_occurrences(user_id,kind,category_id);

alter table public.recurring_rules enable row level security;
alter table public.recurring_terms enable row level security;
alter table public.recurring_occurrences enable row level security;
create policy own_recurring_rules on public.recurring_rules for select to authenticated using(user_id=(select auth.uid()));
create policy own_recurring_terms on public.recurring_terms for select to authenticated using(user_id=(select auth.uid()));
create policy own_recurring_occurrences on public.recurring_occurrences for select to authenticated using(user_id=(select auth.uid()));
create policy recurring_bank_update on public.transactions as restrictive for update to authenticated
  using (not exists(select 1 from public.recurring_occurrences o where o.transaction_id=transactions.id));
create policy recurring_bank_delete on public.transactions as restrictive for delete to authenticated
  using (not exists(select 1 from public.recurring_occurrences o where o.transaction_id=transactions.id));

create function finance_credit.recurring_date(r public.recurring_rules,n integer) returns date
language sql immutable set search_path='' as $$
  select case
    when r.frequency='weekly' or (r.frequency='custom' and r.custom_unit='weeks') then r.start_on + n*r.repeat_every*7
    when r.frequency='fortnightly' then r.start_on+n*r.repeat_every*14
    when r.frequency='custom' and r.custom_unit='days' then r.start_on+n*r.repeat_every
    else finance_credit.day_in_month(
      (date_trunc('month',r.start_on::timestamp)+make_interval(months=>n*r.repeat_every*
        case r.frequency when 'annual' then 12 when 'semiannual' then 6 when 'quarterly' then 3 when 'bimonthly' then 2 else 1 end))::date,
      extract(day from r.start_on)::integer) end;
$$;

create function finance_credit.generate_recurring(r public.recurring_rules,horizon date,skip_from date default null) returns void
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
    elsif not skipped then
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

create function public.recurring_generate(p_horizon date) returns void
language plpgsql security definer set search_path='' as $$
declare r public.recurring_rules;
begin
  if auth.uid() is null then raise exception 'Sessão necessária.' using errcode='42501'; end if;
  if p_horizon is null or not isfinite(p_horizon) or p_horizon>(current_date+interval '5 years')::date then
    raise exception 'A projeção pode ser estendida em até cinco anos.' using errcode='22023';
  end if;
  -- Concurrency follows rule then card; all owners acquire their rule locks in the same order.
  for r in select * from public.recurring_rules where user_id=auth.uid() and state='active' order by id for update loop
    perform finance_credit.generate_recurring(r,p_horizon);
  end loop;
end $$;

create function finance_credit.recurring_category(owner uuid,p_kind text,p_category uuid) returns void
language plpgsql set search_path='' as $$
declare parent uuid;
begin
  if p_category is null then return; end if;
  select parent_id into parent from public.categories where user_id=owner and id=p_category and kind=p_kind and archived_at is null for share;
  if not found then raise exception 'Categoria indisponível.' using errcode='22023'; end if;
  if parent is not null then
    perform 1 from public.categories where user_id=owner and id=parent and archived_at is null for share;
    if not found then raise exception 'Categoria principal indisponível.' using errcode='22023'; end if;
  end if;
end $$;

create function public.recurring_create(p_id uuid,p_kind text,p_description text,p_amount numeric,p_start date,p_end date,
  p_count integer,p_frequency text,p_interval integer,p_unit text,p_variable boolean,p_account uuid,p_card uuid,p_category uuid,
  p_notes text,p_method text) returns uuid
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
  perform pg_advisory_xact_lock(hashtextextended(owner::text||p_id::text,0));
  select * into r from public.recurring_rules where id=p_id and user_id=owner;
  if found then
    if r.registration=material then return p_id; end if;
    raise exception 'Identificador da recorrência já utilizado.' using errcode='23505';
  end if;
  perform finance_credit.recurring_category(owner,p_kind,p_category);
  if p_card is not null then perform finance_credit.lock_card(p_card,true);
  else
    perform 1 from public.accounts where user_id=owner and id=p_account and archived_at is null for share;
    if not found then raise exception 'Conta indisponível.' using errcode='42501'; end if;
  end if;
  insert into public.recurring_rules(id,user_id,kind,account_id,card_id,payment_method,frequency,repeat_every,custom_unit,start_on,end_on,max_occurrences,variable,registration)
    values(p_id,owner,p_kind,p_account,p_card,p_method,p_frequency,p_interval,p_unit,p_start,p_end,p_count,p_variable,material) returning * into r;
  insert into public.recurring_terms(user_id,rule_id,kind,from_index,description,amount,category_id,notes)
    values(owner,p_id,p_kind,0,btrim(p_description),p_amount,p_category,coalesce(p_notes,''));
  perform finance_credit.generate_recurring(r,(current_date+interval '12 months')::date);
  return p_id;
end $$;

create function public.recurring_edit(p_occurrence uuid,p_rule uuid,p_scope text,p_description text,p_amount numeric,
 p_category uuid,p_notes text,p_due date default null) returns void
language plpgsql security definer set search_path='' as $$
declare
  r public.recurring_rules;
  o public.recurring_occurrences;
  selected public.recurring_occurrences;
  idx integer:=0;
  invoice uuid;
  card public.credit_cards;
begin
  select * into r from public.recurring_rules where id=p_rule and user_id=auth.uid() for update;
  if not found then raise exception 'Recorrência indisponível.' using errcode='42501'; end if;
  if coalesce(p_scope,'') not in ('one','future','all') then raise exception 'Escolha o alcance da alteração.' using errcode='22023'; end if;
  perform finance_credit.validate_amount(p_amount);
  perform finance_credit.recurring_category(r.user_id,r.kind,p_category);
  if p_scope<>'all' then
    select * into selected from public.recurring_occurrences where id=p_occurrence and rule_id=r.id and user_id=r.user_id;
    if not found or selected.state not in ('scheduled','paused') then raise exception 'Ocorrência indisponível para edição.' using errcode='22023'; end if;
    idx:=selected.position;
  end if;
  if r.card_id is not null then card:=finance_credit.lock_card(r.card_id,false); end if;
  if p_scope<>'one' then
    delete from public.recurring_terms where rule_id=r.id and user_id=r.user_id and from_index>=idx;
    insert into public.recurring_terms(user_id,rule_id,kind,from_index,description,amount,category_id,notes)
      values(r.user_id,r.id,r.kind,idx,btrim(p_description),p_amount,p_category,coalesce(p_notes,''));
  end if;

  for o in select * from public.recurring_occurrences
    where user_id=r.user_id and rule_id=r.id and state in ('scheduled','paused')
      and ((p_scope='one' and id=p_occurrence)
        or (p_scope<>'one' and position>=idx and (not overridden or id=p_occurrence))) order by position loop
    if p_scope='one' and p_due is not null then
      if not isfinite(p_due) or p_due<'1900-01-01' or p_due>(current_date+interval '5 years')::date then
        raise exception 'Data fora do período permitido.' using errcode='22023';
      end if;
      o.due_on:=p_due;
    end if;
    invoice:=o.invoice_id;
    if r.card_id is not null and p_scope='one' and p_due is not null then
      invoice:=finance_credit.ensure_invoice(card,finance_credit.cycle_for(card,o.due_on));
    end if;
    update public.recurring_occurrences set description=btrim(p_description),amount=p_amount,
      category_id=p_category,notes=coalesce(p_notes,''),due_on=o.due_on,invoice_id=invoice,
      overridden=(p_scope='one') where id=o.id and user_id=r.user_id;
    if o.transaction_id is not null then
      update public.transactions set description=btrim(p_description),amount=p_amount,category_id=p_category,
        notes=coalesce(p_notes,''),date=o.due_on,due_date=o.due_on where id=o.transaction_id and user_id=r.user_id;
    end if;
  end loop;
end $$;

create function public.recurring_post(p_occurrence uuid,p_amount numeric,p_date date) returns void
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
    elsif not exists(select 1 from public.credit_purchases where id=o.purchase_id and user_id=r.user_id and purchased_on=p_date) then
      raise exception 'Uma cobrança confirmada mantém a data da compra.' using errcode='22023';
    end if;
    return;
  end if;
  if o.state<>'scheduled' then raise exception 'Esta ocorrência não pode ser efetivada.' using errcode='22023'; end if;
  if r.card_id is not null then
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

create function public.recurring_control(p_rule uuid,p_action text,p_occurrence uuid default null) returns void
language plpgsql security definer set search_path='' as $$
declare
  r public.recurring_rules;
  o public.recurring_occurrences;
  cutoff integer;
begin
  select * into r from public.recurring_rules where id=p_rule and user_id=auth.uid() for update;
  if not found then raise exception 'Recorrência indisponível.' using errcode='42501'; end if;
  if p_action='skip' then
    update public.recurring_occurrences set state='skipped' where id=p_occurrence and rule_id=r.id and user_id=r.user_id
      and state in ('scheduled','paused') returning * into o;
    if found then update public.transactions set voided_at=now() where id=o.transaction_id and user_id=r.user_id; end if;
  elsif p_action='pause' and r.state='active' then
    update public.recurring_rules set state='paused',paused_on=current_date where id=r.id and user_id=r.user_id;
    with hidden as (
      update public.recurring_occurrences set state='paused' where rule_id=r.id and user_id=r.user_id
        and state='scheduled' and due_on>=current_date returning transaction_id
    ) update public.transactions set voided_at=now() where id in(select transaction_id from hidden) and user_id=r.user_id;
  elsif p_action='resume' and r.state='paused' then
    perform finance_credit.generate_recurring(r,current_date,r.paused_on);
    update public.recurring_occurrences set state='skipped' where rule_id=r.id and user_id=r.user_id and state='paused' and due_on<current_date;
    with restored as (
      update public.recurring_occurrences set state='scheduled' where rule_id=r.id and user_id=r.user_id
        and state='paused' and due_on>=current_date returning transaction_id
    ) update public.transactions set voided_at=null where id in(select transaction_id from restored) and user_id=r.user_id;
    update public.recurring_rules set state='active',paused_on=null where id=r.id and user_id=r.user_id returning * into r;
    perform finance_credit.generate_recurring(r,(current_date+interval '12 months')::date);
  elsif p_action in ('end','cancel_future') and r.state<>'ended' then
    if p_occurrence is not null and p_action='cancel_future' then
      select position into cutoff from public.recurring_occurrences where id=p_occurrence and rule_id=r.id and user_id=r.user_id;
      if not found then raise exception 'Ocorrência indisponível.' using errcode='42501'; end if;
    end if;
    with hidden as (
      update public.recurring_occurrences set state='cancelled' where rule_id=r.id and user_id=r.user_id
        and state in ('scheduled','paused') and (case when cutoff is not null then position>=cutoff else due_on>=current_date end)
        returning transaction_id
    ) update public.transactions set voided_at=now() where id in(select transaction_id from hidden) and user_id=r.user_id;
    update public.recurring_occurrences set state='skipped'
      where rule_id=r.id and user_id=r.user_id and state='paused' and due_on<current_date;
    update public.recurring_rules set state='ended',stop_before=cutoff where id=r.id and user_id=r.user_id;
  end if;
end $$;

create function public.credit_record_single(p_id uuid,p_card uuid,p_description text,p_amount numeric,p_date date,
 p_category uuid,p_cycle date,p_notes text) returns uuid
language plpgsql security definer set search_path='' as $$
declare purchase uuid;
begin
  purchase:=public.credit_record_purchase(p_id,p_card,p_description,p_amount,p_date,p_category,p_cycle);
  update public.credit_purchases set notes=coalesce(p_notes,'') where id=purchase and user_id=auth.uid();
  return purchase;
end $$;

create view public.recurring_series with (security_invoker=true) as
select r.id,r.user_id,r.kind,r.account_id,r.card_id,r.frequency,r.repeat_every,r.custom_unit,r.start_on,r.end_on,
 r.max_occurrences,r.variable,
 case when r.state='active' and (r.end_on<current_date or (r.max_occurrences is not null and exists(
    select 1 from public.recurring_occurrences last where last.user_id=r.user_id and last.rule_id=r.id and last.position=r.max_occurrences-1
  ))) and not exists(select 1 from public.recurring_occurrences pending where pending.user_id=r.user_id and pending.rule_id=r.id
    and pending.state in ('scheduled','paused')) then 'ended' else r.state end as state,
 r.payment_method,t.description,t.amount::text,t.category_id,t.notes
from public.recurring_rules r
join lateral (select * from public.recurring_terms t where t.rule_id=r.id and t.user_id=r.user_id order by t.from_index desc limit 1) t on true;

create view public.recurring_occurrence_feed with (security_invoker=true) as
select o.id,o.user_id,o.rule_id,o.kind,o.position,o.due_on,o.description,o.amount::text,o.category_id,o.notes,
 o.state,o.card_id,o.invoice_id,o.purchase_id,o.transaction_id,b.settled_date,c.purchased_on as charged_on,i.cycle_month,i.due_on as invoice_due,
 r.account_id
from public.recurring_occurrences o
join public.recurring_rules r on r.id=o.rule_id and r.user_id=o.user_id
left join public.transactions b on b.id=o.transaction_id and b.user_id=o.user_id
left join public.credit_purchases c on c.id=o.purchase_id and c.user_id=o.user_id
left join public.credit_invoices i on i.id=o.invoice_id and i.user_id=o.user_id;

revoke all on public.recurring_rules,public.recurring_terms,public.recurring_occurrences,public.recurring_series,public.recurring_occurrence_feed
 from public,anon,authenticated;
grant select on public.recurring_rules,public.recurring_terms,public.recurring_occurrences,public.recurring_series,public.recurring_occurrence_feed to authenticated;
revoke all on function finance_credit.recurring_date(public.recurring_rules,integer),
 finance_credit.generate_recurring(public.recurring_rules,date,date),finance_credit.recurring_category(uuid,text,uuid),
 public.recurring_create(uuid,text,text,numeric,date,date,integer,text,integer,text,boolean,uuid,uuid,uuid,text,text),
 public.recurring_generate(date),public.recurring_edit(uuid,uuid,text,text,numeric,uuid,text,date),
 public.recurring_post(uuid,numeric,date),public.recurring_control(uuid,text,uuid),
 public.credit_record_single(uuid,uuid,text,numeric,date,uuid,date,text) from public,anon,authenticated;
grant execute on function public.recurring_create(uuid,text,text,numeric,date,date,integer,text,integer,text,boolean,uuid,uuid,uuid,text,text),
 public.recurring_generate(date),public.recurring_edit(uuid,uuid,text,text,numeric,uuid,text,date),
 public.recurring_post(uuid,numeric,date),public.recurring_control(uuid,text,uuid),
 public.credit_record_single(uuid,uuid,text,numeric,date,uuid,date,text) to authenticated;

create or replace function public.credit_move_purchase(p_purchase uuid, p_cycle date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  purchase public.credit_purchases;
  card public.credit_cards;
  target uuid;
  paid_before uuid[];
begin
  select * into purchase from public.credit_purchases where id = p_purchase and user_id = (select auth.uid());
  if not found then raise exception 'Compra indisponível.' using errcode = '42501'; end if;
  card := finance_credit.lock_card(purchase.card_id, false);
  select * into purchase from public.credit_purchases where id = p_purchase and user_id = card.user_id;
  if purchase.voided_at is not null or exists (select 1 from public.installment_parts where user_id=card.user_id and purchase_id=purchase.id) then
    raise exception 'Gerencie esta compra em Parcelamentos.' using errcode='22023';
  end if;
  if exists(select 1 from public.recurring_occurrences where user_id=card.user_id and purchase_id=purchase.id) then
    raise exception 'A cobrança confirmada mantém o vínculo com a fatura.' using errcode='22023';
  end if;
  target := finance_credit.ensure_invoice(card, p_cycle);
  if target = purchase.invoice_id then return; end if;
  if finance_credit.invoice_has_history(purchase.invoice_id) or finance_credit.invoice_has_history(target)
    or exists (select 1 from public.credit_purchase_refunds where purchase_id = purchase.id and user_id = card.user_id) then
    raise exception 'Faturas com baixa ou estorno preservam o histórico.' using errcode = '22023';
  end if;
  paid_before := finance_credit.paid_invoices(card);
  update public.credit_purchases set invoice_id = target where id = purchase.id and user_id = card.user_id;
  perform finance_credit.preserve_paid(card, paid_before);
end $$;

create or replace view public.financial_entries with (security_invoker=true) as
  select t.id,t.user_id,t.kind,t.description,t.amount::text,t.date,t.due_date,t.settled_date,t.status,t.category_id,t.account_id,
    null::uuid as destination_account_id,null::uuid as card_id,null::uuid as invoice_id,'core'::text as entry_source,
    ip.plan_id as installment_plan_id,o.id as recurring_occurrence_id,t.notes,t.payment_method
  from public.transactions t
  left join public.installment_parts ip on ip.transaction_id=t.id and ip.user_id=t.user_id
  left join public.recurring_occurrences o on o.transaction_id=t.id and o.user_id=t.user_id
  where t.voided_at is null
  union all
  select id,user_id,'transfer',description,amount::text,date,date,date,'transferred',
    null::uuid,source_account_id,destination_account_id,null::uuid,null::uuid,'core',null::uuid,null::uuid,notes,null::text
  from public.transfers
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
  where o.card_id is not null and o.state='scheduled';

create view public.credit_invoice_activity with (security_invoker=true) as
select invoice_id, count(*)::integer as item_count,
  coalesce(sum(amount::numeric) filter(where entry_source='card_forecast'),0)::text as projected
from public.financial_entries where invoice_id is not null group by invoice_id;
revoke all on public.credit_invoice_activity from public,anon,authenticated;
grant select on public.credit_invoice_activity to authenticated;

alter table public.installment_plans drop constraint installment_plans_method_check,
  add constraint installment_plans_method_check check (method in ('card','boleto','pix','cash','debit','carne','other'));

create or replace function public.installment_create(
  p_id uuid, p_description text, p_total numeric, p_count integer, p_purchase date,
  p_first date, p_next integer, p_historical numeric, p_method text, p_account uuid,
  p_card uuid, p_category uuid, p_notes text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
  card public.credit_cards;
  plan public.installment_plans;
  effective_first date;
  nominal_cents bigint;
  nominal_past numeric;
  installment_amount numeric;
  scheduled date;
  scheduled_month date;
  invoice uuid;
  invoice_due date;
  entry uuid;
  n integer;
  paid_before uuid[];
  initial_request jsonb;
begin
  if owner is null then raise exception 'Sessão necessária.' using errcode='42501'; end if;
  if p_id is null then raise exception 'Identificador inválido.' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner::text || p_id::text, 0));
  perform finance_credit.validate_amount(p_total);
  if p_count is null or p_count not between 2 and 120 or p_next is null or p_next not between 1 and p_count + 1
    or p_total * 100 < p_count or p_purchase is null or not isfinite(p_purchase)
    or (p_first is null and (p_method <> 'card' or p_next > 1))
    or (p_first is not null and not isfinite(p_first))
    or (p_historical is not null and not (p_historical between 0 and 9999999999.99 and scale(p_historical) <= 2))
    or (p_next = 1 and coalesce(p_historical,0) <> 0)
    or coalesce(p_method,'') not in ('card','boleto','pix','cash','debit','carne','other')
    or (p_method='card' and (p_card is null or p_account is not null))
    or (p_method<>'card' and (p_card is not null or p_account is null)) then
    raise exception 'Confira quantidade, valor, forma de pagamento e datas.' using errcode='22023';
  end if;

  nominal_cents := (p_total * 100)::bigint;
  nominal_past := ((nominal_cents / p_count) * (p_next - 1) + least(nominal_cents % p_count, p_next - 1)) / 100.0;
  initial_request := jsonb_build_object('description',btrim(p_description),'total',p_total,'count',p_count,'purchase',p_purchase,
    'first',p_first,'next',p_next,'historical',coalesce(p_historical,nominal_past),'method',p_method,
    'account',p_account,'card',p_card,'category',p_category,'notes',coalesce(p_notes,''));
  select * into plan from public.installment_plans where id=p_id and user_id=owner;
  if found then
    if plan.registration=initial_request then return p_id; end if;
    raise exception 'Identificador de parcelamento já utilizado.' using errcode='23505';
  end if;

  perform finance_credit.check_expense_category(owner,p_category);
  if p_method = 'card' then
    card := finance_credit.lock_card(p_card,true);
    effective_first := coalesce(p_first,finance_credit.cycle_for(card,p_purchase));
    if extract(day from effective_first) <> 1
       or effective_first < date_trunc('month',p_purchase::timestamp)::date then
      raise exception 'Selecione um mês de fatura válido para a compra.' using errcode='22023';
    end if;
    paid_before := finance_credit.paid_invoices(card);
  else
    perform 1 from public.accounts where user_id=owner and id=p_account and archived_at is null for share;
    if not found then raise exception 'Conta indisponível.' using errcode='42501'; end if;
    effective_first := p_first;
    if effective_first < p_purchase then raise exception 'O vencimento deve ser igual ou posterior à compra.' using errcode='22023'; end if;
  end if;

  insert into public.installment_plans
    (id,user_id,description,original_total,installment_count,purchased_on,first_remaining,first_schedule,historical_paid,method,account_id,card_id,category_id,notes,registration)
    values (p_id,owner,btrim(p_description),p_total,p_count,p_purchase,p_next,effective_first,
      coalesce(p_historical,nominal_past),p_method,p_account,p_card,p_category,coalesce(p_notes,''),initial_request);

  for n in 1..p_count loop
    installment_amount := (nominal_cents / p_count + case when n <= nominal_cents % p_count then 1 else 0 end) / 100.0;
    scheduled_month := (date_trunc('month',effective_first::timestamp) + make_interval(months => n-p_next))::date;
    scheduled := finance_credit.day_in_month(scheduled_month,extract(day from effective_first)::integer);
    entry := null;
    if n >= p_next then
      if p_method = 'card' then
        invoice := finance_credit.ensure_invoice(card,scheduled_month);
        if exists (select 1 from public.credit_invoice_statements s where s.id=invoice and s.status='paid') then
          raise exception 'Uma das faturas já está liquidada. Escolha outro ciclo inicial.' using errcode='22023';
        end if;
        select due_on into invoice_due from public.credit_invoices where id=invoice and user_id=owner;
        scheduled := invoice_due;
        entry := gen_random_uuid();
        insert into public.credit_purchases (id,user_id,card_id,invoice_id,category_id,description,amount,purchased_on)
          values (entry,owner,p_card,invoice,p_category,btrim(p_description) || format(' (%s/%s)',n,p_count),installment_amount,p_purchase);
      else
        insert into public.transactions (user_id,account_id,category_id,description,amount,kind,date,due_date,status)
          values (owner,p_account,p_category,btrim(p_description) || format(' (%s/%s)',n,p_count),installment_amount,'expense',scheduled,scheduled,'pending')
          returning id into entry;
      end if;
    end if;
    insert into public.installment_parts (user_id,plan_id,number,original_amount,original_due,historical,transaction_id,purchase_id)
      values (owner,p_id,n,installment_amount,scheduled,n<p_next,
        case when p_method <> 'card' then entry end,case when p_method = 'card' then entry end);
  end loop;
  if p_method='card' then perform finance_credit.preserve_paid(card,paid_before); end if;
  return p_id;
end $$;


commit;
