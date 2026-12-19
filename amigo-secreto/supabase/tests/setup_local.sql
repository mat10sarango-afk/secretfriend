-- Simula los roles de Supabase. Los privilegios por defecto reproducen lo que Supabase concede a anon,
-- para comprobar que la migración los revoca de verdad.
create role anon nologin; create role authenticated nologin;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
