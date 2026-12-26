#!/usr/bin/env bash
# 每日备份：数据库转储 + 代码快照，保留 14 天；由 wms-backup.timer 触发
set -uo pipefail
APP_DIR="${APP_DIR:-/opt/cloud-wms}"
UNIT=/etc/systemd/system/cloud-wms.service
BK_DIR=/root/wms-backups
STAMP="$(date +%Y%m%d_%H%M%S)"

mkdir -p "$BK_DIR" || exit 1
DATABASE_URL="$(sed -n 's/^Environment=DATABASE_URL=//p' "$UNIT" 2>/dev/null | head -1 | tr -d '"'"'")"
PGBIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)"

if [ -n "$DATABASE_URL" ] && [ -n "$PGBIN" ]; then
  "$PGBIN/pg_dump" "$DATABASE_URL" 2>/dev/null | gzip > "$BK_DIR/wms-daily-$STAMP.sql.gz"
  [ -s "$BK_DIR/wms-daily-$STAMP.sql.gz" ] || rm -f "$BK_DIR/wms-daily-$STAMP.sql.gz"
fi

tar czf "$BK_DIR/wms-code-daily-$STAMP.tgz" -C "$APP_DIR" --exclude=.venv --exclude=warehouse.db --exclude=.git . 2>/dev/null || true

# 只保留最近 14 份，避免磁盘占满
ls -1t "$BK_DIR"/wms-daily-*.sql.gz 2>/dev/null | tail -n +15 | xargs -r rm -f
ls -1t "$BK_DIR"/wms-code-daily-*.tgz 2>/dev/null | tail -n +15 | xargs -r rm -f
echo "backup done: $STAMP"
