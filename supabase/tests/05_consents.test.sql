-- Advertiser consents: written only by the server; each advertiser reads only their own rows.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1', 'shop@test'), ('00000000-0000-0000-0000-0000000000d2', 'other@test');
insert into public.advertiser_consents (user_id, business_name, email, agreement_version, terms_version, context, ip)
values ('00000000-0000-0000-0000-0000000000d1', 'Shop', 'shop@test', 1, 2, 'signup', '203.0.113.7');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  assert (select count(*) from public.advertiser_consents) = 1, 'an advertiser sees their own consent';
  begin
    insert into public.advertiser_consents (user_id, business_name, agreement_version, terms_version, context)
    values ('00000000-0000-0000-0000-0000000000d1', 'Fake', 1, 2, 'signup');
    raise exception 'browsers must not write consents';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.advertiser_consents;
    raise exception 'browsers must not delete consents';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d2","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  assert (select count(*) from public.advertiser_consents) = 0, 'consents are private';
end $$;
reset role;
select set_config('request.jwt.claims', '', false);
