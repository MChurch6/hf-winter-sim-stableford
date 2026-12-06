begin;
create schema if not exists hf_private;
revoke all on schema hf_private from public, anon, authenticated;
create table hf_private.event (
  id integer primary key check (id=1), course text, tees text,
  pars integer[], indexes integer[], phase text not null default 'setup',
  admin_hash text not null
);
insert into hf_private.event(id,admin_hash) values(1,'673e3dc2c45e6bf7c49b20355d9aeaa6e9c56008c36aa542c02baf600de34c19');
create table hf_private.player (
  id uuid primary key default gen_random_uuid(), name text not null,
  handicap integer check(handicap between -10 and 54), owner_hash text not null unique
);
create unique index player_name on hf_private.player(lower(name));
create table hf_private.score (
  player uuid references hf_private.player, hole integer check(hole between 1 and 18),
  strokes integer not null check(strokes between 0 and 99), primary key(player,hole)
);
create function public.event_board() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('course',e.course,'tees',e.tees,'pars',e.pars,'indexes',e.indexes,'phase',e.phase,
 'players',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'handicap',p.handicap,
 'holes',coalesce((select jsonb_object_agg(s.hole,s.strokes) from hf_private.score s where s.player=p.id),'{}'::jsonb)) order by p.name)
 from hf_private.player p),'[]'::jsonb)) from hf_private.event e where e.id=1
$$;
create function public.event_action(action text, claim text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 e hf_private.event; p hf_private.player; owner_key text; is_admin boolean; target uuid;
 h integer; g integer; new_pars integer[]; idx integer[]; nickname text;
begin
 if claim is null or length(claim)<32 or length(claim)>128 then raise exception 'Invalid access key'; end if;
 owner_key:=encode(sha256(convert_to(claim,'UTF8')),'hex');
 select * into strict e from hf_private.event where id=1 for update;
 is_admin:=owner_key=e.admin_hash;
 if action='join' then
   select * into p from hf_private.player where owner_hash=owner_key;
   if found then return to_jsonb(p.id); end if;
   if e.phase='closed' then raise exception 'Scoring is closed'; end if;
   nickname:=trim(payload->>'name');
   if nickname is null or length(nickname) not between 1 and 40 then raise exception 'Enter a name of 1 to 40 characters'; end if;
   insert into hf_private.player(name,owner_hash) values(nickname,owner_key) returning id into target;
   return to_jsonb(target);
 end if;
 if action='score' then
   if e.phase<>'open' then raise exception 'Scoring is not open'; end if;
   select * into strict p from hf_private.player where id=(payload->>'player')::uuid;
   if not is_admin and p.owner_hash<>owner_key then raise exception 'This card belongs to another device'; end if;
   if p.handicap is null then raise exception 'Waiting for playing handicap'; end if;
   h:=(payload->>'hole')::integer; g:=(payload->>'strokes')::integer;
   insert into hf_private.score values(p.id,h,g) on conflict(player,hole) do update set strokes=excluded.strokes;
   return 'true';
 end if;
 if not is_admin then raise exception 'Organiser access required'; end if;
 if action='configure' then
   if exists(select 1 from hf_private.score) then raise exception 'Course is locked after the first score'; end if;
   select array_agg(value::integer order by n) into new_pars from jsonb_array_elements_text(payload->'pars') with ordinality a(value,n);
   select array_agg(value::integer order by n) into idx from jsonb_array_elements_text(payload->'indexes') with ordinality a(value,n);
   if coalesce(cardinality(new_pars),0)<>18 or exists(select 1 from unnest(new_pars) v where v is null or v not between 3 and 6)
     or coalesce(cardinality(idx),0)<>18 or (select count(distinct v) from unnest(idx) v where v between 1 and 18)<>18
     or coalesce(length(trim(payload->>'course')),0) not between 1 and 100 or coalesce(length(trim(payload->>'tees')),0) not between 1 and 50
     then raise exception 'Check the course, tees, 18 pars and unique stroke indexes 1–18'; end if;
   update hf_private.event set course=trim(payload->>'course'),tees=trim(payload->>'tees'),pars=new_pars, indexes=idx, phase='open' where id=1;
 elsif action='handicap' then
   if e.phase='closed' then raise exception 'Reopen scoring first'; end if;
   update hf_private.player set handicap=(payload->>'handicap')::integer where id=(payload->>'player')::uuid;
 elsif action='recover' then
   if length(payload->>'newKey')<32 or payload->>'newKey' is null then raise exception 'Invalid replacement key'; end if;
   update hf_private.player set owner_hash=encode(sha256(convert_to(payload->>'newKey','UTF8')),'hex') where id=(payload->>'player')::uuid;
 elsif action='phase' then
   if e.pars is null or payload->>'phase' not in ('open','closed') or payload->>'phase' is null then raise exception 'Set the course first'; end if;
   update hf_private.event set phase=payload->>'phase' where id=1;
 elsif action<>'verify' then raise exception 'Unknown action';
 end if;
 return 'true';
exception when unique_violation then raise exception 'That name is already registered. Use a distinct name or ask the organiser to restore your card.';
end $$;
revoke all on function public.event_board(),public.event_action(text,text,jsonb) from public;
grant execute on function public.event_board(),public.event_action(text,text,jsonb) to anon,authenticated;
commit;

