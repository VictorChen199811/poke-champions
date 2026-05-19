#!/usr/bin/env bash
# 從正式環境 Cloud SQL 同步 Limitless 賽事與 VGC 聚合資料到本機 PostgreSQL。
#
# 需求：
#   - gcloud 已登入（gcloud auth print-access-token 可用）
#   - cloud-sql-proxy（腳本會下載到 /tmp/cloud-sql-proxy）
#   - 本機 DB：poke-champions-db（預設 postgres / 見 application.properties）
#
# 用法：
#   export PROD_DB_PASSWORD='正式環境 postgres 密碼'
#   export LOCAL_DB_PASSWORD='本機 postgres 密碼'   # 可省略，預設 1qaz@WSX
#   ./scripts/sync-tournament-data-from-prod.sh

set -euo pipefail

INSTANCE="poke-champions:asia-east1:poke-champions-project"
PROXY_PORT="${PROXY_PORT:-5433}"
PROXY_BIN="${PROXY_BIN:-/tmp/cloud-sql-proxy}"
DUMP_FILE="${DUMP_FILE:-/tmp/poke-prod-tournament-data.sql}"

LOCAL_HOST="${LOCAL_HOST:-localhost}"
LOCAL_PORT="${LOCAL_PORT:-5432}"
LOCAL_DB="${LOCAL_DB:-poke-champions-db}"
LOCAL_USER="${LOCAL_USER:-postgres}"
LOCAL_PASSWORD="${LOCAL_DB_PASSWORD:-1qaz@WSX}"

PROD_DB="${PROD_DB:-postgres}"
PROD_USER="${PROD_USER:-postgres}"

if [[ -z "${PROD_DB_PASSWORD:-}" ]]; then
  echo "請設定 PROD_DB_PASSWORD（正式環境 Cloud SQL postgres 密碼）" >&2
  exit 1
fi

TABLES=(
  limitless_tournament
  limitless_standing
  vgc_meta_snapshot
  vgc_meta_global_item
  vgc_meta_species_bring
  vgc_meta_species_move
  vgc_meta_species_item
  vgc_meta_species_ability
  vgc_meta_species_teammate
  meta_trend_digest
)

cleanup() {
  if [[ -n "${PROXY_PID:-}" ]] && kill -0 "$PROXY_PID" 2>/dev/null; then
    kill "$PROXY_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

if [[ ! -x "$PROXY_BIN" ]]; then
  echo "下載 cloud-sql-proxy …"
  arch="$(uname -m)"
  case "$arch" in
    arm64|aarch64) proxy_arch="darwin.arm64" ;;
    x86_64) proxy_arch="darwin.amd64" ;;
    *) echo "不支援的架構: $arch" >&2; exit 1 ;;
  esac
  curl -fsSL -o "$PROXY_BIN" \
    "https://storage.googleapis.com/cloud-sql-connectors/cloud-sql-proxy/v2.14.3/cloud-sql-proxy.${proxy_arch}"
  chmod +x "$PROXY_BIN"
fi

echo "Starting Cloud SQL Proxy: ${INSTANCE}"
"$PROXY_BIN" "${INSTANCE}" --port "${PROXY_PORT}" --token "$(gcloud auth print-access-token)" >/tmp/cloud-sql-proxy-sync.log 2>&1 &
PROXY_PID=$!
sleep 3

TABLE_ARGS=()
for t in "${TABLES[@]}"; do
  TABLE_ARGS+=(-t "$t")
done

echo "從正式環境匯出資料 …"
PGPASSWORD="$PROD_DB_PASSWORD" pg_dump \
  -h 127.0.0.1 -p "$PROXY_PORT" -U "$PROD_USER" -d "$PROD_DB" \
  --data-only --disable-triggers \
  "${TABLE_ARGS[@]}" \
  -f "$DUMP_FILE"

echo "清空本機相關表 …"
TRUNCATE_SQL="TRUNCATE TABLE $(IFS=,; echo "${TABLES[*]}") RESTART IDENTITY CASCADE;"
PGPASSWORD="$LOCAL_PASSWORD" psql -h "$LOCAL_HOST" -p "$LOCAL_PORT" -U "$LOCAL_USER" -d "$LOCAL_DB" -v ON_ERROR_STOP=1 -c "$TRUNCATE_SQL"

echo "匯入本機 …"
PGPASSWORD="$LOCAL_PASSWORD" psql -h "$LOCAL_HOST" -p "$LOCAL_PORT" -U "$LOCAL_USER" -d "$LOCAL_DB" -v ON_ERROR_STOP=1 -f "$DUMP_FILE"

echo "完成。本機筆數："
for t in "${TABLES[@]}"; do
  cnt=$(PGPASSWORD="$LOCAL_PASSWORD" psql -h "$LOCAL_HOST" -p "$LOCAL_PORT" -U "$LOCAL_USER" -d "$LOCAL_DB" -tAc "SELECT COUNT(*) FROM $t")
  echo "  $t: $cnt"
done
