-- Capture before and after each stage and compare deltas without resetting stats.
select now() at time zone 'UTC' as captured_utc,
  numbackends, xact_commit, xact_rollback, blks_read, blks_hit,
  tup_inserted, tup_updated, tup_deleted, deadlocks, temp_bytes,
  pg_database_size(datname) as database_bytes, stats_reset
from pg_stat_database where datname=current_database();

select relname, seq_scan, idx_scan, n_tup_ins, n_tup_upd, n_tup_del,
  n_live_tup, n_dead_tup, pg_total_relation_size(relid) as bytes
from pg_stat_user_tables where schemaname='public' and relname like 'score_room%'
order by relname;

select relname, indexrelname, idx_scan, pg_get_indexdef(indexrelid) as definition
from pg_stat_user_indexes where schemaname='public' and relname like 'score_room%'
order by relname, indexrelname;

select schemaname, tablename, policyname, permissive, roles, cmd
from pg_policies where tablename like 'score_room%' or (schemaname='realtime' and tablename='messages')
order by schemaname, tablename, policyname;

select p.oid::regprocedure as rpc, p.prosecdef as security_definer, p.proconfig,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname like 'score_room_%'
order by p.oid::regprocedure::text;
