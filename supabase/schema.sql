-- Minhas Finanças: schema inicial (rode no SQL Editor do Supabase)

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  type text not null default 'checking' check (type in ('checking','wallet','meal_voucher')),
  initial_balance numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  kind text not null check (kind in ('income','expense')),
  color text not null default '#94a3b8',
  parent_id uuid references public.categories on delete set null
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  account_id uuid references public.accounts on delete set null,
  category_id uuid references public.categories on delete set null,
  description text not null,
  amount numeric(12,2) not null check (amount > 0),
  kind text not null check (kind in ('income','expense')),
  date date not null,
  created_at timestamptz not null default now()
);
create index on public.transactions (user_id, date);

-- Segurança: cada usuário só enxerga as próprias linhas
alter table public.accounts enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;

create policy "own accounts" on public.accounts for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own categories" on public.categories for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own transactions" on public.transactions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Ao criar a conta, já cria uma conta bancária e categorias padrão
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.accounts (user_id, name) values (new.id, 'Conta principal');
  insert into public.categories (user_id, name, kind, color) values
    (new.id,'Moradia','expense','#3b82f6'),
    (new.id,'Alimentação','expense','#f59e0b'),
    (new.id,'Compras','expense','#ec4899'),
    (new.id,'Transporte','expense','#8b5cf6'),
    (new.id,'Saúde','expense','#14b8a6'),
    (new.id,'Lazer','expense','#f97316'),
    (new.id,'Outros','expense','#94a3b8'),
    (new.id,'Salário','income','#00a878'),
    (new.id,'Investimentos','income','#0ea5e9'),
    (new.id,'Outras receitas','income','#84cc16');
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
