create function studio_document_private.accept_quote(target_proposal_id uuid, expected_version integer, selected_optional_ids uuid[]) returns public.proposals
language plpgsql security definer set search_path='' as $$
declare p public.proposals%rowtype; signer text; base numeric; selected uuid[]; existing uuid[];
begin
 if auth.uid() is null or expected_version is null or selected_optional_ids is null or cardinality(selected_optional_ids)>100 then raise exception 'Invalid proposal selection'; end if;
 select * into p from public.proposals where id=target_proposal_id and deleted_at is null for update;
 if not found or not public.is_portal_contact(p.organization_id,p.contact_id) or not exists(select 1 from public.organizations o where o.id=p.organization_id and o.slug='ec-creative-studios' and o.deleted_at is null) then raise exception 'Proposal not found'; end if;
 if p.version<>expected_version then raise exception 'Proposal changed; reload before accepting';end if;
 select coalesce(array_agg(distinct x order by x),'{}'::uuid[]) into selected from unnest(selected_optional_ids) x;
 if exists(select 1 from unnest(selected) x where x is null or not exists(select 1 from public.proposal_items pi where pi.id=x and pi.proposal_id=p.id and pi.organization_id=p.organization_id and pi.is_optional)) then raise exception 'Invalid optional item'; end if;
 select coalesce(array_agg(pi.id order by pi.id),'{}'::uuid[]) into existing from public.proposal_items pi where pi.proposal_id=p.id and pi.organization_id=p.organization_id and pi.is_optional and pi.is_selected;
 if p.status='accepted' then if existing=selected then return p; else raise exception 'Accepted proposal cannot be changed'; end if;end if;
 if p.status not in ('sent','viewed') or (p.expires_at is not null and p.expires_at<now()) then raise exception 'Proposal is not available for acceptance'; end if;
 if selected<>existing and (p.tax_total<>0 or p.discount_total<>0) then raise exception 'Ask the studio to revise tax or discounted pricing';end if;
 select sum(round(pi.quantity*pi.unit_price,2)) into base from public.proposal_items pi where pi.proposal_id=p.id and pi.organization_id=p.organization_id and (not pi.is_optional or pi.id=any(selected));
 if base is null or base-p.discount_total+p.tax_total<=0 or exists(select 1 from public.proposal_items pi where pi.proposal_id=p.id and pi.unit_price<0) then raise exception 'Invalid proposal total';end if;
 if selected=existing and (base<>p.subtotal or base-p.discount_total+p.tax_total<>p.total) then raise exception 'Proposal amounts require studio review';end if;
 update public.proposal_items set is_selected=id=any(selected) where proposal_id=p.id and organization_id=p.organization_id and is_optional;
 update public.proposals set subtotal=base,total=base-discount_total+tax_total where id=p.id;
 select trim(concat_ws(' ',first_name,last_name)) into signer from public.contacts where id=p.contact_id and organization_id=p.organization_id and deleted_at is null;
 if signer is null or length(signer)<2 then raise exception 'Client name required'; end if;
 return public.portal_accept_proposal(p.id,signer);
end;$$;
revoke all on function studio_document_private.accept_quote(uuid,integer,uuid[]) from public,anon,authenticated,service_role;
grant execute on function studio_document_private.accept_quote(uuid,integer,uuid[]) to authenticated;
create function public.studio_accept_quote(target_proposal_id uuid,expected_version integer,selected_optional_ids uuid[]) returns public.proposals language sql security invoker set search_path='' as $$ select studio_document_private.accept_quote(target_proposal_id,expected_version,selected_optional_ids); $$;
revoke all on function public.studio_accept_quote(uuid,integer,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.studio_accept_quote(uuid,integer,uuid[]) to authenticated;

create function studio_document_private.quote_item_guard() returns trigger language plpgsql security invoker set search_path='' as $$
declare p public.proposals%rowtype; target uuid; slug text;
begin
 if tg_op='UPDATE' and new.proposal_id<>old.proposal_id then raise exception 'Proposal items cannot be reassigned'; end if;
 target:=case when tg_op='DELETE' then old.proposal_id else new.proposal_id end;
 select * into p from public.proposals where id=target for update;
 if not found then if tg_op='DELETE' then return old; end if; return new;end if;
 select o.slug into slug from public.organizations o where o.id=p.organization_id;
 if slug='ec-creative-studios' and p.status<>'draft' then
  if p.status not in ('sent','viewed') or tg_op<>'UPDATE' or current_user in ('authenticated','anon') then raise exception 'Published quote items are immutable';end if;
  if (to_jsonb(new)-'is_selected')<>(to_jsonb(old)-'is_selected') then raise exception 'Published quote prices are immutable';end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end;$$;
revoke all on function studio_document_private.quote_item_guard() from public,anon,authenticated;
create trigger studio_quote_item_guard before insert or update or delete on public.proposal_items for each row execute function studio_document_private.quote_item_guard();
create function studio_document_private.quote_guard() returns trigger language plpgsql security invoker set search_path='' as $$
declare slug text;
begin
 select o.slug into slug from public.organizations o where o.id=old.organization_id;
 if slug='ec-creative-studios' and old.status<>'draft' then
  if tg_op='DELETE' then raise exception 'Published quote cannot be deleted'; end if;
  if new.organization_id<>old.organization_id or new.contact_id<>old.contact_id or new.number<>old.number or new.version<>old.version or new.currency<>old.currency or new.discount_total<>old.discount_total or new.tax_total<>old.tax_total or new.deleted_at is distinct from old.deleted_at or new.terms is distinct from old.terms then raise exception 'Published quote terms are immutable';end if;
  if (new.subtotal<>old.subtotal or new.total<>old.total) and (old.status not in ('sent','viewed') or current_user in ('authenticated','anon')) then raise exception 'Published quote pricing is immutable';end if;
  if new.status<>old.status and current_user in ('authenticated','anon') then raise exception 'Use the authorized quote action';end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end;$$;
revoke all on function studio_document_private.quote_guard() from public,anon,authenticated;
create trigger studio_quote_guard before update or delete on public.proposals for each row execute function studio_document_private.quote_guard();
