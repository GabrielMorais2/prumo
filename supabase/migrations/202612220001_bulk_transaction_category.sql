create function public.finance_bulk_category(p_ids uuid[],p_category uuid) returns integer
language plpgsql security definer set search_path='' as $$
declare owner uuid:=auth.uid(); changed integer;
begin
  if owner is null then raise exception 'Sessão necessária.' using errcode='42501'; end if;
  if p_ids is null or cardinality(p_ids)=0 or cardinality(p_ids)>200 then raise exception 'Selecione de 1 a 200 lançamentos.' using errcode='22023'; end if;
  if cardinality(p_ids)<>(select count(distinct id) from unnest(p_ids) as selected(id)) then raise exception 'A seleção contém duplicatas.' using errcode='22023'; end if;
  perform 1 from public.transactions t where t.user_id=owner and t.id=any(p_ids)
    and not exists(select 1 from public.recurring_occurrences r where r.user_id=t.user_id and r.transaction_id=t.id)
    and not exists(select 1 from public.installment_parts i where i.user_id=t.user_id and i.transaction_id=t.id)
    order by t.id for update;
  if (select count(*) from public.transactions t where t.user_id=owner and t.id=any(p_ids)
    and not exists(select 1 from public.recurring_occurrences r where r.user_id=t.user_id and r.transaction_id=t.id)
    and not exists(select 1 from public.installment_parts i where i.user_id=t.user_id and i.transaction_id=t.id))<>cardinality(p_ids) then
    raise exception 'A seleção contém lançamentos que não podem ser alterados em lote.' using errcode='22023';
  end if;
  if p_category is not null and not exists(select 1 from public.categories c where c.user_id=owner and c.id=p_category and c.archived_at is null) then
    raise exception 'Categoria indisponível.' using errcode='22023';
  end if;
  update public.transactions t set category_id=p_category where t.user_id=owner and t.id=any(p_ids)
    and (p_category is null or exists(select 1 from public.categories c where c.user_id=owner and c.id=p_category and c.kind=t.kind and c.archived_at is null));
  get diagnostics changed=row_count;
  if changed<>cardinality(p_ids) then raise exception 'A categoria não é compatível com todos os lançamentos.' using errcode='22023'; end if;
  return changed;
end $$;
revoke all on function public.finance_bulk_category(uuid[],uuid) from public,anon,authenticated;
grant execute on function public.finance_bulk_category(uuid[],uuid) to authenticated;

create function public.finance_bulk_delete(p_ids uuid[]) returns integer
language plpgsql security definer set search_path='' as $$
declare owner uuid:=auth.uid(); removed integer;
begin
  if owner is null then raise exception 'Sessão necessária.' using errcode='42501'; end if;
  if p_ids is null or cardinality(p_ids)=0 or cardinality(p_ids)>200 then raise exception 'Selecione de 1 a 200 lançamentos.' using errcode='22023'; end if;
  if cardinality(p_ids)<>(select count(distinct id) from unnest(p_ids) as selected(id)) then raise exception 'A seleção contém duplicatas.' using errcode='22023'; end if;
  perform 1 from public.transactions t where t.user_id=owner and t.id=any(p_ids)
    and not exists(select 1 from public.recurring_occurrences r where r.user_id=t.user_id and r.transaction_id=t.id)
    and not exists(select 1 from public.installment_parts i where i.user_id=t.user_id and i.transaction_id=t.id)
    and not exists(select 1 from public.financial_goal_events g where g.user_id=t.user_id and g.expense_id=t.id)
    order by t.id for update;
  if (select count(*) from public.transactions t where t.user_id=owner and t.id=any(p_ids)
    and not exists(select 1 from public.recurring_occurrences r where r.user_id=t.user_id and r.transaction_id=t.id)
    and not exists(select 1 from public.installment_parts i where i.user_id=t.user_id and i.transaction_id=t.id)
    and not exists(select 1 from public.financial_goal_events g where g.user_id=t.user_id and g.expense_id=t.id))<>cardinality(p_ids) then
    raise exception 'A seleção contém lançamentos que não podem ser excluídos em lote.' using errcode='22023';
  end if;
  delete from public.transactions where user_id=owner and id=any(p_ids);
  get diagnostics removed=row_count;
  if removed<>cardinality(p_ids) then raise exception 'A seleção mudou durante a operação.' using errcode='40001'; end if;
  return removed;
end $$;
revoke all on function public.finance_bulk_delete(uuid[]) from public,anon,authenticated;
grant execute on function public.finance_bulk_delete(uuid[]) to authenticated;
