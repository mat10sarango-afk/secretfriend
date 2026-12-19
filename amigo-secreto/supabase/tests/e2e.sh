#!/usr/bin/env bash
# Prueba extremo a extremo: Postgres local + PostgREST (como en Supabase) + el módulo api.ts del front-end.
# Requiere: postgresql instalado y el binario ./postgrest (https://github.com/PostgREST/postgrest/releases) en $POSTGREST.
set -e
cd "$(dirname "$0")"; ROOT=$PWD/../..; POSTGREST=${POSTGREST:-/tmp/postgrest}
PGBIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1); D=/tmp/pge2e; rm -rf $D; mkdir -p $D; chown postgres $D
su postgres -c "$PGBIN/initdb -D $D -A trust >/dev/null && $PGBIN/pg_ctl -D $D -o '-p 5498 -k /tmp' -l $D/log -w start >/dev/null"
cleanup() { kill $PR $PX 2>/dev/null || true; su postgres -c "$PGBIN/pg_ctl -D $D -m immediate stop" >/dev/null; }
trap cleanup EXIT
P="psql -X -q -h /tmp -p 5498 -U postgres"
su postgres -c "$P -c 'create database t'"; P="$P -d t"
su postgres -c "$P -f $PWD/setup_local.sql"; su postgres -c "$P -f $PWD/../migrations/001_amigo_secreto.sql"
su postgres -c "$P -c \"create role authenticator noinherit login; grant anon, authenticated to authenticator;\""
SECRET=$(head -c 32 /dev/urandom | base64 | tr -d '=+/' | head -c 40)
KEY=$(node -e "const c=require('crypto'),b=o=>Buffer.from(JSON.stringify(o)).toString('base64url');const h=b({alg:'HS256',typ:'JWT'})+'.'+b({role:'anon',exp:4102444800});console.log(h+'.'+c.createHmac('sha256','$SECRET').update(h).digest('base64url'))")
cat > $D/pgrst.conf <<CONF
db-uri = "postgres://authenticator@localhost:5498/t?host=/tmp"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SECRET"
server-port = 3398
CONF
$POSTGREST $D/pgrst.conf >$D/pgrst.log 2>&1 & PR=$!
node $PWD/proxy.mjs & PX=$!
for i in $(seq 1 40); do curl -s localhost:3398 >/dev/null 2>&1 && break; sleep .25; done
cd $ROOT; VITE_SUPABASE_URL=http://127.0.0.1:3399 VITE_SUPABASE_ANON_KEY=$KEY npx --yes vite-node supabase/tests/${E2E:-e2e.ts}
