begin;

-- Reject inconsistent legacy links before enforcing ownership and hierarchy.
do $$
begin
  if exists (
    select 1 from public.categories c join public.categories p on p.id = c.parent_id
    where c.user_id <> p.user_id or c.kind <> p.kind or p.parent_id is not null
  ) or exists (
    select 1 from public.transactions t
    left join public.accounts a on a.id = t.account_id
    left join public.categories c on c.id = t.category_id
    where a.user_id <> t.user_id or c.user_id <> t.user_id or c.kind <> t.kind or t.amount = 'NaN'::numeric
  ) or exists (
    select 1 from public.accounts where initial_balance = 'NaN'::numeric
  ) then
    raise exception 'Inconsistent legacy finance links. Review the migration preflight queries before retrying.';
  end if;
end $$;

alter table public.accounts
  drop constraint accounts_type_check,
  add constraint accounts_type_check check (type in ('checking','wallet','meal_voucher','savings','digital','investment','other')),
  add column archived_at timestamptz,
  add column include_available boolean not null default true,
  add column include_net_worth boolean not null default true,
  add constraint accounts_initial_balance_finite check (initial_balance <> 'NaN'::numeric),
  add constraint accounts_owner_key unique (user_id, id);

alter table public.categories
  add column archived_at timestamptz,
  add column icon text not null default 'tag',
  add column is_root boolean generated always as (parent_id is null) stored,
  add column required_parent_root boolean generated always as (true) stored,
  add constraint categories_owner_kind_key unique (user_id, kind, id),
  add constraint categories_root_key unique (user_id, kind, id, is_root),
  drop constraint categories_parent_id_fkey,
  add constraint categories_parent_owner_kind_fk
    foreign key (user_id, kind, parent_id, required_parent_root)
    references public.categories (user_id, kind, id, is_root);

-- Keep the existing date column as the competence date.
alter table public.transactions
  add column status text,
  add column due_date date,
  add column settled_date date;

update public.transactions
set status = case kind when 'income' then 'received' else 'paid' end,
    settled_date = date;

alter table public.transactions
  alter column status set default 'pending',
  alter column status set not null,
  add constraint transactions_amount_finite check (amount <> 'NaN'::numeric),
  add constraint transactions_status_check check (
    (status = 'pending' and due_date is not null and settled_date is null)
    or (settled_date is not null and ((kind = 'income' and status = 'received') or (kind = 'expense' and status = 'paid')))
  ),
  drop constraint transactions_account_id_fkey,
  drop constraint transactions_category_id_fkey,
  add constraint transactions_account_owner_fk foreign key (user_id, account_id) references public.accounts (user_id, id),
  add constraint transactions_category_owner_kind_fk foreign key (user_id, kind, category_id) references public.categories (user_id, kind, id);

create index transactions_account_settled_idx on public.transactions (user_id, account_id, settled_date);
create index transactions_account_due_idx on public.transactions (user_id, account_id, due_date) where status = 'pending';
create index categories_parent_idx on public.categories (user_id, kind, parent_id);
create index transactions_category_idx on public.transactions (user_id, kind, category_id);

-- One row is the whole transfer. Both account effects are derived from it.
create table public.transfers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source_account_id uuid not null,
  destination_account_id uuid not null,
  amount numeric(12,2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  date date not null,
  description text not null default 'Transferência',
  created_at timestamptz not null default now(),
  constraint transfers_distinct_accounts check (source_account_id <> destination_account_id),
  constraint transfers_source_owner_fk foreign key (user_id, source_account_id) references public.accounts (user_id, id),
  constraint transfers_destination_owner_fk foreign key (user_id, destination_account_id) references public.accounts (user_id, id)
);

create index transfers_user_date_idx on public.transfers (user_id, date);
create index transfers_source_idx on public.transfers (user_id, source_account_id);
create index transfers_destination_idx on public.transfers (user_id, destination_account_id);
alter table public.transfers enable row level security;
create policy own_transfers on public.transfers for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Serialize new links against archiving and allow existing links to remain editable.
create function public.check_active_finance_links() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  linked_id uuid;
  linked_accounts uuid[];
  parent uuid;
begin
  if tg_table_name = 'transfers' then
    if tg_op = 'UPDATE' then
      linked_accounts := array[
        case when new.source_account_id is distinct from old.source_account_id then new.source_account_id end,
        case when new.destination_account_id is distinct from old.destination_account_id then new.destination_account_id end
      ];
    else
      linked_accounts := array[new.source_account_id, new.destination_account_id];
    end if;
  elsif tg_table_name = 'transactions' then
    if tg_op = 'INSERT' or new.account_id is distinct from old.account_id then
      linked_accounts := array[new.account_id];
    end if;
    if new.category_id is not null and (tg_op = 'INSERT' or new.category_id is distinct from old.category_id) then
      select c.parent_id into parent from public.categories c
      where c.id = new.category_id and c.user_id = new.user_id and c.archived_at is null
      for share;
      if not found then raise exception 'Categoria indisponível.' using errcode = '23514'; end if;
    end if;
  elsif new.parent_id is not null and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id) then
    parent := new.parent_id;
  end if;

  if parent is not null then
    perform 1 from public.categories c where c.id = parent and c.user_id = new.user_id and c.archived_at is null for share;
    if not found then raise exception 'Categoria principal indisponível.' using errcode = '23514'; end if;
  end if;

  if linked_accounts is not null then
    for linked_id in select id from unnest(linked_accounts) as a(id) where id is not null order by id loop
      perform 1 from public.accounts a where a.id = linked_id and a.user_id = new.user_id and a.archived_at is null for share;
      if not found then raise exception 'Conta indisponível.' using errcode = '23514'; end if;
    end loop;
  end if;

  return new;
end $$;

create trigger transactions_active_links before insert or update on public.transactions
  for each row execute function public.check_active_finance_links();
create trigger categories_active_links before insert or update on public.categories
  for each row execute function public.check_active_finance_links();
create trigger transfers_active_links before insert or update on public.transfers
  for each row execute function public.check_active_finance_links();

create view public.financial_entries with (security_invoker = true) as
  select id, user_id, kind, description, amount::text as amount, date, due_date, settled_date, status,
         category_id, account_id, null::uuid as destination_account_id
  from public.transactions
  union all
  select id, user_id, 'transfer', description, amount::text, date, date, date, 'transferred',
         null::uuid, source_account_id, destination_account_id
  from public.transfers;

-- The end date is inclusive. Pending entries due before the horizon include overdue entries.
create function public.finance_balances(p_as_of date, p_horizon date)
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

revoke all on public.accounts, public.categories, public.transactions, public.transfers, public.financial_entries from public, anon, authenticated;
grant usage on schema public to authenticated;
grant select on public.accounts, public.categories, public.transactions, public.transfers, public.financial_entries to authenticated;
grant insert (name, type, initial_balance, include_available, include_net_worth),
      update (name, type, initial_balance, include_available, include_net_worth, archived_at) on public.accounts to authenticated;
grant insert (name, kind, color, icon, parent_id),
      update (name, kind, color, icon, parent_id, archived_at) on public.categories to authenticated;
grant insert (description, kind, amount, date, due_date, settled_date, status, category_id, account_id),
      update (description, kind, amount, date, due_date, settled_date, status, category_id, account_id),
      delete on public.transactions to authenticated;
grant insert (description, amount, date, source_account_id, destination_account_id),
      update (description, amount, date, source_account_id, destination_account_id), delete on public.transfers to authenticated;
revoke all on function public.finance_balances(date, date), public.check_active_finance_links() from public, anon, authenticated;
grant execute on function public.finance_balances(date, date) to authenticated;

commit;
