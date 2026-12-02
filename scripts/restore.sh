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
STRAPI_CONTAINER="${STRAPI_CONTAINER:-araratchessnews-strapi}"
DB_NAME="${DB_NAME:-strapi}"
UPLOADS_DIR="${UPLOADS_DIR:-strapi-uploads}"
RCLONE_REMOTE="${RCLONE_REMOTE:-gdrive:ararat-backups}"
PREFIX="${PREFIX:-ararat-backup}"

TARGET=""
ASSUME_YES=false

for arg in "$@"; do
  case "$arg" in
    --yes) ASSUME_YES=true ;;
    *) TARGET="$arg" ;;
  esac
done

log() {
  echo "[$(date '+%F %T')] $*"
}

list_backups() {
  rclone lsf "$RCLONE_REMOTE" --files-only \
    | grep -E "^$PREFIX-(monthly|manual)-.*\.tar\.gz$" \
    | sed -E 's/^(.*-([0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4})\.tar\.gz)$/\2 \1/' \
    | sort \
    | cut -d' ' -f2
}

db() {
  docker exec -i "$DB_CONTAINER" sh -c 'exec mariadb -uroot -p"$MYSQL_ROOT_PASSWORD" "$@"' sh "$@"
}

container_exists() {
  docker container inspect "$1" >/dev/null 2>&1
}

if [[ -z "$TARGET" ]]; then
  echo "Backups in $RCLONE_REMOTE:"
  list_backups
  echo
  echo "Restore one with: $0 <name>   (or: $0 latest)"
  exit 0
fi

WORK_DIR="$(mktemp -d)"
STRAPI_STOPPED=false
STAMP="$(date +%Y-%m-%d_%H%M)"
SAFETY_DUMP="$WEBSITE_DIR/before-restore-$STAMP.sql.gz"
SAFETY_UPLOADS="$WEBSITE_DIR/$UPLOADS_DIR.before-restore-$STAMP"

on_error() {
  log "Restore FAILED at line $1"
  if [[ -f "$SAFETY_DUMP" ]]; then
    log "Your data before the restore is kept in:"
    log "  database: $SAFETY_DUMP"
    [[ -d "$SAFETY_UPLOADS" ]] && log "  uploads:  $SAFETY_UPLOADS"
  fi
  if $STRAPI_STOPPED; then
    log "Strapi is stopped. Start it with: docker start $STRAPI_CONTAINER"
  fi
}

trap 'on_error $LINENO' ERR
trap 'rm -rf "$WORK_DIR"' EXIT

if [[ -f "$TARGET" ]]; then
  ARCHIVE="$TARGET"
else
  if [[ "$TARGET" == "latest" ]]; then
    TARGET="$(list_backups | tail -n 1)"
    [[ -n "$TARGET" ]] || { log "No backups found in $RCLONE_REMOTE"; exit 1; }
  fi
  if ! list_backups | grep -qxF "$TARGET"; then
    log "Backup $TARGET not found in $RCLONE_REMOTE. Run $0 to list backups."
    exit 1
  fi
  log "Downloading $TARGET"
  rclone copy "$RCLONE_REMOTE/$TARGET" "$WORK_DIR"
  ARCHIVE="$WORK_DIR/$TARGET"
fi

log "Unpacking $(basename "$ARCHIVE")"
mkdir -p "$WORK_DIR/unpacked"
tar -xzf "$ARCHIVE" -C "$WORK_DIR/unpacked"

[[ -f "$WORK_DIR/unpacked/database.sql.gz" ]] || { log "database.sql.gz is missing in the backup"; exit 1; }
[[ -d "$WORK_DIR/unpacked/$UPLOADS_DIR" ]] || { log "$UPLOADS_DIR is missing in the backup"; exit 1; }
gzip -dc "$WORK_DIR/unpacked/database.sql.gz" | tail -n 1 | grep -q "Dump completed" \
  || { log "The database dump in the backup is incomplete"; exit 1; }

if ! $ASSUME_YES; then
  echo
  echo "This REPLACES the current database '$DB_NAME' and '$WEBSITE_DIR/$UPLOADS_DIR'"
  echo "with the backup $(basename "$ARCHIVE")."
  echo "A copy of the current data is saved first."
  read -r -p "Type 'yes' to continue: " answer
  [[ "$answer" == "yes" ]] || { log "Cancelled"; exit 0; }
fi

log "Saving current database to $SAFETY_DUMP"
docker exec "$DB_CONTAINER" sh -c \
  "exec mariadb-dump -uroot -p\"\$MYSQL_ROOT_PASSWORD\" --single-transaction --quick --routines --triggers --databases $DB_NAME" \
  | gzip > "$SAFETY_DUMP"

if container_exists "$STRAPI_CONTAINER"; then
  log "Stopping $STRAPI_CONTAINER"
  docker stop "$STRAPI_CONTAINER" >/dev/null
  STRAPI_STOPPED=true
else
  log "Container $STRAPI_CONTAINER not found, skipping stop/start"
fi

log "Restoring database '$DB_NAME'"
db -e "DROP DATABASE IF EXISTS \`$DB_NAME\`"
gzip -dc "$WORK_DIR/unpacked/database.sql.gz" | db

log "Restoring $UPLOADS_DIR (current one moved to $SAFETY_UPLOADS)"
if [[ -d "$WEBSITE_DIR/$UPLOADS_DIR" ]]; then
  mv "$WEBSITE_DIR/$UPLOADS_DIR" "$SAFETY_UPLOADS"
fi
mv "$WORK_DIR/unpacked/$UPLOADS_DIR" "$WEBSITE_DIR/$UPLOADS_DIR"

if $STRAPI_STOPPED; then
  log "Starting $STRAPI_CONTAINER"
  docker start "$STRAPI_CONTAINER" >/dev/null
  STRAPI_STOPPED=false
fi

log "Restore completed from $(basename "$ARCHIVE")"
log "When everything works, remove: $SAFETY_DUMP and $SAFETY_UPLOADS"
