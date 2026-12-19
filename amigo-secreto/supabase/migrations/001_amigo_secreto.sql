-- =====================================================================
-- AMIGO SECRETO · esquema, seguridad y lógica del servidor
-- Modelo de seguridad:
--   * Las 4 tablas tienen RLS activado SIN políticas y sin permisos para anon/authenticated:
--     el navegador no puede leer ni escribir ninguna tabla directamente.
--   * Todo el acceso pasa por funciones SECURITY DEFINER que validan un token secreto.
--   * Ninguna función devuelve las asignaciones a quien organiza; cada participante
--     solo puede pedir la suya, con su propio token.
-- =====================================================================
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  name text not null check (char_length(name) between 1 and 80),
  organizer_name text not null check (char_length(organizer_name) between 1 and 40),
  budget text check (char_length(budget) <= 40),
  exchange_date date,
  message text check (char_length(message) <= 600),
  status text not null default 'open' check (status in ('open','drawn','closed')),
  admin_token_hash text not null,
  drawn_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 24),
  name_key text not null,
  token_hash text,
  pin_hash text,
  claimed_at timestamptz,
  revealed_at timestamptz,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  unique (room_id, name_key),
  unique (room_id, id)
);

create table public.restrictions (
  room_id uuid not null,
  a uuid not null,
  b uuid not null,
  primary key (room_id, a, b),
  check (a < b),
  foreign key (room_id, a) references public.participants(room_id, id) on delete cascade,
  foreign key (room_id, b) references public.participants(room_id, id) on delete cascade
);

-- Defensa en profundidad: la propia tabla impide autoasignaciones y destinatarios repetidos.
create table public.assignments (
  room_id uuid not null,
  giver_id uuid not null,
  receiver_id uuid not null,
  primary key (room_id, giver_id),
  unique (room_id, receiver_id),
  check (giver_id <> receiver_id),
  foreign key (room_id, giver_id) references public.participants(room_id, id) on delete cascade,
  foreign key (room_id, receiver_id) references public.participants(room_id, id) on delete cascade
);

alter table public.rooms enable row level security;
alter table public.participants enable row level security;
alter table public.restrictions enable row level security;
alter table public.assignments enable row level security;
revoke all on public.rooms, public.participants, public.restrictions, public.assignments from public, anon, authenticated;

-- ---------------------------------------------------------------- utilidades internas
create function public._norm(t text) returns text language sql immutable as
$$ select btrim(regexp_replace(coalesce(t,''), '\s+', ' ', 'g')) $$;

create function public._hash(t text) returns text language sql immutable set search_path = public, extensions as
$$ select encode(extensions.digest(coalesce(t,''), 'sha256'), 'hex') $$;

create function public._token() returns text language sql volatile set search_path = public, extensions as
$$ select encode(extensions.gen_random_bytes(24), 'hex') $$;

-- Entero uniforme en [0,n) con aleatoriedad criptográfica y sin sesgo de módulo.
create function public._rand_int(n int) returns int language plpgsql volatile set search_path = public, extensions as $$
declare lim bigint; x bigint;
begin
  if n < 1 then raise exception 'n inválido'; end if;
  lim := (4294967296::bigint / n) * n;
  loop
    x := ('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint;
    exit when x < lim;
  end loop;
  return (x % n)::int;
end $$;

-- ¿perm (posición i -> destinatario perm[i]) es una permutación sin puntos fijos?
create function public._es_valida(perm int[], n int) returns boolean language plpgsql immutable as $$
declare i int; vistos boolean[];
begin
  if perm is null or coalesce(array_length(perm,1),0) <> n then return false; end if;
  vistos := array_fill(false, array[n]);
  for i in 1..n loop
    if perm[i] is null or perm[i] < 1 or perm[i] > n then return false; end if;  -- destinatario existente
    if perm[i] = i then return false; end if;                                    -- nadie se regala a sí mismo
    if vistos[perm[i]] then return false; end if;                                -- nadie recibe dos regalos
    vistos[perm[i]] := true;
  end loop;
  return true;                                                                   -- n recibos distintos = todos reciben
end $$;

-- Barajado Fisher-Yates + validación. prohibidos = [a1,b1,a2,b2,...] (índices 1..n, en ambos sentidos).
create function public._permutacion(n int, prohibidos int[]) returns int[] language plpgsql volatile set search_path = public, extensions as $$
declare perm int[]; forb boolean[]; i int; j int; t int; k int; ok boolean;
begin
  forb := array_fill(false, array[n, n]);
  for i in 1..coalesce(array_length(prohibidos,1),0) by 2 loop
    forb[prohibidos[i]][prohibidos[i+1]] := true;
    forb[prohibidos[i+1]][prohibidos[i]] := true;
  end loop;
  for k in 1..4000 loop
    perm := array(select generate_series(1, n));
    for i in reverse n..2 loop
      j := 1 + public._rand_int(i);
      t := perm[i]; perm[i] := perm[j]; perm[j] := t;
    end loop;
    ok := public._es_valida(perm, n);
    if ok then
      for i in 1..n loop
        if forb[i][perm[i]] then ok := false; exit; end if;
      end loop;
    end if;
    if ok then return perm; end if;
  end loop;
  return null;
end $$;

create function public._sala_admin(p_code text, p_token text, p_lock boolean default false)
returns public.rooms language plpgsql security definer set search_path = public, extensions as $$
declare r public.rooms;
begin
  if p_lock then select * into r from public.rooms where code = upper(coalesce(p_code,'')) for update;
  else select * into r from public.rooms where code = upper(coalesce(p_code,''));
  end if;
  if not found or length(coalesce(p_token,'')) < 20 or r.admin_token_hash <> public._hash(p_token) then
    raise exception 'No tienes permiso para administrar esta sala.' using hint = 'acceso_denegado';
  end if;
  return r;
end $$;

create function public._sala_abierta(r public.rooms) returns void language plpgsql as $$
begin
  if r.status <> 'open' then
    raise exception 'La sala ya no se puede modificar. Reinicia el sorteo para hacer cambios.' using hint = 'no_editable';
  end if;
end $$;

-- ---------------------------------------------------------------- creación
create function public.crear_sala(p_name text, p_organizer text, p_budget text, p_date date, p_message text,
                                  p_participants text[], p_restrictions jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  alfabeto constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text; v_tok text := public._token(); v_id uuid; n text; keys text[] := '{}'; k text; pr jsonb;
  ia uuid; ib uuid; t int;
begin
  if char_length(public._norm(p_name)) not between 1 and 80 then raise exception 'Escribe el nombre del evento (máx. 80 caracteres).'; end if;
  if char_length(public._norm(p_organizer)) not between 1 and 40 then raise exception 'Escribe tu nombre como organizador (máx. 40 caracteres).'; end if;
  if coalesce(array_length(p_participants,1),0) < 2 then raise exception 'Se necesitan al menos 2 participantes.'; end if;
  if array_length(p_participants,1) > 100 then raise exception 'El máximo es de 100 participantes.'; end if;
  foreach n in array p_participants loop
    n := public._norm(n);
    if n = '' or char_length(n) > 24 then raise exception 'Cada nombre debe tener entre 1 y 24 caracteres.'; end if;
    k := lower(n);
    if k = any(keys) then raise exception 'El nombre “%” está repetido.', n; end if;
    keys := keys || k;
  end loop;

  for t in 1..20 loop
    v_code := (select string_agg(substr(alfabeto, 1 + public._rand_int(32), 1), '') from generate_series(1,6));
    exit when not exists (select 1 from public.rooms where code = v_code);
    v_code := null;
  end loop;
  if v_code is null then raise exception 'No se pudo generar un código de sala. Inténtalo de nuevo.'; end if;

  insert into public.rooms(code, name, organizer_name, budget, exchange_date, message, admin_token_hash)
  values (v_code, public._norm(p_name), public._norm(p_organizer), nullif(public._norm(p_budget),''), p_date,
          nullif(btrim(coalesce(p_message,'')),''), public._hash(v_tok))
  returning id into v_id;

  foreach n in array p_participants loop
    insert into public.participants(room_id, name, name_key) values (v_id, public._norm(n), lower(public._norm(n)));
  end loop;

  for pr in select * from jsonb_array_elements(coalesce(p_restrictions,'[]')) loop
    select id into ia from public.participants where room_id = v_id and name_key = lower(public._norm(pr->>0));
    select id into ib from public.participants where room_id = v_id and name_key = lower(public._norm(pr->>1));
    if ia is null or ib is null then raise exception 'Una restricción menciona a alguien que no está en la lista.'; end if;
    if ia = ib then raise exception 'Una restricción no puede unir a una persona consigo misma.'; end if;
    insert into public.restrictions(room_id, a, b) values (v_id, least(ia,ib), greatest(ia,ib)) on conflict do nothing;
  end loop;

  return jsonb_build_object('code', v_code, 'admin_token', v_tok);
end $$;

-- ---------------------------------------------------------------- lectura pública (invitación)
create function public.sala_publica(p_code text) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare r public.rooms;
begin
  select * into r from public.rooms where code = upper(coalesce(p_code,''));
  if not found then raise exception 'Esta sala no existe o el enlace no es válido.' using hint = 'not_found'; end if;
  return jsonb_build_object('code', r.code, 'name', r.name, 'organizer', r.organizer_name, 'budget', r.budget,
    'date', r.exchange_date, 'message', r.message, 'status', r.status,
    'participants', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'claimed', p.claimed_at is not null) order by p.name_key)
                              from public.participants p where p.room_id = r.id), '[]'));
end $$;

-- ---------------------------------------------------------------- panel del organizador
create function public.admin_estado(p_code text, p_token text) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare r public.rooms := public._sala_admin(p_code, p_token);
begin
  return jsonb_build_object('code', r.code, 'name', r.name, 'organizer', r.organizer_name, 'budget', r.budget,
    'date', r.exchange_date, 'message', r.message, 'status', r.status, 'drawn_at', r.drawn_at,
    'participants', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'claimed', p.claimed_at is not null,
                              'revealed', p.revealed_at is not null) order by p.name_key) from public.participants p where p.room_id = r.id), '[]'),
    'restrictions', coalesce((select jsonb_agg(jsonb_build_array(x.a, x.b)) from public.restrictions x where x.room_id = r.id), '[]'),
    'claimed', (select count(*) from public.participants where room_id = r.id and claimed_at is not null),
    'revealed', (select count(*) from public.participants where room_id = r.id and revealed_at is not null));
end $$;

create function public.admin_actualizar_sala(p_code text, p_token text, p_name text, p_organizer text, p_budget text, p_date date, p_message text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare r public.rooms := public._sala_admin(p_code, p_token, true);
begin
  perform public._sala_abierta(r);
  if char_length(public._norm(p_name)) not between 1 and 80 then raise exception 'Escribe el nombre del evento (máx. 80 caracteres).'; end if;
  if char_length(public._norm(p_organizer)) not between 1 and 40 then raise exception 'Escribe el nombre del organizador (máx. 40 caracteres).'; end if;
  update public.rooms set name = public._norm(p_name), organizer_name = public._norm(p_organizer),
    budget = nullif(public._norm(p_budget),''), exchange_date = p_date, message = nullif(btrim(coalesce(p_message,'')),'') where id = r.id;
end $$;

create function public.admin_agregar(p_code text, p_token text, p_name text) returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare r public.rooms := public._sala_admin(p_code, p_token, true); n text := public._norm(p_name); v_id uuid;
begin
  perform public._sala_abierta(r);
  if n = '' or char_length(n) > 24 then raise exception 'El nombre debe tener entre 1 y 24 caracteres.'; end if;
  if (select count(*) from public.participants where room_id = r.id) >= 100 then raise exception 'El máximo es de 100 participantes.'; end if;
  if exists (select 1 from public.participants where room_id = r.id and name_key = lower(n)) then raise exception 'El nombre “%” ya está en la lista.', n; end if;
  insert into public.participants(room_id, name, name_key) values (r.id, n, lower(n)) returning id into v_id;
  return v_id;
end $$;

create function public.admin_editar(p_code text, p_token text, p_id uuid, p_name text) returns void language plpgsql security definer set search_path = public, extensions as $$
declare r public.rooms := public._sala_admin(p_code, p_token, true); n text := public._norm(p_name);
begin
  perform public._sala_abierta(r);
  if n = '' or char_length(n) > 24 then raise exception 'El nombre debe tener entre 1 y 24 caracteres.'; end if;
  if exists (select 1 from public.participants where room_id = r.id and name_key = lower(n) and id <> p_id) then raise exception 'El nombre “%” ya está en la lista.', n; end if;
  update public.participants set name = n, name_key = lower(n) where id = p_id and room_id = r.id;
  if not found then raise exception 'Participante no encontrado.'; end if;
end $$;

create function public.admin_eliminar(p_code text, p_token text, p_id uuid) returns void language plpgsql security definer set search_path = public, extensions as $$
declare r public.rooms := public._sala_admin(p_code, p_token, true);
begin
  perform public._sala_abierta(r);
  delete from public.participants where id = p_id and room_id = r.id;
  if not found then raise exception 'Participante no encontrado.'; end if;
end $$;

create function public.admin_restricciones(p_code text, p_token text, p_pairs jsonb) returns void language plpgsql security definer set search_path = public, extensions as $$
declare r public.rooms := public._sala_admin(p_code, p_token, true); pr jsonb; ia uuid; ib uuid;
begin
  perform public._sala_abierta(r);
  delete from public.restrictions where room_id = r.id;
  for pr in select * from jsonb_array_elements(coalesce(p_pairs,'[]')) loop
    ia := (pr->>0)::uuid; ib := (pr->>1)::uuid;
    if ia = ib then raise exception 'Una restricción no puede unir a una persona consigo misma.'; end if;
    if (select count(*) from public.participants where room_id = r.id and id in (ia, ib)) <> 2 then raise exception 'Una restricción menciona a alguien que no está en la sala.'; end if;
    insert into public.restrictions(room_id, a, b) values (r.id, least(ia,ib), greatest(ia,ib)) on conflict do nothing;
  end loop;
end $$;

-- Libera un nombre reclamado (por ejemplo si alguien se hizo pasar por otra persona o perdió su PIN).
create function public.admin_liberar(p_code text, p_token text, p_id uuid) returns void language plpgsql security definer set search_path = public, extensions as $$
declare r public.rooms := public._sala_admin(p_code, p_token, true);
begin
  if r.status = 'closed' then raise exception 'La sala está cerrada.'; end if;
  update public.participants set token_hash = null, pin_hash = null, claimed_at = null, revealed_at = null, failed_attempts = 0, locked_until = null
   where id = p_id and room_id = r.id;
  if not found then raise exception 'Participante no encontrado.'; end if;
end $$;

-- SORTEO: una sola vez, bajo bloqueo de fila (dos inicios simultáneos no pueden coexistir).
create function public.admin_sortear(p_code text, p_token text) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare r public.rooms := public._sala_admin(p_code, p_token, true);
        ids uuid[]; n int; forb int[] := '{}'; perm int[]; rec record; c int;
begin
  if r.status = 'drawn' then raise exception 'El sorteo ya se realizó. Para repetirlo debes reiniciarlo.' using hint = 'ya_sorteada'; end if;
  if r.status = 'closed' then raise exception 'La sala está cerrada.' using hint = 'no_editable'; end if;
  select array_agg(id order by id) into ids from public.participants where room_id = r.id;
  n := coalesce(array_length(ids,1),0);
  if n < 2 then raise exception 'Se necesitan al menos 2 participantes para sortear.'; end if;
  for rec in select a, b from public.restrictions where room_id = r.id loop
    forb := forb || array[array_position(ids, rec.a), array_position(ids, rec.b)];
  end loop;
  perm := public._permutacion(n, forb);
  if perm is null then raise exception 'No se encontró un sorteo válido con esas restricciones. Quita alguna e inténtalo de nuevo.' using hint = 'sin_solucion'; end if;
  if not public._es_valida(perm, n) then raise exception 'Asignación inválida (no se guardó nada).'; end if;
  insert into public.assignments(room_id, giver_id, receiver_id)
    select r.id, ids[g], ids[perm[g]] from generate_series(1, n) g;
  select count(distinct receiver_id) into c from public.assignments where room_id = r.id;
  if c <> n or (select count(*) from public.assignments where room_id = r.id) <> n then raise exception 'Verificación final fallida (no se guardó nada).'; end if;
  update public.rooms set status = 'drawn', drawn_at = now() where id = r.id;
  update public.participants set revealed_at = null where room_id = r.id;
  return jsonb_build_object('ok', true, 'participants', n);
end $$;

create function public.admin_reiniciar(p_code text, p_token text) returns void language plpgsql security definer set search_path = public, extensions as $$
declare r public.rooms := public._sala_admin(p_code, p_token, true);
begin
  if r.status <> 'drawn' then raise exception 'Solo se puede reiniciar un sorteo ya realizado.'; end if;
  delete from public.assignments where room_id = r.id;
  update public.participants set revealed_at = null where room_id = r.id;
  update public.rooms set status = 'open', drawn_at = null where id = r.id;
end $$;

create function public.admin_cerrar(p_code text, p_token text) returns void language plpgsql security definer set search_path = public, extensions as $$
declare r public.rooms := public._sala_admin(p_code, p_token, true);
begin
  delete from public.assignments where room_id = r.id;   -- al cerrar, las asignaciones se destruyen
  update public.rooms set status = 'closed' where id = r.id;
end $$;

-- ---------------------------------------------------------------- participantes
create function public.reclamar(p_code text, p_participant uuid, p_pin text) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare r public.rooms; p public.participants; v_tok text := public._token();
begin
  if coalesce(p_pin,'') !~ '^[0-9]{4,6}$' then raise exception 'El PIN debe tener de 4 a 6 números.' using hint = 'pin_invalido'; end if;
  select * into r from public.rooms where code = upper(coalesce(p_code,''));
  if not found then raise exception 'Esta sala no existe o el enlace no es válido.' using hint = 'not_found'; end if;
  if r.status = 'closed' then raise exception 'La sala está cerrada.' using hint = 'no_editable'; end if;
  select * into p from public.participants where id = p_participant and room_id = r.id for update;
  if not found then raise exception 'Ese participante no existe.'; end if;
  if p.claimed_at is not null then
    raise exception 'Ese nombre ya fue elegido. Si eres tú, usa “Recuperar acceso” con tu PIN.' using hint = 'ya_reclamado';
  end if;
  update public.participants set token_hash = public._hash(v_tok), pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf')),
    claimed_at = now(), failed_attempts = 0, locked_until = null where id = p.id;
  return jsonb_build_object('token', v_tok);
end $$;

-- Devuelve ok=false (sin lanzar error, para que el contador de intentos persista).
create function public.recuperar(p_code text, p_participant uuid, p_pin text) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare r public.rooms; p public.participants; v_tok text := public._token();
begin
  select * into r from public.rooms where code = upper(coalesce(p_code,''));
  if not found then raise exception 'Esta sala no existe o el enlace no es válido.' using hint = 'not_found'; end if;
  select * into p from public.participants where id = p_participant and room_id = r.id for update;
  if not found or p.claimed_at is null then return jsonb_build_object('ok', false, 'reason', 'no_reclamado'); end if;
  if p.locked_until is not null and p.locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'bloqueado', 'retry_minutes', ceil(extract(epoch from p.locked_until - now()) / 60));
  end if;
  if extensions.crypt(coalesce(p_pin,''), p.pin_hash) = p.pin_hash then
    update public.participants set token_hash = public._hash(v_tok), failed_attempts = 0, locked_until = null where id = p.id;
    return jsonb_build_object('ok', true, 'token', v_tok);
  end if;
  if p.failed_attempts + 1 >= 5 then
    update public.participants set failed_attempts = 0, locked_until = now() + interval '15 minutes' where id = p.id;
    return jsonb_build_object('ok', false, 'reason', 'bloqueado', 'retry_minutes', 15);
  end if;
  update public.participants set failed_attempts = failed_attempts + 1 where id = p.id;
  return jsonb_build_object('ok', false, 'reason', 'pin_incorrecto', 'remaining', 5 - (p.failed_attempts + 1));
end $$;

create function public._participante(p_code text, p_token text) returns public.participants language plpgsql security definer set search_path = public, extensions as $$
declare p public.participants;
begin
  if length(coalesce(p_token,'')) < 20 then raise exception 'Tu sesión no es válida. Vuelve a elegir tu nombre.' using hint = 'sesion_invalida'; end if;
  select pa.* into p from public.participants pa join public.rooms r on r.id = pa.room_id
   where r.code = upper(coalesce(p_code,'')) and pa.token_hash = public._hash(p_token);
  if not found then raise exception 'Tu sesión no es válida. Vuelve a elegir tu nombre.' using hint = 'sesion_invalida'; end if;
  return p;
end $$;

create function public.mi_estado(p_code text, p_token text) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare p public.participants := public._participante(p_code, p_token); r public.rooms;
begin
  select * into r from public.rooms where id = p.room_id;
  return jsonb_build_object('id', p.id, 'name', p.name, 'status', r.status, 'revealed', p.revealed_at is not null);
end $$;

-- Devuelve únicamente el nombre del destinatario de QUIEN presenta el token.
create function public.descubrir(p_code text, p_token text) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare p public.participants := public._participante(p_code, p_token); r public.rooms; v_name text;
begin
  select * into r from public.rooms where id = p.room_id;
  if r.status <> 'drawn' then raise exception 'El sorteo todavía no se ha realizado.' using hint = 'not_drawn'; end if;
  select d.name into v_name from public.assignments a join public.participants d on d.id = a.receiver_id and d.room_id = a.room_id
   where a.room_id = p.room_id and a.giver_id = p.id;
  if v_name is null then raise exception 'No se encontró tu asignación.'; end if;
  update public.participants set revealed_at = coalesce(revealed_at, now()) where id = p.id;
  return jsonb_build_object('receiver', v_name);
end $$;

-- ---------------------------------------------------------------- permisos de ejecución
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname !~ '^_' then execute format('grant execute on function %s to anon, authenticated', f.sig); end if;
  end loop;
end $$;
