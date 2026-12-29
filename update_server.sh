#!/usr/bin/env bash
# 线上更新：拉最新代码 → 备份数据库 → 迁移 → 重启服务（网址不变）
# 用法（在服务器上 root 执行）：
#   bash -c "$(curl -fsSL https://raw.githubusercontent.com/zhangxuan2526/cloud-wms/main/update_server.sh)"
# 或已经把本文件放在服务器上时： bash update_server.sh
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/cloud-wms}"
REPO="${REPO:-https://github.com/zhangxuan2526/cloud-wms.git}"
UNIT=/etc/systemd/system/cloud-wms.service
STAMP="$(date +%Y%m%d_%H%M%S)"
BK_DIR=/root/wms-backups

[ "$(id -u)" = "0" ] || { echo "请用 root 执行"; exit 1; }
[ -d "$APP_DIR" ] || { echo "找不到 $APP_DIR，这台机器好像还没部署过"; exit 1; }

# 注意：unit 里是 Environment=DATABASE_URL=postgresql://…，要整段去掉前缀（不能用 cut -f2，
# 会把 "DATABASE_URL=" 一起带进连接串，pg_dump 会报 invalid connection option）
DATABASE_URL="$(sed -n 's/^Environment=DATABASE_URL=//p' "$UNIT" | head -1 | tr -d '"'"'")"
[ -n "$DATABASE_URL" ] || { echo "没能从 $UNIT 读到 DATABASE_URL"; exit 1; }

echo "== 1/6 备份数据库 =="
mkdir -p "$BK_DIR"
PGBIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)"
"$PGBIN/pg_dump" "$DATABASE_URL" | gzip > "$BK_DIR/wms-before-update-$STAMP.sql.gz"
ls -lh "$BK_DIR/wms-before-update-$STAMP.sql.gz"

echo "== 2/6 备份现有代码 =="
tar czf "/root/wms-code-$STAMP.tgz" -C "$APP_DIR" --exclude=.venv --exclude=warehouse.db . 2>/dev/null || true
echo "/root/wms-code-$STAMP.tgz"

echo "== 3/6 拉最新代码 =="
TMP="$(mktemp -d)"
git clone -q --depth 1 "$REPO" "$TMP/repo"
cd "$TMP/repo"
echo "目标版本： $(git log --oneline -1)"

echo "== 4/6 覆盖代码（保留 .venv / 本地库 / .seeded）=="
if command -v rsync >/dev/null; then
  # 不加 --delete：只覆盖，不删服务器上的本地文件（证书、临时脚本等一律不动）
  rsync -a \
    --exclude='.venv' --exclude='warehouse.db*' --exclude='.seeded' \
    --exclude='__pycache__' --exclude='.git' \
    --exclude='certs' --exclude='*.pem' --exclude='.env' \
    "$TMP/repo/" "$APP_DIR/"
else
  find "$APP_DIR" -maxdepth 1 -type f \( -name '*.py' -o -name '*.sh' \) -delete
  rm -rf "$APP_DIR/static" "$APP_DIR/templates"
  tar cf - --exclude=.git --exclude=.venv --exclude='warehouse.db*' \
      --exclude='certs' --exclude='*.pem' --exclude='.env' . | (cd "$APP_DIR" && tar xf -)
fi
rm -rf "$TMP"

cd "$APP_DIR"
if [ -f requirements.txt ] && [ -x .venv/bin/pip ]; then
  .venv/bin/pip install -q -i https://mirrors.aliyun.com/pypi/simple/ -r requirements.txt
fi

echo "== 5/6 数据库迁移（只加列，不动数据）=="
export DATABASE_URL
.venv/bin/python - <<'PY'
import db
assert db.ENABLED, "PostgreSQL 没生效，先别重启"
import app
app.init_db()                      # 建表 + 只补齐缺失的列，业务数据不动
conn = app.db()
try:
    def cols(t):
        return [r["name"] for r in conn.execute("PRAGMA table_info(%s)" % t)]
    miss = [c for c in ("short_qty", "short_note") if c not in cols("shipments")]
    miss += [c for c in ("item_id", "shipped_qty") if c not in cols("shipment_items")]
    assert not miss, "迁移后仍缺字段：%s" % miss
    print("迁移完成，新字段已就位：shipments.short_qty / short_note，shipment_items.item_id / shipped_qty")
finally:
    conn.close()
PY

echo "== 5.45/6 按 Packing List 补箱规（PCS/CTN、外箱尺寸、单箱毛重）=="
if [ -d "$APP_DIR/data/packing" ]; then
  .venv/bin/python "$APP_DIR/scripts/apply_packing_lists.py" || echo "补箱规跳过（不影响更新）"
fi

if [ "${WMS_SEED_REAL:-0}" = "1" ]; then
  echo "== 5.46/6 导入真实单据（WMS_SEED_REAL=1，已存在的单据会自动跳过）=="
  .venv/bin/python "$APP_DIR/seed_real.py" || echo "导入跳过"
fi

if [ "${WMS_EN_CLEANUP:-0}" = "1" ]; then
  echo "== 5.4/6 演示数据英文化（WMS_EN_CLEANUP=1）=="
  .venv/bin/python "$APP_DIR/en_data_cleanup.py" --dry-run || true
  .venv/bin/python "$APP_DIR/en_data_cleanup.py"
fi

echo "== 5.5/6 安装每日备份（保留 14 份）=="
install -m 755 "$APP_DIR/backup_server.sh" /usr/local/bin/wms-backup.sh
cat > /etc/systemd/system/wms-backup.service <<'UNITEOF'
[Unit]
Description=CloudWMS daily backup
[Service]
Type=oneshot
ExecStart=/usr/local/bin/wms-backup.sh
UNITEOF
cat > /etc/systemd/system/wms-backup.timer <<'UNITEOF'
[Unit]
Description=CloudWMS daily backup timer
[Timer]
OnCalendar=*-*-* 03:30:00
Persistent=true
[Install]
WantedBy=timers.target
UNITEOF
systemctl daemon-reload
systemctl enable --now wms-backup.timer >/dev/null 2>&1 || true
systemctl list-timers wms-backup.timer --no-pager 2>/dev/null | head -3 || true
ls -1t /root/wms-backups/wms-daily-*.sql.gz 2>/dev/null | head -3 || true

echo "== 6/6 重启并自检 =="
systemctl restart cloud-wms
sleep 4
systemctl is-active cloud-wms
PORT="$(sed -n 's/^Environment=PORT=//p' "$UNIT" | head -1 | tr -d '"'"'")"; PORT="${PORT:-8080}"
curl -s -m 8 -o /dev/null -w "本机 HTTP %{http_code}\n" "http://127.0.0.1:$PORT/"
curl -s -m 8 "http://127.0.0.1:$PORT/api/health" 2>/dev/null | head -c 200 || true
echo
echo "更新完成。网址不变。回滚方法："
echo "  代码： tar xzf /root/wms-code-$STAMP.tgz -C $APP_DIR && systemctl restart cloud-wms"
echo "  数据： gunzip -c $BK_DIR/wms-before-update-$STAMP.sql.gz | $PGBIN/psql \"$DATABASE_URL\""
