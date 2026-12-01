#!/usr/bin/env bash
# RestockWire daily log trim (restockwire-db-maintenance.timer, 10:00 UTC). Installed as
# /opt/restockwire/db-maintenance.sh on linode-1 and linode-4: only the host whose database is the primary does
# anything (a replica is read-only). Nothing a user made is touched. A failure mails the owner (maint.env).
#
#   poll_log     3 days   (the fast lanes' request log, about 1.25M rows a day)
#   sweeps       14 days
#   ops_log      debug ticks 3 days, the rest 60
#   rate_limits  a day past their reset
#
# poll_log kept 14 days until 2026-11-27. By then it was 3.5 GB of a 3.7 GB database, it rode along in each of
# the seven nightly dumps on linode-4 (restockwire-pgdump, now --exclude-table-data=poll_log) and that host's
# 25 GB disk stood at 89%. Nothing reads further back than an hour (the admin page, the ops review's six-hour
# window). It goes in batches of 50k rows with a pause, so the standby is fed a trickle of WAL and not one burst.
#
# The database has no copy outside these two hosts: the Neon copy of the rw-1 days was not carried over when
# the database moved here (2026-11-10).
set -uo pipefail
KEEP_DAYS=3
P=(sudo -u postgres psql -v ON_ERROR_STOP=1 -qX -d restockwire)
[ "$("${P[@]}" -tAc 'select pg_is_in_recovery()' 2>/dev/null)" = "f" ] || exit 0
log() { printf "insert into ops_log (source, level, message, data) values ('host', :'lvl', :'msg', :'data'::jsonb);\n" | "${P[@]}" -v lvl="$1" -v msg="$2" -v data="$3" >/dev/null 2>&1 || true; }
val() { sed -n "s/^$1=//p" /opt/restockwire/maint.env | head -1 | sed 's/^"\(.*\)"$/\1/'; }
notify() {
  local url token; url="$(val MAIL_WORKER_URL)"; token="$(val MAIL_WORKER_TOKEN)"
  [ -n "$url" ] && [ -n "$token" ] || return 0
  python3 -c 'import json,sys; print(json.dumps({"subject": sys.argv[1], "text": sys.argv[2]}))' "$1" "$2" |
    curl -fsS -m 40 -X POST "${url%/}/notify" -H "Authorization: Bearer ${token}" -H "content-type: application/json" --data-binary @- >/dev/null || true
}
fail() {
  log error "db maintenance: trim failed" "$(python3 -c 'import json,sys; print(json.dumps({"step": sys.argv[1]}))' "$1")"
  notify "[RestockWire] Daily database trim failed" "The 10:00 UTC log trim on $(hostname) failed at: $1. See journalctl -u restockwire-db-maintenance."
  echo "trim FAILED at $1"
  exit 1
}

# 1. poll_log, oldest first. 400 batches is 20M rows, more than the table ever held.
polled=0
for _ in $(seq 1 400); do
  n=$(nice -n 15 "${P[@]}" -tA 2>/dev/null <<SQL
set statement_timeout = '2min';
with d as (delete from poll_log where id in (select id from poll_log where at < now() - interval '$KEEP_DAYS days' order by at limit 50000) returning 1)
select count(*) from d;
SQL
  ) || fail "poll_log"
  case "$n" in '' | *[!0-9]*) fail "poll_log" ;; esac
  [ "$n" -gt 0 ] || break
  polled=$((polled + n))
  sleep 1
done

# 2. The small ones, and the line the ops review reads.
trimmed=$(nice -n 15 "${P[@]}" -v polled="$polled" -tA <<'SQL'
set statement_timeout = '10min';
with b as (delete from sweeps where started_at < now() - interval '14 days' returning 1),
     c as (delete from ops_log where (level = 'debug' and at < now() - interval '3 days') or at < now() - interval '60 days' returning 1),
     d as (delete from rate_limits where reset_at < now() - interval '1 day' returning 1)
select json_build_object('poll_log', :polled, 'sweeps', (select count(*) from b), 'ops_log', (select count(*) from c), 'rate_limits', (select count(*) from d),
                         'db_bytes', pg_database_size(current_database()), 'poll_log_bytes', pg_total_relation_size('poll_log'),
                         'host', current_setting('restockwire.host', true));
SQL
)
[ -n "$trimmed" ] || fail "sweeps, ops_log, rate_limits"
log info "db maintenance: old logs trimmed" "$trimmed"
echo "trimmed $trimmed"
