#!/usr/bin/env bash
# See BACKUP.md for setup and usage.

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ -f "$SCRIPT_DIR/backup.env" ]]; then
  # shellcheck disable=SC1091
  source "$SCRIPT_DIR/backup.env"
fi

WEBSITE_DIR="${WEBSITE_DIR:-$(dirname "$SCRIPT_DIR")}"
DB_CONTAINER="${DB_CONTAINER:-araratchessnews-mariadb}"
DB_NAME="${DB_NAME:-strapi}"
UPLOADS_DIR="${UPLOADS_DIR:-strapi-uploads}"
RCLONE_REMOTE="${RCLONE_REMOTE:-gdrive:ararat-backups}"
KEEP="${KEEP:-6}"
KEEP_MANUAL="${KEEP_MANUAL:-3}"
PREFIX="${PREFIX:-ararat-backup}"
TELEGRAM_BOT_TOKEN="${TELEGRAM_BOT_TOKEN:-}"
TELEGRAM_CHAT_ID="${TELEGRAM_CHAT_ID:-}"

TYPE="manual"
LIMIT="$KEEP_MANUAL"

for arg in "$@"; do
  case "$arg" in
    --monthly) TYPE="monthly"; LIMIT="$KEEP" ;;
    *) echo "Unknown option: $arg (use --monthly or nothing)"; exit 1 ;;
  esac
done

NAME="$PREFIX-$TYPE-$(date +%Y-%m-%d_%H%M).tar.gz"
WORK_DIR="$(mktemp -d)"

log() {
  echo "[$(date '+%F %T')] $*"
}

notify() {
  if [[ -n "$TELEGRAM_BOT_TOKEN" && -n "$TELEGRAM_CHAT_ID" ]]; then
    curl -fsS -o /dev/null -X POST "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/sendMessage" \
      --data-urlencode "chat_id=$TELEGRAM_CHAT_ID" \
      --data-urlencode "text=$1" || log "Telegram notification failed"
  fi
}

on_error() {
  local line="$1"
  log "Backup FAILED at line $line"
  notify "❌ Ararat $TYPE backup failed (line $line). Check the backup log on the server."
}

cleanup() {
  rm -rf "$WORK_DIR"
}

trap 'on_error $LINENO' ERR
trap cleanup EXIT

if command -v flock >/dev/null; then
  exec 9>"/tmp/$PREFIX.lock"
  flock -n 9 || { log "Another backup is running, exiting"; exit 0; }
fi

log "Dumping database '$DB_NAME' from container '$DB_CONTAINER'"
docker exec "$DB_CONTAINER" sh -c \
  "exec mariadb-dump -uroot -p\"\$MYSQL_ROOT_PASSWORD\" --single-transaction --quick --routines --triggers --databases $DB_NAME" \
  | gzip > "$WORK_DIR/database.sql.gz"

if ! gzip -dc "$WORK_DIR/database.sql.gz" | tail -n 1 | grep -q "Dump completed"; then
  log "Database dump is incomplete"
  false
fi

log "Archiving dump and '$UPLOADS_DIR'"
tar -czf "$WORK_DIR/$NAME" -C "$WORK_DIR" database.sql.gz -C "$WEBSITE_DIR" "$UPLOADS_DIR"
SIZE="$(du -h "$WORK_DIR/$NAME" | cut -f1)"

log "Uploading $NAME ($SIZE) to $RCLONE_REMOTE"
rclone copy "$WORK_DIR/$NAME" "$RCLONE_REMOTE"

log "Keeping the last $LIMIT $TYPE backups"
rclone lsf "$RCLONE_REMOTE" --files-only \
  | grep -E "^$PREFIX-$TYPE-.*\.tar\.gz$" \
  | sort \
  | head -n "-$LIMIT" \
  | while read -r old; do
      log "Deleting old backup $old"
      rclone deletefile "$RCLONE_REMOTE/$old"
    done

log "Backup completed: $NAME ($SIZE)"
notify "✅ Ararat $TYPE backup completed: $NAME ($SIZE)"
