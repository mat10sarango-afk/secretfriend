#!/usr/bin/env bash
# Pruebas de la base de datos contra un Postgres local (requiere postgresql instalado).
set -e
cd "$(dirname "$0")"; MIG=../migrations/001_amigo_secreto.sql
PGBIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
D=/tmp/pgtest; rm -rf $D; mkdir -p $D; chown postgres $D 2>/dev/null || true
su postgres -c "$PGBIN/initdb -D $D -A trust >/dev/null && $PGBIN/pg_ctl -D $D -o '-p 5499 -k /tmp' -l $D/log -w start >/dev/null"
trap "su postgres -c '$PGBIN/pg_ctl -D $D -m immediate stop' >/dev/null" EXIT
P="psql -X -q -h /tmp -p 5499 -U postgres"
su postgres -c "$P -c 'create database t'"
P="$P -d t"
su postgres -c "$P -f $PWD/setup_local.sql"; su postgres -c "$P -f $PWD/$MIG"
su postgres -c "$P -f $PWD/rpc_tests.sql" 2>&1 | grep -E "NOTICE|ERROR|FALLO" | sed 's/^psql:[^ ]* //'
# 10) Concurrencia: dos sorteos y dos reclamos simultáneos sobre lo mismo
su postgres -c "$P -At -c \"select public.crear_sala('C','O',null,null,null,array['A','B','C','D'])\"" > /tmp/room.json
CODE=$(python3 -c "import json;print(json.load(open('/tmp/room.json'))['code'])"); TOK=$(python3 -c "import json;print(json.load(open('/tmp/room.json'))['admin_token'])")
for i in 1 2 3 4 5 6; do su postgres -c "$P -At -c \"set role anon; select public.admin_sortear('$CODE','$TOK')\" >/tmp/c$i.out 2>&1" & done; wait
OK=$(grep -l '"ok"' /tmp/c?.out | wc -l); NO=$(grep -l 'ya se realiz' /tmp/c?.out | wc -l)
[ "$OK" = 1 ] && [ "$NO" = 5 ] && echo "10) OK: 6 sorteos simultáneos -> 1 éxito, 5 rechazados" || { echo "FALLO concurrencia: ok=$OK rechazados=$NO"; exit 1; }
PID=$(su postgres -c "$P -At -c \"select p.id from participants p join rooms r on r.id=p.room_id where r.code='$CODE' limit 1\"")
for i in 1 2 3 4 5 6; do su postgres -c "$P -At -c \"set role anon; select public.reclamar('$CODE','$PID','1234')\" >/tmp/r$i.out 2>&1" & done; wait
OK=$(grep -l '"token"' /tmp/r?.out | wc -l)
[ "$OK" = 1 ] && echo "11) OK: 6 reclamos simultáneos del mismo nombre -> solo 1 gana" || { echo "FALLO reclamos: $OK"; exit 1; }
