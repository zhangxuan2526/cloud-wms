# 云端部署（Hugging Face Space + Neon PostgreSQL）

用于「多个试用者通过一个固定网址访问、数据长期保留」的场景。

## 结构

```
浏览器 ──HTTPS──> Hugging Face Space（本仓库的 Docker 镜像）
                          │  DATABASE_URL
                          ▼
                   Neon PostgreSQL（免费、数据长期保留）
```

- 应用本身无状态，可以随时重建；**所有业务数据都在 Neon 里**，重建容器、休眠唤醒都不会丢。
- 容器启动先跑 `bootstrap_demo.py`：库为空时自动建表并铺演示数据（`WMS_AUTOSEED=1`），
  库里已有数据时什么都不做，不会覆盖试用者录入的内容。

## 需要设置的环境变量（Space → Settings → Variables and secrets）

| 名称 | 类型 | 值 | 说明 |
|---|---|---|---|
| `DATABASE_URL` | Secret | `postgresql://user:pass@xxx.neon.tech/neondb?sslmode=require` | Neon 连接串，必须以 `postgresql://` 开头并带 `sslmode=require` |
| `WMS_AUTOSEED` | Variable | `1` | 首次启动铺演示数据；正式给客户用可改成 `0` |
| `TZ` | Variable | `Asia/Hong_Kong` | 时区，影响单据时间与打印 |

端口固定 `8000`（Dockerfile 与 README 的 `app_port` 一致），平台会自动注入 `PORT`，不要写死。

## 本地/自有主机切换到 PostgreSQL

```bash
bash start_pg.sh 8130          # 本机拉起 PostgreSQL + 应用（数据目录 /home/user/wms-pgdata）
```

或任意有数据库的主机：

```bash
export DATABASE_URL='postgresql://user:pass@host:5432/wms?sslmode=require'
python3 app.py
```

`db.py` 会把 SQLite 写法自动翻译成 PostgreSQL 写法，业务代码不用改；
不设 `DATABASE_URL` 则回落 SQLite 单文件模式，离线演示照样能跑。

## 免费额度的事实

- Hugging Face 免费 Space：连续 **48 小时无访问**才休眠，被访问后约 30–60 秒冷启动；有访问期间不休眠。
- Neon 免费库：0.5 GB 存储，空闲约 5 分钟自动挂起，下次查询 1 秒内自动恢复，数据不丢。

## 数据备份

```bash
pg_dump "$DATABASE_URL" > backup_$(date +%F).sql
```
