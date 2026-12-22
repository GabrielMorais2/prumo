create unique index prumo_category_owner on public.categories(user_id,id);
create table public.prumo_preferences (
 user_id uuid primary key default auth.uid() references auth.users on delete cascade,
 expense uuid, income uuid, card uuid, method text check(method in ('pix','cash','debit','boleto','other','credit')),
 zone text not null default 'America/Recife' check(zone in ('America/Recife','America/Sao_Paulo','America/Manaus','America/Rio_Branco','America/Noronha')),
 hidden text[] not null default '{}', muted text[] not null default '{}',
 days integer not null default 3 check(days between 0 and 30),
 privacy boolean not null default false,
 avatar text check(avatar in ('🌱','🌊','☀️','🌙','🐱','🐶')),
 foreign key(user_id,expense) references public.accounts(user_id,id),
 foreign key(user_id,income) references public.accounts(user_id,id),
 foreign key(user_id,card) references public.credit_cards(user_id,id)
);
create table public.prumo_templates (
 user_id uuid default auth.uid() references auth.users on delete cascade,
 id uuid default gen_random_uuid(), primary key(user_id,id),
 name text not null check(length(trim(name)) between 1 and 60),
 description text not null check(length(trim(description)) between 1 and 160),
 kind text not null check(kind in ('expense','income')),
 amount numeric(12,2) check(amount>0), category_id uuid, account_id uuid, card_id uuid,
 method text check(method in ('pix','cash','debit','boleto','other')),
 rank integer not null default 0, icon text, color text,
 check(card_id is null or (kind='expense' and account_id is null)),
 foreign key(user_id,category_id) references public.categories(user_id,id),
 foreign key(user_id,account_id) references public.accounts(user_id,id),
 foreign key(user_id,card_id) references public.credit_cards(user_id,id)
);
create table public.prumo_rules (
 user_id uuid default auth.uid() references auth.users on delete cascade,
 id uuid default gen_random_uuid(), primary key(user_id,id),
 keyword text not null check(length(trim(keyword)) between 2 and 160),
 exact boolean not null default false, priority integer not null default 0, active boolean not null default true,
 category_id uuid not null, foreign key(user_id,category_id) references public.categories(user_id,id)
);
create table public.prumo_reads (
 user_id uuid default auth.uid() references auth.users on delete cascade,
 event text check(length(event)<=256), primary key(user_id,event),
 title text, detail text, alert_group text,
 dismissed boolean not null default false, seen_at timestamptz not null default now()
);
do $$ declare t text; begin
 foreach t in array array['prumo_preferences','prumo_templates','prumo_rules','prumo_reads'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public, anon, authenticated',t);
 execute format('grant select,insert,update,delete on public.%I to authenticated',t);
 execute format('create policy own on public.%I for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()))',t);
 end loop;
end $$;

create function public.prumo_clear_default() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='accounts' then
 update public.prumo_preferences set expense=nullif(expense,new.id),income=nullif(income,new.id) where user_id=new.user_id and new.id in (expense,income);
 else
 update public.prumo_preferences set card=null where user_id=new.user_id and card=new.id;
 end if;
 return new;
end $$;
revoke all on function public.prumo_clear_default() from public,anon,authenticated;
create trigger clear_account_default after update of archived_at on public.accounts for each row when(new.archived_at is not null) execute function public.prumo_clear_default();
create trigger clear_card_default after update of archived_at on public.credit_cards for each row when(new.archived_at is not null) execute function public.prumo_clear_default();

create function public.prumo_normalize(value text) returns text
language sql immutable strict set search_path='' as $$
 select translate(lower(trim(regexp_replace(value,'[[:space:]]+',' ','g'))),'áàãâäéèêëíìîïóòõôöúùûüç','aaaaaeeeeiiiiooooouuuuc')
$$;
create function public.prumo_suggest(p_text text,p_kind text) returns uuid
language sql stable security invoker set search_path='' as $$
 with input as (select public.prumo_normalize(p_text) as term),
 eligible as (select c.id from public.categories c left join public.categories parent
 on parent.user_id=c.user_id and parent.id=c.parent_id
 where c.user_id=(select auth.uid()) and c.kind::text=p_kind and c.archived_at is null and parent.archived_at is null),
 history as (
 select e.category_id,case when e.description=trim(p_text) then 4
 when public.prumo_normalize(e.description)=term then 3 else 1 end as score
 from public.financial_entries e join eligible c on c.id=e.category_id cross join input
 where e.kind::text=p_kind and length(term) between 2 and 160
 and (starts_with(public.prumo_normalize(e.description),term) or
 (length(public.prumo_normalize(e.description))>=3 and starts_with(term,public.prumo_normalize(e.description))))
 order by e.date desc,e.id limit 500
 ), candidates as (
 select category_id,score,count(*) as weight from history group by category_id,score
 union all
 select r.category_id,2,r.priority from public.prumo_rules r join eligible c on c.id=r.category_id cross join input
 where r.active and r.user_id=(select auth.uid()) and length(term) between 2 and 160
 and case when r.exact then term=public.prumo_normalize(r.keyword) else strpos(term,public.prumo_normalize(r.keyword))>0 end
 )
 select category_id from candidates order by score desc,weight desc,category_id limit 1
$$;
revoke all on function public.prumo_normalize(text),public.prumo_suggest(text,text) from public,anon,authenticated;
grant execute on function public.prumo_normalize(text),public.prumo_suggest(text,text) to authenticated;
