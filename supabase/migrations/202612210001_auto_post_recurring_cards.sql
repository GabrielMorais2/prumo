-- Reconcile dated card charges into actual purchases. This records a purchase in
-- the user's ledger; it does not claim that an issuer confirmed the transaction.
create function public.recurring_reconcile_cards(p_through date default current_date) returns integer
language plpgsql security definer set search_path='' as $$
declare
  owner uuid:=auth.uid();
  item record;
  processed integer:=0;
begin
  if owner is null then raise exception 'Sessão necessária.' using errcode='42501'; end if;
  if p_through is null or not isfinite(p_through) or p_through>current_date then
    raise exception 'A reconciliação não pode antecipar cobranças.' using errcode='22023';
  end if;
  -- Match the rule-then-occurrence lock order used by recurring edits and controls.
  perform 1 from public.recurring_rules r
    where r.user_id=owner and r.card_id is not null and r.state='active'
      and exists(select 1 from public.recurring_occurrences o where o.rule_id=r.id and o.user_id=r.user_id
        and o.state='scheduled' and o.purchase_id is null and o.due_on<=p_through)
    order by r.id for update;
  -- Rule locks serialize with edits, pause and end operations. recurring_post
  -- then creates the purchase and changes occurrence state in the same transaction.
  for item in
    select o.id,o.amount,o.due_on
    from public.recurring_occurrences o
    join public.recurring_rules r on r.id=o.rule_id and r.user_id=o.user_id
    where o.user_id=owner and o.card_id is not null and o.state='scheduled'
      and o.purchase_id is null and o.due_on<=p_through and r.state='active'
      and (r.end_on is null or o.due_on<=r.end_on)
    order by o.due_on,o.id
    for update of o
  loop
    perform public.recurring_post(item.id,item.amount,item.due_on);
    processed:=processed+1;
  end loop;
  return processed;
end $$;
revoke all on function public.recurring_reconcile_cards(date) from public,anon,authenticated;
grant execute on function public.recurring_reconcile_cards(date) to authenticated;
