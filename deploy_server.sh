#!/usr/bin/env bash
# 云服务器一键部署：PostgreSQL + 本系统 + 开机自启 + 每日备份
# 适用：Ubuntu 22.04 / 24.04（阿里云、腾讯云轻量均可），root 执行
# 用法： bash deploy_server.sh [端口]      默认 8080
set -euo pipefail

PORT="${1:-8080}"
APP_DIR=/opt/cloud-wms
DATA_DIR=/var/lib/postgresql/wms-pgdata   # 数据在系统盘，重启/重装应用都不动
DB_NAME=wms
DB_USER=wms
DB_PASS="$(head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 16)"

echo "== 1/7 系统依赖与国内镜像加速 =="
export DEBIAN_FRONTEND=noninteractive
sed -i 's|http://archive.ubuntu.com|http://mirrors.aliyun.com|g; s|http://security.ubuntu.com|http://mirrors.aliyun.com|g' /etc/apt/sources.list 2>/dev/null || true
sed -i 's|http://ports.ubuntu.com|http://mirrors.aliyun.com|g' /etc/apt/sources.list 2>/dev/null || true
apt-get update -qq
apt-get install -y -qq python3 python3-pip python3-venv postgresql postgresql-contrib curl unzip git

echo "== 1.5/7 小内存机器加 swap（1G 内存必备）=="
MEM_MB=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
if [ "$MEM_MB" -lt 1800 ] && [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=1024
  chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "已加 1G swap（物理内存 ${MEM_MB}MB）"
fi

echo "== 2/7 数据库 =="
PGBIN="$(ls -d /usr/lib/postgresql/*/bin | tail -1)"
systemctl stop postgresql >/dev/null 2>&1 || true
if [ ! -s "$DATA_DIR/PG_VERSION" ]; then
  mkdir -p "$DATA_DIR" && chown postgres:postgres "$DATA_DIR" && chmod 700 "$DATA_DIR"
  su postgres -c "$PGBIN/initdb -D $DATA_DIR -U postgres --auth-local=trust --auth-host=md5 -E UTF8" >/dev/null
fi
cat > /etc/postgresql/wms.conf <<EOF
data_directory = '$DATA_DIR'
port = 5432
listen_addresses = '127.0.0.1'
unix_socket_directories = '/var/run/postgresql'
max_connections = 40
shared_buffers = 128MB
log_timezone = 'Asia/Shanghai'
timezone = 'Asia/Shanghai'
EOF
chown postgres:postgres /etc/postgresql/wms.conf
# 用独立配置启动，避免跟发行版默认集群抢端口
cat > /etc/systemd/system/postgresql-wms.service <<EOF
[Unit]
Description=PostgreSQL for Cloud WMS
After=network.target

[Service]
Type=simple
User=postgres
Group=postgres
ExecStart=$PGBIN/postgres -D $DATA_DIR -c config_file=/etc/postgresql/wms.conf
ExecReload=/bin/kill -HUP \$MAINPID
Restart=always
RestartSec=3
KillMode=mixed
TimeoutSec=60

[Install]
WantedBy=multi-user.target
EOF
mkdir -p /var/run/postgresql && chown postgres:postgres /var/run/postgresql
systemctl daemon-reload
systemctl enable --now postgresql-wms
for i in $(seq 1 20); do "$PGBIN/pg_isready" -h 127.0.0.1 -p 5432 >/dev/null 2>&1 && break; sleep 1; done
"$PGBIN/pg_isready" -h 127.0.0.1 -p 5432

su postgres -c "psql -p 5432 -tAc \"SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'\"" | grep -q 1 || \
  su postgres -c "psql -p 5432 -c \"CREATE ROLE $DB_USER LOGIN PASSWORD '$DB_PASS'\""
su postgres -c "psql -p 5432 -tAc \"SELECT 1 FROM pg_database WHERE datname='$DB_NAME'\"" | grep -q 1 || \
  su postgres -c "createdb -p 5432 -O $DB_USER $DB_NAME"
DATABASE_URL="postgresql://$DB_USER:$DB_PASS@127.0.0.1:5432/$DB_NAME"

echo "== 3/7 应用代码 =="
mkdir -p "$APP_DIR"
if [ -f "$(dirname "$0")/app.py" ]; then
  cp -r "$(dirname "$0")/." "$APP_DIR/"      # 从本地上传的目录安装
else
  echo "缺少代码目录，请先把 warehouse-demo 传到 $APP_DIR"; exit 1
fi
cd "$APP_DIR"
python3 -m venv .venv
.venv/bin/pip install -q -i https://mirrors.aliyun.com/pypi/simple/ --upgrade pip
.venv/bin/pip install -q -i https://mirrors.aliyun.com/pypi/simple/ -r requirements.txt

echo "== 4/7 初始化数据库与演示数据 =="
export DATABASE_URL
.venv/bin/python -c "import db; assert db.ENABLED, 'PG 未生效'"
if [ ! -f "$APP_DIR/.seeded" ]; then
  .venv/bin/python reset_demo.py --no-backup >/tmp/seed.log 2>&1 && touch "$APP_DIR/.seeded" || { tail -20 /tmp/seed.log; exit 1; }
fi

echo "== 5/7 应用服务 =="
cat > /etc/systemd/system/cloud-wms.service <<EOF
[Unit]
Description=Cloud WMS
After=network.target postgresql-wms.service
Wants=postgresql-wms.service

[Service]
Type=simple
WorkingDirectory=$APP_DIR
Environment=DATABASE_URL=$DATABASE_URL
Environment=PORT=$PORT
Environment=TZ=Asia/Shanghai
Environment=PYTHONUNBUFFERED=1
ExecStart=$APP_DIR/.venv/bin/python $APP_DIR/app.py
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now cloud-wms
sleep 3
curl -s -m 5 -o /dev/null -w "本机自检 HTTP %{http_code}\n" "http://127.0.0.1:$PORT/"

echo "== 6/7 防火墙 =="
if command -v ufw >/dev/null; then ufw allow "$PORT"/tcp >/dev/null 2>&1 || true; fi
iptables -I INPUT -p tcp --dport "$PORT" -j ACCEPT 2>/dev/null || true

echo "== 7/7 每日备份（保留 14 天）=="
mkdir -p /root/wms-backups
cat > /usr/local/bin/wms-backup.sh <<EOF
#!/bin/sh
$PGBIN/pg_dump "$DATABASE_URL" | gzip > /root/wms-backups/wms-\$(date +%F).sql.gz
find /root/wms-backups -name 'wms-*.sql.gz' -mtime +14 -delete
EOF
chmod +x /usr/local/bin/wms-backup.sh
grep -q wms-backup /etc/crontab || echo "30 3 * * * root /usr/local/bin/wms-backup.sh" >> /etc/crontab
/usr/local/bin/wms-backup.sh || true

IP="$(curl -s -m 5 https://api.ipify.org || echo 服务器公网IP)"
echo
echo "================ 部署完成 ================"
echo "访问地址： http://$IP:$PORT"
echo "管理员：   admin / admin123"
echo "财务：     finance / finance123"
echo "数据库串： $DATABASE_URL"
echo "备份目录： /root/wms-backups（每天 03:30，留 14 天）"
echo "改完代码重启： systemctl restart cloud-wms"
echo "=========================================="
