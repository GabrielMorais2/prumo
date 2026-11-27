begin;

alter table public.transactions add constraint installment_transaction_owner unique (user_id,id),
  add column voided_at timestamptz;
alter table public.credit_purchases add constraint installment_purchase_owner unique (user_id,id),
  add column voided_at timestamptz;

create table public.installment_plans (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  description text not null check (length(btrim(description)) between 1 and 140),
  original_total numeric(12,2) not null check (original_total > 0 and original_total <> 'NaN'::numeric),
  installment_count smallint not null check (installment_count between 2 and 120),
  purchased_on date not null,
  first_remaining smallint not null check (first_remaining between 1 and installment_count + 1),
  first_schedule date not null,
  historical_paid numeric(12,2) not null check (historical_paid >= 0 and historical_paid <> 'NaN'::numeric),
  method text not null check (method in ('card','boleto','pix','debit','carne','other')),
  card_id uuid,
  account_id uuid,
  category_id uuid,
  category_kind text generated always as ('expense'::text) stored,
  notes text not null default '' check (length(notes) <= 2000),
  registration jsonb not null,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id,id),
  check ((method = 'card' and card_id is not null and account_id is null)
      or (method <> 'card' and card_id is null and account_id is not null)),
  foreign key (user_id,card_id) references public.credit_cards(user_id,id),
  foreign key (user_id,account_id) references public.accounts(user_id,id),
  foreign key (user_id,category_kind,category_id) references public.categories(user_id,kind,id)
);

create table public.installment_parts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id uuid not null,
  number smallint not null check (number > 0),
  original_amount numeric(12,2) not null check (original_amount > 0 and original_amount <> 'NaN'::numeric),
  original_due date not null,
  historical boolean not null,
  transaction_id uuid unique,
  purchase_id uuid unique,
  cancelled_at timestamptz,
  unique (user_id,plan_id,number),
  check (case when historical then transaction_id is null and purchase_id is null
         else (transaction_id is null) <> (purchase_id is null) end),
  foreign key (user_id,plan_id) references public.installment_plans(user_id,id),
  foreign key (user_id,transaction_id) references public.transactions(user_id,id),
  foreign key (user_id,purchase_id) references public.credit_purchases(user_id,id)
);

create table public.installment_events (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id uuid not null,
  action text not null check (action in ('update','edit','cancel','cancel_plan','advance','pay')),
  effective_on date not null,
  details jsonb not null,
  created_at timestamptz not null default now(),
  foreign key (user_id,plan_id) references public.installment_plans(user_id,id)
);

create index installment_plans_card_idx on public.installment_plans(user_id, card_id);
create index installment_plans_account_idx on public.installment_plans(user_id, account_id);
create index installment_plans_category_idx on public.installment_plans(user_id, category_id);
create index installment_events_plan_idx on public.installment_events(user_id, plan_id, created_at);

alter table public.installment_plans enable row level security;
alter table public.installment_parts enable row level security;
alter table public.installment_events enable row level security;
create policy installment_plans_read on public.installment_plans for select to authenticated using (user_id = (select auth.uid()));
create policy installment_parts_read on public.installment_parts for select to authenticated using (user_id = (select auth.uid()));
create policy installment_events_read on public.installment_events for select to authenticated using (user_id = (select auth.uid()));

-- Only the installment RPCs can mutate the banking entry of a plan.
create policy installment_bank_update on public.transactions as restrictive for update to authenticated
  using (not exists (select 1 from public.installment_parts p where p.transaction_id = transactions.id));
create policy installment_bank_delete on public.transactions as restrictive for delete to authenticated
  using (not exists (select 1 from public.installment_parts p where p.transaction_id = transactions.id));

create function finance_credit.check_expense_category(p_user uuid, p_category uuid) returns void
language plpgsql set search_path = '' as $$
declare parent uuid;
begin
  if p_category is null then return; end if;
  select parent_id into parent from public.categories
    where user_id=p_user and id=p_category and kind='expense' and archived_at is null for share;
  if not found then raise exception 'Categoria indisponível.' using errcode='22023'; end if;
  if parent is not null then
    perform 1 from public.categories where user_id=p_user and id=parent and archived_at is null for share;
    if not found then raise exception 'Categoria principal indisponível.' using errcode='22023'; end if;
  end if;
end $$;

create function public.installment_create(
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
    or coalesce(p_method,'') not in ('card','boleto','pix','debit','carne','other')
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

create or replace view public.credit_invoice_statements with (security_invoker = true) as
with recursive effects as (
  select invoice_id, amount as purchased, 0::numeric as refunded, 0::numeric as paid
  from public.credit_purchases where voided_at is null and user_id = (select auth.uid())
  union all
  select invoice_id, 0, amount - credit_amount, 0 from public.credit_purchase_refunds where user_id = (select auth.uid())
  union all
  select credit_invoice_id, 0, credit_amount, 0 from public.credit_purchase_refunds
    where credit_invoice_id is not null and user_id = (select auth.uid())
  union all
  select invoice_id, 0, 0, amount from public.credit_invoice_payments where user_id = (select auth.uid())
), totals as (
  select invoice_id, sum(purchased) as purchases, sum(refunded) as refunds, sum(paid) as payments
  from effects group by invoice_id
), ordered as (
  select i.*, coalesce(t.purchases, 0) as purchases, coalesce(t.refunds, 0) as refunds,
    coalesce(t.payments, 0) as payments, coalesce(t.purchases - t.refunds - t.payments, 0) as net,
    row_number() over (partition by i.user_id, i.card_id order by i.cycle_month) as seq
  from public.credit_invoices i left join totals t on t.invoice_id = i.id
  where i.user_id = (select auth.uid())
), carried as (
  select o.*, 0::numeric as credit_in, greatest(-o.net, 0) as credit_out
  from ordered o where o.seq = 1
  union all
  select o.*, c.credit_out, greatest(c.credit_out - o.net, 0)
  from carried c join ordered o on o.user_id = c.user_id and o.card_id = c.card_id and o.seq = c.seq + 1
)
select id, user_id, card_id, cycle_month, closes_on, due_on,
  purchases::text as purchases, refunds::text as refunds, payments::text as payments,
  least(credit_in, greatest(net, 0))::text as applied_credit,
  greatest(net - credit_in, 0)::text as remaining, credit_out::text as carry_credit,
  case
    when net <= credit_in and purchases > 0 and (payments > 0 or closes_on < current_date) then 'paid'
    when net > credit_in and due_on < current_date then 'overdue'
    when net > credit_in and payments > 0 then 'partial'
    when closes_on < current_date then 'closed'
    else 'open'
  end as status
from carried;

create or replace view public.credit_card_totals with (security_invoker = true) as
with activity as (
  select card_id, amount as delta from public.credit_purchases where voided_at is null
  union all select card_id, -amount from public.credit_invoice_payments
  union all select card_id, -amount from public.credit_purchase_refunds
), totals as (
  select card_id, sum(delta) as net from activity group by card_id
)
select c.id as card_id, greatest(coalesce(t.net, 0), 0)::text as used,
  greatest(c.credit_limit - greatest(coalesce(t.net, 0), 0), 0)::text as available,
  greatest(-coalesce(t.net, 0), 0)::text as net_credit
from public.credit_cards c left join totals t on t.card_id = c.id;

create or replace function public.finance_balances(p_as_of date, p_horizon date)
returns table(account_id uuid, accumulated text, forecast text, period_movement text)
language sql stable security invoker set search_path = '' as $$
  with effects as (
    select t.account_id, case when t.kind = 'income' then t.amount else -t.amount end as delta,
           t.settled_date as effective_date, t.due_date
    from public.transactions t
    where t.voided_at is null and t.account_id is not null and t.user_id = (select auth.uid())
      and (t.settled_date <= greatest(p_as_of, p_horizon)
           or (t.status = 'pending' and t.due_date <= p_horizon))
    union all
    select leg.account_id, leg.delta, t.date, null::date
    from public.transfers t
    cross join lateral (values (t.source_account_id, -t.amount), (t.destination_account_id, t.amount)) leg(account_id, delta)
    where t.user_id = (select auth.uid()) and t.date <= greatest(p_as_of, p_horizon)
    union all
    select p.account_id, -p.amount, p.paid_on, null::date
    from public.credit_invoice_payments p
    where p.user_id = (select auth.uid()) and p.paid_on <= greatest(p_as_of, p_horizon)
  ), totals as (
    select e.account_id,
      sum(e.delta) filter (where e.effective_date <= p_as_of) as realized,
      sum(e.delta) filter (where e.effective_date between date_trunc('month', p_horizon::timestamp)::date and p_as_of) as current_movement,
      sum(e.delta) filter (where e.effective_date <= p_horizon or (e.effective_date is null and e.due_date <= p_horizon)) as projected
    from effects e group by e.account_id
  )
  select a.id, (a.initial_balance + coalesce(t.realized, 0))::text,
         (a.initial_balance + coalesce(t.projected, 0))::text, coalesce(t.current_movement, 0)::text
  from public.accounts a
  left join totals t on t.account_id = a.id
  where a.user_id = (select auth.uid());
$$;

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

create or replace function public.credit_refund_purchase(p_id uuid, p_purchase uuid, p_amount numeric, p_date date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  purchase public.credit_purchases;
  card public.credit_cards;
  previous public.credit_purchase_refunds;
  already_refunded numeric;
  credit numeric;
  target uuid;
  cycle date;
begin
  select * into purchase from public.credit_purchases where id = p_purchase and user_id = (select auth.uid());
  if not found then raise exception 'Compra indisponível.' using errcode = '42501'; end if;
  card := finance_credit.lock_card(purchase.card_id, false);
  select * into purchase from public.credit_purchases where id = p_purchase and user_id = card.user_id;
  select * into previous from public.credit_purchase_refunds where id = p_id and user_id = card.user_id;
  if found then
    if previous.purchase_id = p_purchase and previous.amount = p_amount and previous.refunded_on = p_date then return p_id; end if;
    raise exception 'Identificador já utilizado.' using errcode = '23505';
  end if;

  if purchase.voided_at is not null then raise exception 'Parcela cancelada.' using errcode='22023'; end if;
  perform finance_credit.validate_amount(p_amount);
  if p_date is null or not isfinite(p_date) or p_date > current_date or p_date < purchase.purchased_on then
    raise exception 'Data do estorno inválida.' using errcode = '22023';
  end if;
  select coalesce(sum(amount), 0) into already_refunded
    from public.credit_purchase_refunds where purchase_id = purchase.id and user_id = card.user_id;
  if already_refunded + p_amount > purchase.amount then raise exception 'Valor superior ao saldo estornável.' using errcode = '22023'; end if;

  select p_amount - least(p_amount, remaining::numeric) into credit
    from public.credit_invoice_statements where id = purchase.invoice_id;
  if credit > 0 then
    -- Excess credit never rewrites a paid or partially paid statement.
    cycle := greatest(finance_credit.cycle_for(card, p_date),
      (select cycle_month from public.credit_invoices where id = purchase.invoice_id));
    loop
      target := finance_credit.ensure_invoice(card, cycle);
      exit when not exists (
        select 1 from public.credit_invoice_statements
        where id = target and (status = 'paid' or payments::numeric > 0)
      );
      cycle := (cycle + interval '1 month')::date;
    end loop;
  end if;
  insert into public.credit_purchase_refunds (id, user_id, card_id, purchase_id, invoice_id, credit_invoice_id, amount, credit_amount, refunded_on)
    values (p_id, card.user_id, card.id, purchase.id, purchase.invoice_id, target, p_amount, credit, p_date);
  return p_id;
end $$;


-- Attribute invoice settlement in purchase order. Refunds applied elsewhere do not lower this invoice's allocation twice.
create view public.installment_credit_allocation with (security_invoker=true) as
with refunds as (
  select purchase_id, sum(amount) as refunded, sum(amount-credit_amount) as applied
  from public.credit_purchase_refunds where user_id=(select auth.uid()) group by purchase_id
), costs as (
  select p.id,p.user_id,p.invoice_id,p.created_at,p.amount,coalesce(r.refunded,0) as refunded,
    greatest(p.amount-coalesce(r.applied,0),0) as net
  from public.credit_purchases p left join refunds r on r.purchase_id=p.id
  where p.user_id=(select auth.uid()) and p.voided_at is null
), ordered as (
  select c.*,coalesce(sum(net) over (partition by invoice_id order by created_at,id
    rows between unbounded preceding and 1 preceding),0) as previous_net
  from costs c
)
select o.id,o.user_id,o.refunded,o.net,
  least(o.net,greatest(s.payments::numeric+s.applied_credit::numeric-o.previous_net,0)) as paid,
  greatest(o.net-greatest(s.payments::numeric+s.applied_credit::numeric-o.previous_net,0),0) as remaining
from ordered o join public.credit_invoice_statements s on s.id=o.invoice_id and s.user_id=o.user_id;

create view public.installment_schedule with (security_invoker=true) as
select i.id,i.user_id,i.plan_id,i.number,i.original_amount::text as original_amount,i.original_due,i.historical,
  i.transaction_id,i.purchase_id,p.card_id,p.account_id,cp.invoice_id,
  coalesce(b.amount,cp.amount,i.original_amount)::text as amount,
  coalesce(b.due_date,f.due_on,i.original_due) as due_on,
  coalesce(b.date,f.cycle_month,i.original_due) as competence,
  b.settled_date as paid_on,
  case when i.cancelled_at is not null then 'cancelled'
    when i.historical then 'historical'
    when a.refunded >= cp.amount then 'refunded'
    when b.status='paid' or (cp.id is not null and a.remaining=0) then 'paid'
    when coalesce(b.due_date,f.due_on,i.original_due)<current_date then 'overdue'
    when a.paid>0 then 'partial' else 'pending' end as status,
  (case when i.cancelled_at is not null or i.historical or b.status='paid' then 0
    when cp.id is not null then coalesce(a.remaining,0) else b.amount end)::text as remaining,
  coalesce(a.paid,case when b.status='paid' then b.amount else 0 end)::text as paid_amount,
  coalesce(a.refunded,0)::text as refunded_amount
from public.installment_parts i
join public.installment_plans p on p.id=i.plan_id and p.user_id=i.user_id
left join public.transactions b on b.id=i.transaction_id and b.user_id=i.user_id
left join public.credit_purchases cp on cp.id=i.purchase_id and cp.user_id=i.user_id
left join public.credit_invoices f on f.id=cp.invoice_id and f.user_id=i.user_id
left join public.installment_credit_allocation a on a.id=cp.id and a.user_id=i.user_id;

create or replace view public.financial_entries with (security_invoker = true) as
  select t.id,t.user_id,t.kind,t.description,t.amount::text,t.date,t.due_date,t.settled_date,t.status,
    t.category_id,t.account_id,null::uuid as destination_account_id,
    null::uuid as card_id,null::uuid as invoice_id,'core'::text as entry_source,
    ip.plan_id as installment_plan_id
  from public.transactions t left join public.installment_parts ip on ip.transaction_id=t.id and ip.user_id=t.user_id
  where t.voided_at is null
  union all
  select id,user_id,'transfer',description,amount::text,date,date,date,'transferred',
    null::uuid,source_account_id,destination_account_id,null::uuid,null::uuid,'core',null::uuid
  from public.transfers
  union all
  select p.id,p.user_id,'expense',p.description,p.amount::text,
    case when ip.id is null then p.purchased_on else i.cycle_month end,i.due_on,null::date,'charged',
    p.category_id,null::uuid,null::uuid,p.card_id,p.invoice_id,'card_purchase',ip.plan_id
  from public.credit_purchases p join public.credit_invoices i on i.user_id=p.user_id and i.card_id=p.card_id and i.id=p.invoice_id
  left join public.installment_parts ip on ip.purchase_id=p.id and ip.user_id=p.user_id
  where p.voided_at is null
  union all
  select r.id,r.user_id,'expense','Estorno · '||p.description,(-r.amount)::text,
    case when ip.id is null then r.refunded_on else greatest(r.refunded_on,i.cycle_month) end,null::date,null::date,'refunded',
    p.category_id,null::uuid,null::uuid,r.card_id,coalesce(r.credit_invoice_id,r.invoice_id),'card_refund',ip.plan_id
  from public.credit_purchase_refunds r join public.credit_purchases p on p.user_id=r.user_id and p.card_id=r.card_id and p.id=r.purchase_id
  join public.credit_invoices i on i.id=p.invoice_id and i.user_id=p.user_id
  left join public.installment_parts ip on ip.purchase_id=p.id and ip.user_id=p.user_id
  union all
  select p.id,p.user_id,'card_payment','Pagamento de fatura · '||c.name,p.amount::text,p.paid_on,null::date,p.paid_on,'paid',
    null::uuid,p.account_id,null::uuid,p.card_id,p.invoice_id,'card_payment',null::uuid
  from public.credit_invoice_payments p join public.credit_cards c on c.user_id=p.user_id and c.id=p.card_id;

create function public.installment_update(p_id uuid,p_plan uuid,p_description text,p_category uuid,p_notes text) returns void
language plpgsql security definer set search_path='' as $$
declare
  plan public.installment_plans;
  owner uuid := auth.uid();
  item record;
  label text;
  request jsonb;
  previous jsonb;
begin
  select * into plan from public.installment_plans where id=p_plan and user_id=owner for update;
  if not found then raise exception 'Parcelamento indisponível.' using errcode='42501'; end if;
  request := jsonb_build_object('description',btrim(p_description),'category_id',p_category,'notes',coalesce(p_notes,''));
  select details->'after' into previous from public.installment_events where id=p_id and user_id=owner and plan_id=p_plan and action='update';
  if found then
    if previous=request then return; end if;
    raise exception 'Identificador de operação já utilizado.' using errcode='23505';
  end if;
  if plan.card_id is not null then perform finance_credit.lock_card(plan.card_id,false); end if;
  if p_category is distinct from plan.category_id then perform finance_credit.check_expense_category(owner,p_category); end if;
  update public.installment_plans set description=btrim(p_description),category_id=p_category,notes=coalesce(p_notes,'')
    where id=p_plan and user_id=owner;
  for item in select * from public.installment_schedule where user_id=owner and plan_id=p_plan and status in ('pending','overdue')
    and paid_amount::numeric=0 and refunded_amount::numeric=0 loop
    label := btrim(p_description)||format(' (%s/%s)',item.number,plan.installment_count);
    if item.transaction_id is not null then
      update public.transactions set description=label,category_id=p_category where id=item.transaction_id and user_id=owner;
    else
      update public.credit_purchases set description=label,category_id=p_category where id=item.purchase_id and user_id=owner;
    end if;
  end loop;
  insert into public.installment_events(id,user_id,plan_id,action,effective_on,details)
    values(p_id,owner,p_plan,'update',current_date,jsonb_build_object('before',jsonb_build_object('description',plan.description,'category_id',plan.category_id,'notes',plan.notes),
     'after',request));
end $$;

create function public.installment_manage(
  p_id uuid,p_plan uuid,p_action text,p_parts uuid[],p_date date default null,
  p_discount numeric default 0,p_amount numeric default null
) returns void
language plpgsql security definer set search_path='' as $$
declare
  owner uuid := auth.uid();
  plan public.installment_plans;
  card public.credit_cards;
  part record;
  target uuid;
  cycle date;
  paid_before uuid[];
  selection uuid[];
  count_parts integer;
  discount numeric;
  total_discount bigint;
  n integer := 0;
  new_amount numeric;
  audit jsonb := '[]'::jsonb;
  after_row jsonb;
  request jsonb;
  previous jsonb;
begin
  select * into plan from public.installment_plans where id=p_plan and user_id=owner for update;
  if not found then raise exception 'Parcelamento indisponível.' using errcode='42501'; end if;
  request := jsonb_build_object('ids',p_parts,'date',p_date,'discount',p_discount,'amount',p_amount);
  select details->'request' into previous from public.installment_events
    where id=p_id and user_id=owner and plan_id=p_plan and action=p_action;
  if found then
    if previous=request then return; end if;
    raise exception 'Identificador de operação já utilizado.' using errcode='23505';
  end if;

  if plan.cancelled_at is not null or coalesce(p_action,'') not in ('edit','cancel','cancel_plan','advance','pay') then
    raise exception 'A operação não está disponível.' using errcode='22023';
  end if;
  if plan.card_id is not null then
    card := finance_credit.lock_card(plan.card_id,false);
    paid_before := finance_credit.paid_invoices(card);
  end if;
  if p_action='cancel_plan' then
    select array_agg(id order by number) into selection from public.installment_schedule
      where plan_id=p_plan and user_id=owner and remaining::numeric>0;
  else
    selection := p_parts;
  end if;
  count_parts := coalesce(cardinality(selection),0);
  if count_parts=0
    or ((p_action='edit' or p_action='pay') and count_parts<>1) or
    (select count(*) from public.installment_parts where user_id=owner and plan_id=p_plan and id=any(selection))<>count_parts then
    raise exception 'Selecione parcelas válidas deste parcelamento.' using errcode='22023';
  end if;
  if p_action in ('advance','edit','pay') and (p_date is null or not isfinite(p_date)
    or p_date < case when p_action='edit' and plan.card_id is not null then date_trunc('month',plan.purchased_on::timestamp)::date else plan.purchased_on end
    or (p_action in ('advance','pay') and p_date>current_date)) then
    raise exception 'Data da operação inválida.' using errcode='22023';
  end if;
  if p_action='edit' then perform finance_credit.validate_amount(p_amount); end if;
  if p_discount is null or not (p_discount between 0 and 9999999999.99 and scale(p_discount)<=2)
    or (p_action<>'advance' and p_discount<>0) then
    raise exception 'Desconto inválido.' using errcode='22023';
  end if;
  total_discount := (p_discount*100)::bigint;
  if plan.card_id is not null and p_action in ('edit','advance') then
    if p_action='edit' and extract(day from p_date)<>1 then
      raise exception 'Informe o mês da fatura.' using errcode='22023';
    end if;
    cycle := case when p_action='edit' then p_date else finance_credit.cycle_for(card,p_date) end;
    target := finance_credit.ensure_invoice(card,cycle);
    if exists(select 1 from public.credit_invoice_statements where id=target and
      (status='paid' or (p_action='edit' and due_on<current_date))) then
      raise exception 'A fatura de destino já está liquidada ou vencida.' using errcode='22023';
    end if;
  end if;

  for part in select * from public.installment_schedule
    where user_id=owner and plan_id=p_plan and id=any(selection) order by number loop
    if part.remaining::numeric<=0 or part.historical or part.status='cancelled' then
      raise exception 'Uma das parcelas não tem saldo em aberto.' using errcode='22023';
    end if;
    if p_action in ('edit','advance') and (part.paid_amount::numeric>0 or part.refunded_amount::numeric>0) then
      raise exception 'Parcelas com pagamento ou estorno não podem ser alteradas.' using errcode='22023';
    end if;
    if p_action='edit' and (part.due_on<current_date or (plan.card_id is null and p_date<current_date)) then
      raise exception 'A edição se aplica a parcelas com vencimento futuro.' using errcode='22023';
    end if;
    n := n+1;
    discount := ((total_discount/count_parts)+case when n<=total_discount%count_parts then 1 else 0 end)/100.0;
    new_amount := case when p_action='edit' then p_amount else part.amount::numeric-discount end;
    if p_action in ('cancel','cancel_plan') then
      if part.transaction_id is not null then
        update public.transactions set voided_at=now() where id=part.transaction_id and user_id=owner;
      elsif part.refunded_amount::numeric=0 then
        if part.paid_amount::numeric=0 then
          update public.credit_purchases set voided_at=now() where id=part.purchase_id and user_id=owner;
        else
          update public.credit_purchases set amount=part.paid_amount::numeric where id=part.purchase_id and user_id=owner;
        end if;
      else
        -- A previously refunded purchase keeps its ledger. The remaining credit extinguishes just the unpaid amount.
        perform public.credit_refund_purchase(gen_random_uuid(),part.purchase_id,part.remaining::numeric,current_date);
      end if;
      update public.installment_parts set cancelled_at=now() where id=part.id and user_id=owner;
    elsif p_action='pay' then
      if part.transaction_id is null then raise exception 'Pague a fatura do cartão.' using errcode='22023'; end if;
      update public.transactions set status='paid',settled_date=p_date where id=part.transaction_id and user_id=owner;
    else
      if new_amount<=0 then raise exception 'O desconto deve deixar valor positivo em cada parcela.' using errcode='22023'; end if;
      if part.transaction_id is not null then
        if p_action='advance' and p_date>=part.due_on then
          raise exception 'A antecipação precisa ocorrer antes do vencimento.' using errcode='22023';
        end if;
        update public.transactions set amount=new_amount,date=p_date,due_date=p_date,
          status=case when p_action='advance' then 'paid' else 'pending' end,
          settled_date=case when p_action='advance' then p_date end
          where id=part.transaction_id and user_id=owner;
      else
        if p_action='advance' and cycle>=part.competence then
          raise exception 'A antecipação deve levar a parcela a uma fatura anterior.' using errcode='22023';
        end if;
        update public.credit_purchases set amount=new_amount,invoice_id=target where id=part.purchase_id and user_id=owner;
      end if;
    end if;
    select to_jsonb(s) into after_row from public.installment_schedule s where s.id=part.id and s.user_id=owner;
    audit := audit || jsonb_build_array(jsonb_build_object('before',to_jsonb(part),'after',after_row,'discount',discount));
  end loop;

  if plan.card_id is not null then perform finance_credit.preserve_paid(card,paid_before); end if;
  if p_action='cancel_plan' then
    update public.installment_plans set cancelled_at=now() where id=p_plan and user_id=owner;
  end if;
  insert into public.installment_events(id,user_id,plan_id,action,effective_on,details)
    values(p_id,owner,p_plan,p_action,coalesce(p_date,current_date),jsonb_build_object('request',request,'parts',audit));
end $$;

revoke all on public.installment_plans,public.installment_parts,public.installment_events,
  public.installment_credit_allocation,public.installment_schedule from public,anon,authenticated;
grant select on public.installment_plans,public.installment_parts,public.installment_events,
  public.installment_credit_allocation,public.installment_schedule to authenticated;
revoke all on function finance_credit.check_expense_category(uuid,uuid),
  public.installment_create(uuid,text,numeric,integer,date,date,integer,numeric,text,uuid,uuid,uuid,text),
  public.installment_update(uuid,uuid,text,uuid,text),
  public.installment_manage(uuid,uuid,text,uuid[],date,numeric,numeric) from public,anon,authenticated;
grant execute on function public.installment_create(uuid,text,numeric,integer,date,date,integer,numeric,text,uuid,uuid,uuid,text),
  public.installment_update(uuid,uuid,text,uuid,text),
  public.installment_manage(uuid,uuid,text,uuid[],date,numeric,numeric) to authenticated;

commit;
