begin;

create schema finance_credit;

create table public.credit_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  last_four text check (last_four ~ '^[0-9]{4}$'),
  color text not null default '#7044df' check (color ~ '^#[0-9a-fA-F]{6}$'),
  credit_limit numeric(12,2) not null check (credit_limit >= 0 and credit_limit <> 'NaN'::numeric),
  closing_day smallint not null check (closing_day between 1 and 31),
  due_day smallint not null check (due_day between 1 and 31),
  archived_at timestamptz,
  unique (user_id, id)
);

create table public.credit_invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id uuid not null,
  cycle_month date not null check (extract(day from cycle_month) = 1),
  closes_on date not null,
  due_on date not null check (due_on > closes_on),
  unique (user_id, card_id, cycle_month),
  unique (user_id, card_id, id),
  foreign key (user_id, card_id) references public.credit_cards (user_id, id)
);

create table public.credit_purchases (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id uuid not null,
  invoice_id uuid not null,
  category_id uuid,
  category_kind text generated always as ('expense'::text) stored,
  description text not null check (length(trim(description)) between 1 and 160),
  amount numeric(12,2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  purchased_on date not null,
  requested_cycle date,
  created_at timestamptz not null default now(),
  unique (user_id, card_id, id),
  foreign key (user_id, card_id, invoice_id) references public.credit_invoices (user_id, card_id, id),
  foreign key (user_id, category_kind, category_id) references public.categories (user_id, kind, id)
);

create table public.credit_invoice_payments (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id uuid not null,
  invoice_id uuid not null,
  account_id uuid not null,
  amount numeric(12,2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  paid_on date not null,
  created_at timestamptz not null default now(),
  foreign key (user_id, card_id, invoice_id) references public.credit_invoices (user_id, card_id, id),
  foreign key (user_id, account_id) references public.accounts (user_id, id)
);

create table public.credit_purchase_refunds (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id uuid not null,
  purchase_id uuid not null,
  invoice_id uuid not null,
  credit_invoice_id uuid,
  amount numeric(12,2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  credit_amount numeric(12,2) not null check (credit_amount >= 0 and credit_amount <= amount),
  refunded_on date not null,
  created_at timestamptz not null default now(),
  check ((credit_invoice_id is null) = (credit_amount = 0)),
  foreign key (user_id, card_id, purchase_id) references public.credit_purchases (user_id, card_id, id),
  foreign key (user_id, card_id, invoice_id) references public.credit_invoices (user_id, card_id, id),
  foreign key (user_id, card_id, credit_invoice_id) references public.credit_invoices (user_id, card_id, id)
);

create index credit_purchases_invoice_idx on public.credit_purchases (user_id, card_id, invoice_id);
create index credit_purchases_date_idx on public.credit_purchases (user_id, purchased_on);
create index credit_purchases_category_idx on public.credit_purchases (user_id, category_id);
create index credit_payments_invoice_idx on public.credit_invoice_payments (user_id, card_id, invoice_id);
create index credit_payments_account_date_idx on public.credit_invoice_payments (user_id, account_id, paid_on);
create index credit_refunds_purchase_idx on public.credit_purchase_refunds (user_id, card_id, purchase_id);
create index credit_refunds_invoice_idx on public.credit_purchase_refunds (user_id, card_id, invoice_id);
create index credit_refunds_credit_invoice_idx on public.credit_purchase_refunds (user_id, card_id, credit_invoice_id);
create index credit_refunds_date_idx on public.credit_purchase_refunds (user_id, refunded_on);

alter table public.credit_cards enable row level security;
alter table public.credit_invoices enable row level security;
alter table public.credit_purchases enable row level security;
alter table public.credit_invoice_payments enable row level security;
alter table public.credit_purchase_refunds enable row level security;

create policy credit_cards_read on public.credit_cards for select to authenticated using (user_id = (select auth.uid()));
create policy credit_cards_create on public.credit_cards for insert to authenticated with check (user_id = (select auth.uid()));
create policy credit_cards_change on public.credit_cards for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy credit_invoices_read on public.credit_invoices for select to authenticated using (user_id = (select auth.uid()));
create policy credit_purchases_read on public.credit_purchases for select to authenticated using (user_id = (select auth.uid()));
create policy credit_payments_read on public.credit_invoice_payments for select to authenticated using (user_id = (select auth.uid()));
create policy credit_refunds_read on public.credit_purchase_refunds for select to authenticated using (user_id = (select auth.uid()));

-- Daily values are clamped independently for every calendar month.
create function finance_credit.day_in_month(p_month date, p_day integer) returns date
language sql immutable set search_path = '' as $$
  select p_month + least(p_day - 1, (p_month + interval '1 month')::date - p_month - 1);
$$;

create function finance_credit.cycle_for(p_card public.credit_cards, p_purchase date) returns date
language sql stable set search_path = '' as $$
  select case when p_purchase > coalesce(
                (select i.closes_on from public.credit_invoices i
                 where i.user_id = p_card.user_id and i.card_id = p_card.id and i.cycle_month = m),
                finance_credit.day_in_month(m, p_card.closing_day))
              then (m + interval '1 month')::date else m end
  from (select date_trunc('month', p_purchase::timestamp)::date m) as month;
$$;

create function finance_credit.ensure_invoice(p_card public.credit_cards, p_month date) returns uuid
language plpgsql set search_path = '' as $$
declare
  found_id uuid;
  close_date date;
  due_date date;
begin
  if p_month is null or not isfinite(p_month) or extract(day from p_month) <> 1 then
    raise exception 'Informe o primeiro dia do mês da fatura.' using errcode = '22023';
  end if;
  select i.id into found_id from public.credit_invoices i
    where i.user_id = p_card.user_id and i.card_id = p_card.id and i.cycle_month = p_month;
  if found then return found_id; end if;

  close_date := finance_credit.day_in_month(p_month, p_card.closing_day);
  due_date := finance_credit.day_in_month(p_month, p_card.due_day);
  if due_date <= close_date then
    due_date := finance_credit.day_in_month((p_month + interval '1 month')::date, p_card.due_day);
  end if;
  insert into public.credit_invoices (user_id, card_id, cycle_month, closes_on, due_on)
    values (p_card.user_id, p_card.id, p_month, close_date, due_date)
    returning id into found_id;
  return found_id;
end $$;

create function finance_credit.lock_card(p_id uuid, p_active boolean) returns public.credit_cards
language plpgsql set search_path = '' as $$
declare
  card public.credit_cards;
begin
  select * into card from public.credit_cards
    where id = p_id and user_id = (select auth.uid()) for update;
  if not found or (p_active and card.archived_at is not null) then
    raise exception 'Cartão indisponível.' using errcode = '42501';
  end if;
  return card;
end $$;

create function finance_credit.validate_amount(p_amount numeric) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_amount is null or not (p_amount > 0 and p_amount <= 9999999999.99 and scale(p_amount) <= 2) then
    raise exception 'Informe um valor positivo com até duas casas decimais.' using errcode = '22023';
  end if;
end $$;

-- Apply unused statement credit forward, in chronological order, without rewriting payments.
create view public.credit_invoice_statements with (security_invoker = true) as
with recursive effects as (
  select invoice_id, amount as purchased, 0::numeric as refunded, 0::numeric as paid
  from public.credit_purchases where user_id = (select auth.uid())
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

create view public.credit_card_totals with (security_invoker = true) as
with activity as (
  select card_id, amount as delta from public.credit_purchases
  union all select card_id, -amount from public.credit_invoice_payments
  union all select card_id, -amount from public.credit_purchase_refunds
), totals as (
  select card_id, sum(delta) as net from activity group by card_id
)
select c.id as card_id, greatest(coalesce(t.net, 0), 0)::text as used,
  greatest(c.credit_limit - greatest(coalesce(t.net, 0), 0), 0)::text as available,
  greatest(-coalesce(t.net, 0), 0)::text as net_credit
from public.credit_cards c left join totals t on t.card_id = c.id;

create function finance_credit.invoice_has_history(p_invoice uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.credit_invoice_statements
    where id = p_invoice and (status = 'paid' or payments::numeric > 0 or refunds::numeric > 0)
  );
$$;

create function finance_credit.paid_invoices(p_card public.credit_cards) returns uuid[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(id), '{}'::uuid[]) from public.credit_invoice_statements
    where user_id = p_card.user_id and card_id = p_card.id and status = 'paid';
$$;

create function finance_credit.preserve_paid(p_card public.credit_cards, p_before uuid[]) returns void
language plpgsql set search_path = '' as $$
begin
  if not (p_before <@ finance_credit.paid_invoices(p_card)) then
    raise exception 'A operação alteraria créditos de uma fatura liquidada.' using errcode = '22023';
  end if;
end $$;

create function public.credit_record_purchase(
  p_id uuid, p_card uuid, p_description text, p_amount numeric, p_date date, p_category uuid default null, p_cycle date default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  card public.credit_cards;
  previous public.credit_purchases;
  target uuid;
  parent uuid;
  cycle date;
  paid_before uuid[];
begin
  card := finance_credit.lock_card(p_card, false);
  select * into previous from public.credit_purchases where id = p_id and user_id = card.user_id;
  if found then
    if previous.card_id = p_card and previous.amount = p_amount and previous.purchased_on = p_date
       and previous.description = trim(p_description) and previous.category_id is not distinct from p_category
       and previous.requested_cycle is not distinct from p_cycle then return p_id; end if;
    raise exception 'Identificador já utilizado.' using errcode = '23505';
  end if;
  if card.archived_at is not null then raise exception 'Cartão arquivado.' using errcode = '22023'; end if;

  perform finance_credit.validate_amount(p_amount);
  if p_date is null or not isfinite(p_date) then raise exception 'Data da compra inválida.' using errcode = '22023'; end if;
  if p_category is not null then
    select c.parent_id into parent from public.categories c
      where c.id = p_category and c.user_id = card.user_id and c.kind = 'expense' and c.archived_at is null for share;
    if not found then raise exception 'Categoria indisponível.' using errcode = '22023'; end if;
    if parent is not null then
      perform 1 from public.categories c where c.id = parent and c.user_id = card.user_id and c.archived_at is null for share;
      if not found then raise exception 'Categoria principal indisponível.' using errcode = '22023'; end if;
    end if;
  end if;
  paid_before := finance_credit.paid_invoices(card);
  cycle := coalesce(p_cycle, finance_credit.cycle_for(card, p_date));
  loop
    target := finance_credit.ensure_invoice(card, cycle);
    exit when not exists (select 1 from public.credit_invoice_statements where id = target and status = 'paid');
    if p_cycle is not null then raise exception 'Escolha uma fatura que ainda não esteja liquidada.' using errcode = '22023'; end if;
    cycle := (cycle + interval '1 month')::date;
  end loop;
  insert into public.credit_purchases (id, user_id, card_id, invoice_id, category_id, description, amount, purchased_on, requested_cycle)
    values (p_id, card.user_id, card.id, target, p_category, trim(p_description), p_amount, p_date, p_cycle);
  perform finance_credit.preserve_paid(card, paid_before);
  return p_id;
end $$;

create function public.credit_move_purchase(p_purchase uuid, p_cycle date) returns void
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

create function public.credit_pay_invoice(p_id uuid, p_invoice uuid, p_account uuid, p_amount numeric, p_date date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  invoice public.credit_invoices;
  card public.credit_cards;
  previous public.credit_invoice_payments;
  outstanding numeric;
begin
  select * into invoice from public.credit_invoices where id = p_invoice and user_id = (select auth.uid());
  if not found then raise exception 'Fatura indisponível.' using errcode = '42501'; end if;
  card := finance_credit.lock_card(invoice.card_id, false);
  select * into previous from public.credit_invoice_payments where id = p_id and user_id = card.user_id;
  if found then
    if previous.invoice_id = p_invoice and previous.account_id = p_account and previous.amount = p_amount and previous.paid_on = p_date then return p_id; end if;
    raise exception 'Identificador já utilizado.' using errcode = '23505';
  end if;

  perform finance_credit.validate_amount(p_amount);
  if p_date is null or not isfinite(p_date) or p_date > current_date
     or p_date < (select min(purchased_on) from public.credit_purchases where invoice_id = invoice.id and user_id = card.user_id) then
    raise exception 'Data do pagamento inválida.' using errcode = '22023';
  end if;
  select remaining::numeric into outstanding from public.credit_invoice_statements where id = invoice.id;
  if p_amount > outstanding then raise exception 'Valor superior ao saldo da fatura.' using errcode = '22023'; end if;
  perform 1 from public.accounts where id = p_account and user_id = card.user_id and archived_at is null for share;
  if not found then raise exception 'Conta pagadora indisponível.' using errcode = '42501'; end if;
  insert into public.credit_invoice_payments (id, user_id, card_id, invoice_id, account_id, amount, paid_on)
    values (p_id, card.user_id, card.id, invoice.id, p_account, p_amount, p_date);
  return p_id;
end $$;

create function public.credit_refund_purchase(p_id uuid, p_purchase uuid, p_amount numeric, p_date date) returns uuid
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

-- Card activity participates in competence reporting but only payments affect bank cash.
create or replace view public.financial_entries with (security_invoker = true) as
  select id, user_id, kind, description, amount::text as amount, date, due_date, settled_date, status,
    category_id, account_id, null::uuid as destination_account_id,
    null::uuid as card_id, null::uuid as invoice_id, 'core'::text as entry_source
  from public.transactions
  union all
  select id, user_id, 'transfer', description, amount::text, date, date, date, 'transferred',
    null::uuid, source_account_id, destination_account_id, null::uuid, null::uuid, 'core'
  from public.transfers
  union all
  select p.id, p.user_id, 'expense', p.description, p.amount::text, p.purchased_on, i.due_on, null::date, 'charged',
    p.category_id, null::uuid, null::uuid, p.card_id, p.invoice_id, 'card_purchase'
  from public.credit_purchases p join public.credit_invoices i on i.user_id = p.user_id and i.card_id = p.card_id and i.id = p.invoice_id
  union all
  select r.id, r.user_id, 'expense', 'Estorno · ' || p.description, (-r.amount)::text, r.refunded_on, null::date, null::date, 'refunded',
    p.category_id, null::uuid, null::uuid, r.card_id, coalesce(r.credit_invoice_id, r.invoice_id), 'card_refund'
  from public.credit_purchase_refunds r join public.credit_purchases p on p.user_id = r.user_id and p.card_id = r.card_id and p.id = r.purchase_id
  union all
  select p.id, p.user_id, 'card_payment', 'Pagamento de fatura · ' || c.name, p.amount::text, p.paid_on, null::date, p.paid_on, 'paid',
    null::uuid, p.account_id, null::uuid, p.card_id, p.invoice_id, 'card_payment'
  from public.credit_invoice_payments p join public.credit_cards c on c.user_id = p.user_id and c.id = p.card_id;

create or replace function public.finance_balances(p_as_of date, p_horizon date)
returns table(account_id uuid, accumulated text, forecast text, period_movement text)
language sql stable security invoker set search_path = '' as $$
  with effects as (
    select t.account_id, case when t.kind = 'income' then t.amount else -t.amount end as delta,
           t.settled_date as effective_date, t.due_date
    from public.transactions t
    where t.account_id is not null and t.user_id = (select auth.uid())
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

revoke all on schema finance_credit from public, anon, authenticated;
revoke all on all functions in schema finance_credit from public, anon, authenticated;
revoke all on public.credit_cards, public.credit_invoices, public.credit_purchases,
  public.credit_invoice_payments, public.credit_purchase_refunds, public.credit_invoice_statements,
  public.credit_card_totals from public, anon, authenticated;
grant select on public.credit_cards, public.credit_invoices, public.credit_purchases,
  public.credit_invoice_payments, public.credit_purchase_refunds, public.credit_invoice_statements,
  public.credit_card_totals to authenticated;
grant insert (name, last_four, color, credit_limit, closing_day, due_day),
  update (name, last_four, color, credit_limit, closing_day, due_day, archived_at) on public.credit_cards to authenticated;
revoke all on function public.credit_record_purchase(uuid, uuid, text, numeric, date, uuid, date),
  public.credit_move_purchase(uuid, date), public.credit_pay_invoice(uuid, uuid, uuid, numeric, date),
  public.credit_refund_purchase(uuid, uuid, numeric, date) from public, anon, authenticated;
grant execute on function public.credit_record_purchase(uuid, uuid, text, numeric, date, uuid, date),
  public.credit_move_purchase(uuid, date), public.credit_pay_invoice(uuid, uuid, uuid, numeric, date),
  public.credit_refund_purchase(uuid, uuid, numeric, date) to authenticated;

commit;
