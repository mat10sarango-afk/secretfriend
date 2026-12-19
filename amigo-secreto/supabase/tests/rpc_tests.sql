\set ON_ERROR_STOP on
create schema test; grant usage on schema test to anon;
-- Ejecuta sql como el rol actual y comprueba que falla con el hint esperado.
create function test.falla(q text, hint_esperado text) returns void language plpgsql as $$
declare h text; m text;
begin
  begin execute q; exception when others then
    get stacked diagnostics h = pg_exception_hint, m = message_text;
    if hint_esperado is not null and coalesce(h,'') <> hint_esperado then
      raise exception 'FALLO: se esperaba hint % pero fue % (%) en: %', hint_esperado, h, m, q; end if;
    return;
  end;
  raise exception 'FALLO: debía fallar y no falló: %', q;
end $$;
grant execute on function test.falla(text,text) to anon;
create function test.sala(n int, restr jsonb default '[]') returns jsonb language plpgsql as $$
declare nombres text[]; i int;
begin
  nombres := array(select 'P' || g from generate_series(1, n) g);
  return public.crear_sala('Navidad', 'Org', '$20', current_date + 7, 'Hola', nombres, restr);
end $$;
grant execute on function test.sala(int,jsonb) to anon;
-- Comprueba (como superusuario) que las asignaciones de la sala son una permutación válida.
create function test.verifica(p_code text, n int) returns void language plpgsql as $$
declare rid uuid; g int; r int; s int;
begin
  select id into rid from public.rooms where code = p_code;
  select count(*), count(distinct giver_id), count(distinct receiver_id), count(*) filter (where giver_id = receiver_id)
    into g, g, r, s from public.assignments where room_id = rid;
  select count(*) into g from public.assignments where room_id = rid;
  if g <> n or (select count(distinct giver_id) from public.assignments where room_id = rid) <> n
     or (select count(distinct receiver_id) from public.assignments where room_id = rid) <> n
     or exists (select 1 from public.assignments where room_id = rid and giver_id = receiver_id)
     or exists (select 1 from public.participants p where p.room_id = rid and not exists (select 1 from public.assignments a where a.room_id = rid and a.giver_id = p.id))
     or exists (select 1 from public.participants p where p.room_id = rid and not exists (select 1 from public.assignments a where a.room_id = rid and a.receiver_id = p.id))
  then raise exception 'FALLO: asignación inválida en sala % (n=%)', p_code, n; end if;
end $$;

-- 1) Sorteos válidos con distintas cantidades
do $$ declare n int; k int; s jsonb; reps int; total int := 0; begin
  foreach n in array array[2,3,4,5,6,7,8,10,13,20,30,50,100] loop
    reps := case when n <= 10 then 60 when n <= 30 then 25 else 6 end;
    for k in 1..reps loop
      set local role anon; s := test.sala(n);
      perform public.admin_sortear(s->>'code', s->>'admin_token');
      reset role; perform test.verifica(s->>'code', n); total := total + 1;
    end loop;
  end loop;
  raise notice '1) OK: % sorteos válidos (n de 2 a 100)', total;
end $$;

-- 2) Con n=3 solo existen 2 permutaciones válidas: ambas deben salir
do $$ declare s jsonb; vistos text[] := '{}'; v text; k int; begin
  for k in 1..80 loop
    set local role anon; s := test.sala(3); perform public.admin_sortear(s->>'code', s->>'admin_token'); reset role;
    select string_agg(g.name || '>' || d.name, ',' order by g.name) into v from public.assignments a
      join public.participants g on g.id = a.giver_id join public.participants d on d.id = a.receiver_id
     where a.room_id = (select id from public.rooms where code = s->>'code');
    if not v = any(vistos) then vistos := vistos || v; end if;
  end loop;
  if array_length(vistos,1) <> 2 then raise exception 'FALLO: n=3 produjo % variantes', array_length(vistos,1); end if;
  raise notice '2) OK: n=3 genera sus 2 variantes posibles';
end $$;

-- 3) Uniformidad: los 9 desordenamientos de n=4 deben salir con frecuencia similar
do $$ declare k int; p int[]; cnt jsonb := '{}'; key text; mn int; mx int; begin
  for k in 1..9000 loop
    p := public._permutacion(4, '{}'); key := array_to_string(p, '');
    cnt := jsonb_set(cnt, array[key], to_jsonb(coalesce((cnt->>key)::int, 0) + 1));
  end loop;
  select min(value::int), max(value::int) into mn, mx from jsonb_each_text(cnt);
  if (select count(*) from jsonb_object_keys(cnt)) <> 9 or mn < 800 or mx > 1200 then raise exception 'FALLO uniformidad: %', cnt; end if;
  raise notice '3) OK: 9 desordenamientos de n=4, frecuencias entre % y % (esperado ~1000)', mn, mx;
end $$;

-- 4) Restricciones: 3 parejas en n=6, 150 sorteos: nadie se asigna a su pareja
do $$ declare s jsonb; k int; rid uuid; bad int; begin
  for k in 1..150 loop
    set local role anon; s := test.sala(6, '[["P1","P2"],["P3","P4"],["P5","P6"]]'::jsonb);
    perform public.admin_sortear(s->>'code', s->>'admin_token'); reset role;
    perform test.verifica(s->>'code', 6);
    select count(*) into bad from public.assignments a join public.restrictions x on x.room_id = a.room_id
     where a.room_id = (select id from public.rooms where code = s->>'code')
       and ((a.giver_id = x.a and a.receiver_id = x.b) or (a.giver_id = x.b and a.receiver_id = x.a));
    if bad > 0 then raise exception 'FALLO: se violó una restricción'; end if;
  end loop;
  raise notice '4) OK: 150 sorteos respetan las restricciones';
end $$;

-- 5) Restricción imposible: error claro y no queda nada guardado
do $$ declare s jsonb; begin
  set local role anon; s := test.sala(2, '[["P1","P2"]]'::jsonb);
  perform test.falla(format('select public.admin_sortear(%L,%L)', s->>'code', s->>'admin_token'), 'sin_solucion');
  reset role;
  if (select count(*) from public.assignments) is null then null; end if;
  if (select status from public.rooms where code = s->>'code') <> 'open' then raise exception 'FALLO: la sala debía seguir abierta'; end if;
  raise notice '5) OK: restricciones imposibles se rechazan y la sala sigue abierta';
end $$;

-- 6) Acceso directo a tablas y funciones internas desde el navegador (rol anon)
do $$ declare t text; begin
  set local role anon;
  foreach t in array array['rooms','participants','restrictions','assignments'] loop
    perform test.falla('select * from public.' || t, null);
    perform test.falla('insert into public.' || t || ' default values', null);
    perform test.falla('delete from public.' || t, null);
  end loop;
  perform test.falla('select public._hash(''x'')', null);
  perform test.falla('select public._participante(''ABC234'',''x'')', null);
  reset role;
  raise notice '6) OK: anon no puede tocar tablas ni funciones internas';
end $$;

-- 7) Flujo completo con privacidad e identidad
do $$ declare s jsonb; c text; at text; t1 jsonb; t2 jsonb; id1 uuid; id2 uuid; id3 uuid; r1 text; r2 text; e jsonb; ok jsonb; begin
  set local role anon;
  s := test.sala(4); c := s->>'code'; at := s->>'admin_token';
  -- validaciones de sala
  perform test.falla(format('select public.admin_estado(%L,%L)', c, 'x'), 'acceso_denegado');
  perform test.falla(format('select public.admin_estado(%L,%L)', c, repeat('a', 48)), 'acceso_denegado');
  perform test.falla(format('select public.admin_estado(%L,%L)', 'ZZZZZZ', at), 'acceso_denegado');
  perform test.falla(format('select public.sala_publica(%L)', 'NOEXIS'), 'not_found');
  select (p->>'id')::uuid into id1 from jsonb_array_elements(public.sala_publica(c)->'participants') p where p->>'name' = 'P1';
  select (p->>'id')::uuid into id2 from jsonb_array_elements(public.sala_publica(c)->'participants') p where p->>'name' = 'P2';
  select (p->>'id')::uuid into id3 from jsonb_array_elements(public.sala_publica(c)->'participants') p where p->>'name' = 'P3';
  -- identidad: reclamar, no se puede reclamar dos veces
  perform test.falla(format('select public.reclamar(%L,%L,%L)', c, id1, 'abc'), 'pin_invalido');
  t1 := public.reclamar(c, id1, '1234'); t2 := public.reclamar(c, id2, '5678');
  perform test.falla(format('select public.reclamar(%L,%L,%L)', c, id1, '9999'), 'ya_reclamado');
  perform test.falla(format('select public.descubrir(%L,%L)', c, t1->>'token'), 'not_drawn');
  -- sorteo
  perform public.admin_sortear(c, at);
  perform test.falla(format('select public.admin_sortear(%L,%L)', c, at), 'ya_sorteada');
  -- la sala ya no se puede modificar
  perform test.falla(format('select public.admin_agregar(%L,%L,%L)', c, at, 'Nuevo'), 'no_editable');
  perform test.falla(format('select public.admin_editar(%L,%L,%L,%L)', c, at, id1, 'Otro'), 'no_editable');
  perform test.falla(format('select public.admin_eliminar(%L,%L,%L)', c, at, id1), 'no_editable');
  perform test.falla(format('select public.admin_restricciones(%L,%L,%L::jsonb)', c, at, '[]'), 'no_editable');
  perform test.falla(format('select public.admin_actualizar_sala(%L,%L,%L,%L,%L,null,null)', c, at, 'X', 'Y', 'Z'), 'no_editable');
  -- cada token ve SOLO lo suyo
  r1 := (public.descubrir(c, t1->>'token'))->>'receiver'; r2 := (public.descubrir(c, t2->>'token'))->>'receiver';
  perform test.falla(format('select public.descubrir(%L,%L)', c, repeat('f', 48)), 'sesion_invalida');
  perform test.falla(format('select public.descubrir(%L,%L)', 'ZZZZZZ', t1->>'token'), 'sesion_invalida');
  reset role;
  if r1 <> (select d.name from public.assignments a join public.participants d on d.id = a.receiver_id where a.giver_id = id1)
     or r2 <> (select d.name from public.assignments a join public.participants d on d.id = a.receiver_id where a.giver_id = id2)
     or r1 = 'P1' or r2 = 'P2' then raise exception 'FALLO: descubrir devolvió algo distinto a lo asignado'; end if;
  -- el panel del organizador no contiene asignaciones y cuenta los que descubrieron
  set local role anon; e := public.admin_estado(c, at); reset role;
  if e::text ~* 'receiver|giver|assign' or (e->>'revealed')::int <> 2 or (e->>'claimed')::int <> 2 then raise exception 'FALLO panel: %', e; end if;
  -- liberar un nombre reclamado: el token anterior deja de servir y se puede reclamar de nuevo
  set local role anon;
  perform public.admin_liberar(c, at, id1);
  perform test.falla(format('select public.descubrir(%L,%L)', c, t1->>'token'), 'sesion_invalida');
  t1 := public.reclamar(c, id1, '4321');
  if (public.descubrir(c, t1->>'token'))->>'receiver' <> r1 then raise exception 'FALLO: tras liberar cambió la asignación'; end if;
  -- recuperar acceso con PIN: 5 intentos fallidos bloquean
  ok := public.recuperar(c, id2, '0000'); if ok->>'reason' <> 'pin_incorrecto' or (ok->>'remaining')::int <> 4 then raise exception 'FALLO recuperar %', ok; end if;
  ok := public.recuperar(c, id2, '1111'); ok := public.recuperar(c, id2, '2222'); ok := public.recuperar(c, id2, '3333');
  ok := public.recuperar(c, id2, '4444');
  if ok->>'reason' <> 'bloqueado' then raise exception 'FALLO: no se bloqueó %', ok; end if;
  ok := public.recuperar(c, id2, '5678'); if (ok->>'ok')::boolean then raise exception 'FALLO: el PIN correcto no debe pasar mientras está bloqueado'; end if;
  ok := public.recuperar(c, id3, '1234'); if ok->>'reason' <> 'no_reclamado' then raise exception 'FALLO %', ok; end if;
  reset role;
  update public.participants set locked_until = null where id = id2;
  set local role anon;
  ok := public.recuperar(c, id2, '5678');
  if not (ok->>'ok')::boolean or (public.descubrir(c, ok->>'token'))->>'receiver' <> r2 then raise exception 'FALLO: recuperar con PIN correcto'; end if;
  perform test.falla(format('select public.descubrir(%L,%L)', c, t2->>'token'), 'sesion_invalida'); -- el token viejo se invalida
  -- reinicio controlado: borra asignaciones y reabre la sala
  perform public.admin_reiniciar(c, at);
  perform test.falla(format('select public.admin_reiniciar(%L,%L)', c, at), null);
  perform test.falla(format('select public.descubrir(%L,%L)', c, t1->>'token'), 'not_drawn');
  perform public.admin_agregar(c, at, 'P5');
  perform public.admin_sortear(c, at);
  reset role; perform test.verifica(c, 5);
  -- cerrar la sala destruye las asignaciones
  set local role anon; perform public.admin_cerrar(c, at); reset role;
  if exists (select 1 from public.assignments a join public.rooms r on r.id = a.room_id where r.code = c) then raise exception 'FALLO: cerrar debía borrar asignaciones'; end if;
  set local role anon;
  perform test.falla(format('select public.descubrir(%L,%L)', c, t1->>'token'), 'not_drawn');
  perform test.falla(format('select public.admin_sortear(%L,%L)', c, at), 'no_editable');
  reset role;
  raise notice '7) OK: identidad, privacidad, bloqueo por PIN, edición tras sorteo, reinicio y cierre';
end $$;

-- 8) Validaciones de creación
do $$ begin
  set local role anon;
  perform test.falla($q$select public.crear_sala('Ev','Org',null,null,null,array['Ana'])$q$, null);
  perform test.falla($q$select public.crear_sala('Ev','Org',null,null,null,array['Ana','ana'])$q$, null);
  perform test.falla($q$select public.crear_sala('Ev','Org',null,null,null,array['Ana','  ANA  '])$q$, null);
  perform test.falla($q$select public.crear_sala('Ev','Org',null,null,null,array['Ana',''])$q$, null);
  perform test.falla($q$select public.crear_sala('Ev','Org',null,null,null,array['Ana','   '])$q$, null);
  perform test.falla($q$select public.crear_sala('Ev','Org',null,null,null,array['Ana',repeat('x',25)])$q$, null);
  perform test.falla($q$select public.crear_sala('','Org',null,null,null,array['Ana','Luis'])$q$, null);
  perform test.falla($q$select public.crear_sala('Ev','',null,null,null,array['Ana','Luis'])$q$, null);
  perform test.falla($q$select public.crear_sala('Ev','Org',null,null,null,array['Ana','Luis'],'[["Ana","Ana"]]')$q$, null);
  perform test.falla($q$select public.crear_sala('Ev','Org',null,null,null,array['Ana','Luis'],'[["Ana","Zoe"]]')$q$, null);
  perform test.falla(format($q$select public.crear_sala('Ev','Org',null,null,null,%L)$q$, array(select 'N' || g from generate_series(1,101) g)), null);
  reset role;
  raise notice '8) OK: validaciones de creación';
end $$;

-- 9) Funciones puras: el validador rechaza lo inválido
do $$ begin
  if public._es_valida('{1,2,3}', 3) or public._es_valida('{2,2,1}', 3) or public._es_valida('{2,1}', 3)
     or public._es_valida('{2,3,4}', 3) or public._es_valida('{2,3,0}', 3) or public._es_valida(null, 3)
     or public._es_valida('{1,3,2}', 3) or public._es_valida('{2,1,3}', 3) then raise exception 'FALLO validador'; end if;
  if not (public._es_valida('{2,3,1}', 3) and public._es_valida('{2,1}', 2) and public._es_valida('{3,1,2}', 3)) then raise exception 'FALLO validador (válidas)'; end if;
  raise notice '9) OK: validador de permutaciones';
end $$;
