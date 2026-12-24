---
title: 云端仓库出入货管理系统
emoji: "📦"
colorFrom: indigo
colorTo: blue
sdk: docker
app_port: 8000
pinned: false
short_description: 外贸服装中转仓 WMS 演示
---

# 云端仓库出入货管理系统 · 基础 Demo

FYP 前期可运行 Demo：**登录 + 商品 + 入库 + 出库 + 库存看板 + 库存流水 + 二维码 / 摄像头扫码 + 中英文切换**
后端纯 Python，**默认零依赖**跑 SQLite；配一个 `DATABASE_URL` 就自动切到 **PostgreSQL**（生产/云端推荐）。

---

## 一、怎么跑（3 步）

```bash
cd warehouse-demo
python3 app.py
```

然后浏览器打开 **http://localhost:8000**

| 角色 | 账号 | 密码 | 权限 |
|---|---|---|---|
| 管理员 Admin | `admin` | `admin123` | 商品管理 + 出入库 + 查看全部 |
| 仓务员 Operator | `keeper` | `keeper123` | 入库 / 出库 / 查库存，不能改商品 |

> 首次运行会自动新建 `warehouse.db` 并写入演示数据（6 个商品、4 个库位、若干流水）。
> 想重置数据：删掉 `warehouse.db` 再启动即可。

---

## 二、Demo 里能演示什么

1. **登录鉴权**：Session + Cookie，密码 PBKDF2 加盐哈希，角色权限区分
2. **库存看板**：商品数 / 库存总量 / 低库存预警 / 今日出入库；低于安全库存标红
3. **商品管理**：新增 / 编辑 / **删除**商品（管理员）、查看/下载商品二维码
4. **入库登记**：选商品 → 库位 → 数量，提交后库存增加 + 写入流水
5. **出库登记**：库存不足直接拦截（不会扣成负数），事务保证流水与库存一致
6. **库存流水**：按类型 / 日期 / SKU 筛选，记录操作员、批次、备注
7. **二维码**：每个商品一个 QR（内容 = SKU），商品页缩略图、可下载打印
8. **摄像头扫码**：网页直接调摄像头识别 QR → 自动带出商品信息 → 一键跳转入库/出库
9. **中英文切换**：右上/左侧「EN / 中文」按钮一键切换；菜单、表头、按钮、占位提示、报错信息、库位名称、单位（件→pcs）全部跟着变，选择记在浏览器里，下次打开还是上次的语言

> 摄像头注意：浏览器只允许在 **https 或 localhost** 下调用摄像头。演示请用 `localhost` 打开；
> 上线到 AWS 后配 HTTPS 域名即可在手机上扫。扫码失败时可用手输 SKU 兜底，答辩不会翻车。

---

## 三、文件结构

```
warehouse-demo/
├── app.py                     # 后端：路由 / API / 业务逻辑（纯标准库）
├── qr.py                      # 二维码生成器（自己实现的 QR 编码 + PNG 输出，无依赖）
├── warehouse.db               # SQLite 数据库（首次运行自动生成）
├── templates/index.html       # 前端单页（登录 + 6 个功能视图）
├── static/style.css           # 样式
├── static/app.js              # 前端逻辑（fetch 调 API）
├── static/i18n.js             # 中英双语语言包 + 切换逻辑（t() / applyI18n()）
└── static/vendor/html5-qrcode.min.js   # 摄像头扫码库（已本地化，断网可用）
```

---

## 四、数据库表（对应报告 ER 图）

| 表 | 作用 | 关键字段 |
|---|---|---|
| `users` | 用户 | username, password_hash, role(admin/operator) |
| `products` | 商品 | sku(唯一), **barcode(商品条码)**, name, unit, safety_stock, status |
| `locations` | 库位 | code(A-01), description(中文), description_en(英文) |
| `stock` | 当前库存 | product_id, location, qty（product_id+location 唯一） |
| `movements` | 库存流水 | type(inbound/outbound), qty, batch, operator_id, reference_no, channel |

设计要点（答辩可讲）：
- **库存变动一律写 `movements` 流水**，任何时刻可复盘，不直接改库存数字
- 入库 / 出库在同一个 **SQLite 事务（BEGIN IMMEDIATE）** 里完成，失败回滚
- `movements.channel` 预留：现在是 `warehouse`，以后对接 C 端电商订单可写客户渠道，做 B/C 库存统一
- `movements.reference_no` 预留：以后存外部订单号，做幂等与追溯

---

## 五、接口一览（以后对接客户系统就用这套）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/login` | 登录 |
| GET | `/api/me` | 当前登录用户 |
| GET | `/api/products` | 商品列表（?q= 搜索） |
| POST | `/api/products` | 新增商品（仅管理员） |
| PUT | `/api/products/<id>` | 修改商品（仅管理员） |
| DELETE | `/api/products/<id>` | 删除商品（仅管理员，规则见下） |
| GET | `/api/product?sku=` | 按 SKU 查商品 + 各库位库存 |
| GET | `/api/stock` | 库存明细 |
| GET | `/api/summary` | 看板统计 |
| GET | `/api/locations` | 库位列表 |
| POST | `/api/movements` | 出入库（body: type/sku/location/qty/batch/remark） |
| GET | `/api/movements` | 流水查询（type/date/q） |
| GET | `/qr/<sku>.png` | 商品二维码图片 |

---

## 六、下一步（对应毕设路线）

1. 换 MySQL / PostgreSQL（改 `db()` 连接，业务代码不动）
2. 后端拆成独立 REST API + JWT（给外部客户对接）
3. 写 Dockerfile + docker-compose，本地先容器化
4. 上 AWS：ECS Fargate 跑容器、RDS 存数据、S3 存二维码图片、CloudWatch 收日志
5. 报告里补：架构图、ER 图、出入库流程图、测试用例表、开源组件引用（html5-qrcode）
6. 多语言扩展：`static/i18n.js` 里按 `zh / en` 的结构再加 `zh-HK / ja` 即可，后端 `MSG` 表同样加一份

---

## 七、上 GitHub / 上云（真后端，不是静态页）

仓库里已经放好部署所需文件：

| 文件 | 作用 |
|---|---|
| `Dockerfile` | 容器镜像，`python3 -m` 零依赖，直接跑 `app.py` |
| `render.yaml` | Render 免费 Web Service 的声明式配置（Docker 部署，新加坡区） |
| `requirements.txt` | 空占位（本项目没有第三方依赖） |
| `.gitignore` / `.dockerignore` | 排除 `warehouse.db`、缓存、压缩包 |

**本地跑（有后端、有数据库）**

```bash
git clone <你的仓库地址> && cd warehouse-demo
python3 app.py            # 打开 http://localhost:8000
```

**上线拿一个公网链接（免费）**

1. 打开 https://render.com ，用 GitHub 账号登录
2. New → Blueprint → 选这个仓库，Render 会自动读 `render.yaml`
3. 部署完成后得到一个 `https://cloud-wms-xxxx.onrender.com` 的地址，就是真后端跑起来的系统

注意事项（写报告可以直接讲）：
- Render 免费实例**闲置会休眠**，第一访问慢 20–50 秒，唤醒后就正常
- 免费实例的文件系统**是临时的**：重新部署 / 重启后 SQLite 会回到初始种子数据。想长期存数据要换成 Render Disk（付费）或接 RDS/Neon Postgres——这也是报告里"从 Demo 到生产"的演进点
- 摄像头扫码需要 **HTTPS**，Render 默认给 https，所以在手机上扫码是能用的；本地只有 `localhost` 能开摄像头

**数据库换云（可选，报告里当扩展）**

改 `app.py` 里的 `db()` 连接（sqlite3 → psycopg），SQL 基本不用动，业务代码零改动。

---

## 八、商品删除规则（为什么不给"一键删干净"）

删除走 `DELETE /api/products/<id>`，只有管理员能调，分三种情况：

| 情况 | 处理 |
|---|---|
| 该商品还有库存（>0） | **拒绝删除**，提示先出库清零。避免库存凭空消失、账实不符 |
| 库存为 0，但有历史出入库流水 | **转为停用**（`status='archived'`）：商品从列表消失，流水记录仍保留可查 |
| 库存为 0，且从没有流水 | **物理删除**，连同 stock 记录一起删 |

原因：`movements` 是库存账本的唯一凭证，物理删除有流水的商品会让历史报表断链，这在仓储系统里是不能接受的。演示数据里想"清干净重来"，用侧栏的「重置数据」或直接删 `warehouse.db`。

---

## 九、条码 / 二维码识别规则

系统认两种码，**同一个输入框都能用**：

| 码型 | 内容 | 来源 |
|---|---|---|
| 系统二维码 | `SKU-1001` | 系统为每个商品生成，打印贴货架 |
| 商品条码（EAN-13 等） | `6901236346853` | 商品包装上印的零售条码，手机摄像头扫得到 |

查商品时先比 `sku`，再比 `barcode`，命中任一即可；命中后输入框会自动纠正成真正的 SKU，再写入流水。

**为什么扫包装条码会提示"找不到商品"**：条码本身只是 13 位数字，系统不可能自己知道这串数字对应你哪个 SKU，必须人工绑定一次。绑定后永久生效：

- 新增商品时填「商品条码」
- 或「商品管理」→ 编辑 → 填条码

演示数据已把 `6901236346853` 绑到 `SKU-1001`、`6901236346860` 绑到 `SKU-1002`，扫这两个码可直接演示。


## 十、手机演示（推荐：一条命令 + 终端二维码）

```bash
python3 run_https.py          # 默认 8443
PORT=9443 python3 run_https.py
```

运行后终端会打印 `https://<你电脑的局域网IP>:8443` 和一个二维码：

1. 手机连**同一个 WiFi**，用相机扫终端里的二维码；
2. 第一次会提示「此连接非私密连接」→ 高级 → 继续访问（自签证书，只点一次）；
3. 登录后即可用摄像头扫码出入库。

为什么不用 http：浏览器只允许 https 或 localhost 调用摄像头，手机用 `http://192.168.x.x:8000` 会打不开相机，只能手输条码。

证书自动生成在 `certs/`（已在 .gitignore 里，不会提交）。

## 十一、工人扫码遇到新条码

工人扫到系统里没有的条码时，`/w` 页面会直接弹出「新商品，先建档」表单：
条码自动带入 → 填商品名称 → 选库位 → 点「建档并入库」，系统分配下一个 `SKU-xxxx` 并同时写入入库流水。
出库方向扫到未建档条码会提示先建档，避免出现负库存。


## 十二、手机 App（Expo Go，真原生扫码）

网页版受浏览器限制（必须 https 才能开摄像头）。App 没有这个限制：直接用原生相机，
局域网 http 也能扫。所以工厂/仓库现场演示，App 反而比网页顺。

### 一条命令

```bash
# 1) 后端（会打印「手机访问：http://192.168.x.x:8000」）
python3 app.py

# 2) 另开一个终端，启动 App（默认走 Expo 官方隧道）
cd mobile && bash start.sh
#    同一 WiFi 想更快：bash start.sh --lan
```

> 注意：不要在 `mobile/` 目录直接敲 `npx expo start`，
> 那里没有 package.json。`start.sh` 会先建 `mobile/wmsapp` 再把 App.js 拷进去。

### 在 GitHub Codespaces / 云主机上跑

手机连不到 codespace 的 127.0.0.1，要走端口转发：

1. 终端跑 `python3 app.py`；
2. 打开 Codespaces 的 **PORTS** 面板 → 找到 8000 → 右键 **Port Visibility → Public**；
3. 复制生成的 `https://xxxx-8000.app.github.dev`；
4. Expo 启动后，在 App 登录页把「后端地址」粘贴成这个 https 地址（输入框可改）。

脚本会自动：创建 Expo 项目 → 安装 `expo-camera` → 拷入 `mobile/App.js` → `expo start` 出二维码。
手机装 **Expo Go**，和电脑连同一个 WiFi，扫终端二维码即可。

### 后端地址怎么来的

App 读取 Metro 打包机的 IP（`Constants.expoConfig.hostUri`），自动拼成 `http://<电脑IP>:8000`。
所以只要手机和电脑同网、`app.py` 在跑，就不用填任何地址。连不上时登录页有「手动改地址」。

### 认证

浏览器用 Cookie；App 用响应里的 `sid` 放在 `X-Session` 请求头，两端共用同一张会话表。

### 功能

登录 → 入库/出库切换 → 扫码（QR/EAN-13/EAN-8/Code128/Code39/UPC）→ 商品卡显示各库位库存 →
数量 ±→ 确认提交；扫到没建档的条码会直接出「新商品，先建档」→ 建档并入库；底部显示最近操作。

## 十三、商品主数据模型：款式（SPU）+ 规格（SKU）

服装零售不能用"一件衣服一条商品"的扁平表，否则颜色尺码一上就是几十条重复数据，库存、补货、报表全散。系统按行业标准做成两级：

- **款式 SPU**（`spus` 表）：款号 `SPU-1001`、款式名、分类、品牌、单位。
- **规格 SKU**（`products` 表，带 `spu_id/color/size`）：`SPU-1001-02`，颜色 黑、尺码 M，各自独立条码、独立库存、独立库位。

一次生成"颜色 × 尺码"矩阵：2 色 × 3 码 = 6 个 SKU（上限 300 个/次，防止误操作刷爆）。
只有单规格时才允许把条码绑在款式上（多规格共用条码会导致扫码无法定位到具体尺码，行业里也不这么做）。

接口：`GET /api/spus`、`GET /api/spus/<id>`、`POST /api/spus`、`POST /api/spus/<id>/variants`。
老库无需重建：`migrate()` 启动时自动补列建表，并把历史单品挂到各自新建的款式下。

数量输入：网页端、工人扫码页、手机 App 的数量都可以**直接键入数字**（仍保留 +/− 按钮，取值 1–9999）。

### 手机 App 用 Expo Go 扫码（不再依赖隧道）

```bash
# 后端
python3 app.py                      # 8000

# App（首次会装依赖，3-8 分钟）
cd mobile && bash start.sh --lan    # 同一 WiFi，最稳
# 或隧道模式（需 Expo token）：
echo "你的token" > ../.expo-token   # expo.dev → Account → Access tokens
cd mobile && bash start.sh
```

### 同一款继续加规格（补新颜色 / 新尺码）

三种做法都能走，规则一致：**同一款式下「颜色 + 尺码」不允许重复**，重复会提示"该规格已存在（SKU-xxxx），直接扫码入库就行"，不会生成脏数据。

1. 网页后台：款式行点「＋规格」→ 弹层里会列出这一款**已有的颜色 / 尺码快捷标签**，点一下就填进输入框，可多选；实时提示"将生成 N 个规格（x 色 × y 码）"，重复的自动跳过并在提示里说明。
2. 手机 App：登录后点「＋ 给已有款式加规格（不扫码）」→ 选款式 → 填颜色/尺码/数量 → 新增该规格并入库；**成功后会停在这一款上**，清空颜色和尺码，接着填下一个（蓝 M → 蓝 XL → 白 S 连续加）。
3. 扫码：扫到一个新条码 → 选已有款式 → 填入颜色尺码 → 自动建规格并入库。

### 演示数据：纯服装货盘

`python3 reset_demo.py` 会把库重置为服装品类（旧库自动备份成 `warehouse.db.bak-时间戳`）：

| 款号 | 款式 | 颜色 | 尺码 | SKU 数 |
|---|---|---|---|---|
| SPU-1001 | 基础纯棉短袖T恤 Basic Cotton Tee | 黑/白/蓝 | S/M/L/XL | 12 |
| SPU-1002 | 加绒连帽卫衣 Fleece Hoodie | 灰/黑 | M/L/XL/XXL | 8 |
| SPU-1003 | 直筒牛仔长裤 Straight Denim | 深蓝/浅蓝 | 28–32 | 10 |

其中 `6901236346853`（黑 M）、`6901236346860`（白 M）、`6901236346877`（灰 L）三个条码可直接扫码演示。

## 十四、Expo 跨 WiFi 扫码（隧道模式）

隧道模式能跨 WiFi / 4G 扫，前提三件事，缺一个就会报错：

| 条件 | 不满足时的报错 | 修法 |
|---|---|---|
| Expo access token | `Couldn't create a signed tunnel URL … not logged in` | expo.dev/settings/access-tokens 生成，写进 `.expo-token` |
| `@expo/ngrok` 依赖 | `The package @expo/ngrok@^4.1.0 is required to use tunnels` | `cd mobile/wmsapp && npm i -D @expo/ngrok@^4.1.0`（start.sh 会自动装） |
| 网络能连 ngrok | `ngrok tunnel took too long to connect` | 出口被代理挡了就换网络；Codespaces 可改用 8081 端口 + Expo Go「Enter URL manually」 |

### 隧道被挡时（ngrok 返回 000/503）：改用 Codespaces 端口转发

```bash
# PORTS 面板：8000 和 8081 都设为 Public
cd mobile && bash start.sh --codespace
```

原理：不需要 ngrok，用 `EXPO_PACKAGER_PROXY_URL` 让 Metro 把对外地址写成
`https://<codespace名>-8081.app.github.dev`，二维码里的地址直接指向公网端口，
手机用 4G 也能扫。已实测：manifest 的 `bundleUrl` 与 `hostUri` 都会被正确改写。

一次性体检：

```bash
cd mobile && bash start.sh --check
```

会打印：token 是否有效（含账号名）、ngrok 是否装好、后端 8000 是否在跑、`api.expo.dev` 与 ngrok 两个域名的连通性。

关于"授权"：浏览器里那个 `Allow expo-cli to access your Expo account` 是交互式 OAuth，回调地址是 `localhost:46815`，在 Codespaces / 云主机里回不去，所以永远卡住 —— **不要走 OAuth，直接用 access token**，等价于授权，而且不会过期在演示中途。

## 十五、款式主数据：品牌 / 货品来源公司 / 联系方式 / 尺码选择

- **品牌**：非必填，可随时改（款式行 → 编辑）。
- **货品来源公司 + 联系方式**：非必填，可随时改；列表里供应商名称下面是联系方式，鼠标悬停也有完整内容。
- `PUT /api/spus/<id>` 改款式主数据，规格（SKU）的名称/分类/单位会跟着款式同步，不会出现同一款两个名字。
- **尺码**：新增/追加规格时，尺码是一排标准码按钮（XXS / XS / S / M / L / XL / XXL / XXXL / XXXXL），多点选；特殊码点 `Other` 出现自定义输入框（例如 `38`、`均码`、`5XL`），可同时混选（`M,L,38`）。
- **颜色**：颜色数量通常很多，保留文本批量输入（`黑,白,蓝`），并额外提供「已有颜色」标签点选，避免手打错字。
- 中英双语已覆盖这一页全部文案（表头、按钮、弹层、提示、空态），切 EN 后不会再夹中文。

### 建规格：一行一个颜色+尺码

「＋规格」/「新增款式」弹层里是**规格清单**，一行 = 颜色 + 尺码 + 数量，点「＋ 再加一组规格」继续加行，
最后一键生成全部 SKU（同表内重复、库里已有的都会自动跳过）。尺码下拉含 `XXS…XXXXL` 与 `Other`（选 Other 出现自定义输入框）。
`POST /api/spus/<id>/variants` 支持 `pairs: [{color,size,qty}]` 这种逐组精确提交。

### 删除款式

款式行「删除」：有库存 → 拒绝并提示还剩多少（先出库清零）；有历史流水 → 改成停用而不是物理删；
干净款式 → 连规格一起删。`DELETE /api/spus/<id>`。

### 数据库还是旧品类（鼠标/键盘）怎么办

演示库是本地 `warehouse.db`，不在 git 里，所以 `git pull` 不会改数据。要换成纯服装：

```bash
python3 reset_demo.py     # 自动备份旧库，重建为 3 款式 30 SKU 的服装数据
```

### 删除是管理员专属（前端也不给看）

款式行和规格行的「编辑 / 删除」、顶部「新增款式」、款式行「＋规格」只对 `admin` 渲染；
其他角色登录直接进 `/w` 扫码页，管理端根本不出现这些按钮。后端同样校验（`只有管理员可以删除商品`），
双重保险，避免误删在卖的货。

### 手动改库存（盘点调整）

商品管理 → 展开款式 → 某个规格行点「库存」：选库位、填**实际库存**、选原因（盘点差异/破损报废/退货入库/内部领用/其他）。
系统按「实际 - 账面」自动生成一条 `adjust` 流水（正负都有），库存看板与流水页都能查到。
只有管理员能调（`POST /api/stock/adjust`），数值没变则不生成记录。

### 出入库找不到商品 / 填了没记录

出入库的输入框接受 **SKU**（如 `SPU-1001-01`）或 **条码**。直接填款式名（如「圆领t」）是匹配不到的，
所以会提示「找不到…」，也就不会产生流水。现在输入框支持边打边搜：

- 输入 `圆领t` / `T恤` / `黑` / `M` 都会弹出候选（显示 SKU、款式名、颜色/尺码、当前库存）
- 点一条自动填成 SKU，右侧立即显示库存与库位
- 再填数量提交，才会真正出库并出现在「库存流水」

### 重启（一键）

```bash
bash restart.sh          # 只重启，不动数据
bash restart.sh reset    # 重启并把数据重置成服装种子
```
`restart.sh` 会先停旧进程、再后台拉起、最后用 HTTP 200 自检，失败会提示看 `wms.log`。
注意手动执行时别写 `pkill -f app.py && git pull && ...`：没有旧进程时 `pkill` 返回 1，`&&` 后面全都不会执行，
而且什么提示都没有。

### 尺码：数字码和字母码都能用

牛仔裤用腰围码（28、29、30…），T恤卫衣用 S/M/L，泳装可能用 38/40，围巾是「均码」——
所以尺码是**自由文本 + 候选下拉**：直接手打 `33`、`均码`、`5XL` 都行，下拉里的 XXS…XXXXL、26–40、
以及这一款已有的尺码只是快捷选项。同一款里不同尺码写法要统一（`浅蓝` 和 `浅蓝 Light Blue` 会被当成两个规格）。

### 出库填快递（管理员专属）

出库表单在备注上方多出「快递公司 + 快递单号」，**只有 admin 能看到和填写**；数据落到 `movements.courier / tracking_no`，
流水页有「快递」列，搜索框也能按快递单号查。keeper 即使自己构造请求，后端也会把这两个字段丢掉（`user.role != 'admin'` 时清空）。

### 扫厂商条码（EAN/UPC）而不是自家二维码

- 扫码支持一维码：EAN-13、EAN-8、UPC-A、UPC-E、CODE-128、CODE-39、CODE-93、ITF，以及二维码；取景框改成横向宽条，一维码更好对焦
- 相机认不出来时，弹层里有「直接输入条码 / SKU / 款号」兜底
- 扫到**没建档**的条码：入库页与扫码作业页都会出现「用这个条码建档」，填款式名/颜色/尺码/数量即可建档并直接入账
- 二维码内容规则：该 SKU 有厂商条码（EAN/UPC）时，`/qr/<sku>.png` 编码的是**条码本身**，没有才用 SKU。
  这样扫我们打印的标签 = 扫厂商包装，外部系统按条码对货也对得上
- 条码在「商品管理 → 规格 → 编辑」里随时可改可补；一个条码只能绑一个 SKU（重复会提示）

> 商用提醒：条码是跨公司对账的钥匙，别自己另编一套。上线后规则就是「一个 EAN = 一个 SKU = 一条库存记录」。

### 用户管理（不用碰 GitHub）

管理员登录 → 侧栏「用户管理」：

- **＋ 新增用户**：登录账号 / 姓名 / 角色 / 初始密码（≥6 位）。建完把账号密码给同事即可
- **编辑**：改姓名、改角色（管理员 ↔ 仓务员）
- **重置密码**：忘了密码不用找工程师，管理员直接给新密码
- **停用 / 启用**：离职人员一键停用，历史流水全部保留
- **修改我的密码**：任何角色都能改自己的密码（要验证原密码）

护栏（后端强制）：至少保留一个启用中的管理员；不能停用或降级自己；停用账号立即踢掉已有会话；停用账号登录提示「已被停用」。

安全基线：登录页不再预填 admin/admin123，只有数据库里 admin 还是出厂密码时才显示演示提示（`GET /api/setup`），
一旦改掉密码这段提示自动消失。新建/重置的密码带 `must_change_password` 标记，方便后续做「首次登录强制改密」。

### 卖给多家企业怎么办：两种路线

现在这套是**单租户**：一个 `warehouse.db` = 一家公司，公司内部多账号多角色。

- **路线 A 一客一部署**（推荐先走这条）：每家企业一个容器 + 一个子域名（如 `acme.wms.example.com`）+ 自己的 `warehouse.db`。
  数据天然隔离，出事不会串客户，迁移备份就是拷一个 sqlite 文件。缺点是每加一家要起一套。
- **路线 B SaaS 多租户**：一套服务里加 `orgs` 表，`users / spus / products / stock / movements` 全部加 `org_id`，
  登录后所有查询强制按 `org_id` 过滤，每家自己的 admin 管自己的人。省服务器，但改造要动所有 SQL + 越权测试，工作量大一个量级。

商用建议：客户数 < 50 走 A，用 Dockerfile + 一键脚本把部署压到「改个域名、起个容器」；
等真到几十家、要统一升级时再上 B，那时把 A 的库按 org 导入即可。

### 一条规格行里写多个颜色 / 多个尺码

颜色、尺码都支持逗号分隔的多值（中英文逗号、顿号、斜杠都行）：

```
颜色：黑,白        尺码：m,xl        数量：10
→ 一次生成 4 个 SKU：黑/m、黑/xl、白/m、白/xl，每个 10 件
```

一行里的数量是「每个组合的数量」；需要不同数量就再加一行（灰/xxl 3 件）。
底部实时提示会列出将生成的规格与数量，已存在或重复的自动跳过。
注意：不要把 `黑,白` 当成一个颜色名保存——它会被拆成两个颜色，旧数据里如果已经出现了
`黑，白` 这种合并值，编辑该 SKU 改回单值，或删掉重建。

### 入库页直接加颜色 / 尺码（不用跳去商品管理）

入库登记页右上角 **＋ 新颜色/尺码直接入库**：

- 款式选已有（下拉），或者选「— 新建款式 —」并填名称，一次搞定建款 + 建规格 + 入库；
- 颜色、尺码都支持逗号多值（`黑,白,驼` × `S,M,L` = 9 个 SKU），每个组合数量统一填；
- 底部预览「本次将生成 9 个规格 · 共 45 件」，选库位，点「生成并入库」；
- 生成后同时写库存与入库流水（操作人、库位、单号都记录），最近入库记录立刻可见。

### 入库：一个输入框搞定（有货填数量 / 没货当场建档）

入库登记页只有一张卡，流程只有两条：

1. **扫码 / 输条码**（8–14 位数字，或 SKU、款号）→ 库里已有：显示商品、现库存、库位分布，填数量 → 确认入库。
2. **库里没有**：卡片就地展开建档区（款式可选已有或新建、颜色、尺码、每组合数量、库位），点「建档并入库」一次完成建档 + 入库。
3. 已经在库里、但这件是**新颜色/新尺码**：命中后点「这款有新颜色/新尺码？＋ 加规格并入库」，款式锁定，只填新的颜色尺码。

颜色、尺码都支持逗号多值：`黑,白 × M,L` + 数量 5 = 4 个 SKU 各 5 件，落库时同时写库存和入库流水。

### 谁能建档？（权限口径）

| 场景 | 仓务员（operator） | 管理员（admin） |
| --- | --- | --- |
| 扫已建档商品入库 | 能（工人页 `/w`） | 能 |
| 扫到新条码**建档并入库** | **能**，只能填最少信息（名称/颜色/尺码/数量/库位） | 能，可填完整信息 |
| 给已有款式加新规格 | 能 | 能 |
| 改商品/款式的分类、品牌、供应商、条码 | 不能 | 能 |
| 删除款式、盘点调整、用户管理 | 不能 | 能 |

仓务员建出来的商品/款式会打上 **「待完善」** 黄色徽标，出现在商品管理里；
管理员点「编辑」补完商务信息，保存后徽标自动消失。
这样收货不会被卡住，同时保证对外的商品资料只有一个口径（管理员维护）。

### 一个颜色、一个尺码、一个数量（不再"统一数量"）

入库建档、商品页建款、加规格，全部改成**明细行**：

```
颜色   尺码   数量
黑      S      10
黑      M      20
白      XL     2
白      XS     4
```

一行就是一个 SKU，数量自己填，互不影响。`＋ 再加一个颜色/尺码` 加行，✕ 删行；
底部汇总「本次将生成 4 个规格 · 共 36 件」，同一款里重复色码自动跳过。

### 外箱条码（一箱多个色码、数量不同）

收货最常见的情况：外箱贴一个总条码，箱里是多个色码、数量各不一样。

1. 扫外箱码（库里没有）→ 建档区把箱内明细一行行填好 → 条码那栏保持扫到的箱码 →
   「建档并入库」。系统记下 **箱规**：这个箱码 = 这一组 SKU + 各自数量。
2. 以后扫同一个外箱码 → 直接调出整箱清单（颜色 / 尺码 / 本箱件数 / 现有库存），
   按实际收到多少改数字 → 「按清单整箱入库」，一次写多条入库流水，填 0 的行不入库。
3. 单件条码仍然是单品绑码：只有一行时，条码直接绑在那个 SKU 上。

不做"箱规模板"：每箱按实际收到的清单核对，避免套模板套错数量。

### 一维条码扫描（EAN-13 / UPC / CODE-128）

之前只认二维码，原因是三处设置，已全改：

- 关闭浏览器原生 `BarcodeDetector`（很多手机只认二维码），全程走 ZXing；
- 不再用 qrbox 裁小框（等于降分辨率），改成**整帧识别**；
- 摄像头请求 1280×720、连续自动对焦、能开就自动 2× 变焦、15fps。

另外扫码浮层加了 **「📷 拍照 / 相册识别」**：一维码最难扫时，靠近拍一张清晰照片，一次就能认出来。

### 输入条码的交互（不再"没输完就跳"）

- 打字时只出候选建议，**不会**自动展开建档表单；
- 按回车、点 **[查询]**、或扫码成功，才真正去查；
- 查不到才在下方展开建档区，输入框内容保留，条码原样预填（`489000` 这种 6 位短码、
  `BOX8899` 这种字母码都留得住）。
- 以前只保留 8–14 位纯数字条码，短码会被清空，保存后条码就是空的 —— 这是"录过又没了"的根因，已修。

## 十五、3PL 门户（本轮新增，English first）

原来只有「商品 / 入库 / 出库 / 流水」——那是自用仓，不是接客户生意的仓。这一版补上第三方物流
（3PL）跑单必需的四块，界面对标货运门户（EverOn 那一类）：左侧 Merchants / Inbound ASN /
Outbound Orders / Reports / Audit log，**默认语言改成英文**（右上角「中文」可切）。

**商家 Merchants**：库存要先知道「这批货是谁的」。每个款式（SPU）挂一个商家，
报表能按商家拆库存，以后按月结仓租、按商家算吞吐都靠这个字段。

**入库预约 ASN**：货还在路上就先建单（商家 / 供应商 / ETA / 预计明细）。
到货扫码或填数量收货，系统算「预计 vs 实收」差异，状态自动走
`open → partial（有差异）→ closed`。整单一次收不完就分批收，剩余数量一直挂着。

**出库订单 SO**：`draft → allocated → picked → shipped`（可 cancel）。
分配时按当前库存逐行算可满足数量，不够就落 `partial`；拣货确认后发货，
发货动作才真正扣库存并写 outbound 流水（单号 = SO 号，带快递公司与运单号）。
这样「库存什么时候少的、因为哪张单少的」可以一路倒查。

**报表**：在手库存三种切法（按 SKU / 按库位 / 按商家，可筛单一商家）、
库龄分桶（0–30 / 31–60 / 61–90 / 90+，按每个 SKU 最近一次入库算）、
近 14 天出入库吞吐（双色条形图）。

**审计日志**：建商家、建 ASN、收货、建单、分配、拣货、发货、改商家、删商家都会落一条
（谁 / 什么动作 / 哪个对象 / 明细 / 时间），对账和甩锅时用。

### 新增接口

| 方法 | 路径 | 作用 |
|---|---|---|
| GET/POST | `/api/customers` | 商家列表（带 SKU 数、在库件数）/ 新建 |
| GET/PUT/DELETE | `/api/customers/<id>` | 详情（含旗下款式）/ 改 / 删（有款式拒删） |
| GET/POST | `/api/asns` | ASN 列表 / 新建（items: [{sku, qty}]） |
| GET | `/api/asns/<id>` | 单头 + 明细（预计 / 已收 / 在手） |
| POST | `/api/asns/<id>/receive` | 收货 {location, items:[{sku, qty}]}，写 inbound 流水 |
| POST | `/api/asns/<id>/close` | 手工关闭（短装不再等） |
| GET/POST | `/api/orders` | 订单列表 / 新建（草稿） |
| GET | `/api/orders/<id>` | 单头 + 明细（含可用库存） |
| POST | `/api/orders/<id>/allocate` | 按在手库存分配，返回缺口件数 |
| POST | `/api/orders/<id>/pick` | 确认拣货 |
| POST | `/api/orders/<id>/ship` | 发货 {carrier, tracking_no}，扣库存 + 写流水 |
| POST | `/api/orders/<id>/cancel` | 取消（已发货不可取消） |
| GET | `/api/reports/onhand?group=sku|location|merchant&customer_id=` | 在手库存 |
| GET | `/api/reports/aging` | 库龄分桶 |
| GET | `/api/reports/throughput?days=14` | 每日出入库 |
| GET | `/api/reports/summary` | 门户 KPI |
| GET | `/api/audits?limit=200` | 审计日志 |

### 权限口径（本轮）

- **管理员**：全部。建商家、改商家、删商家、建 ASN、收货、建单、分配、发货、看审计。
- **仓务员（operator）**：网页登录直接进 `/w` 扫码页，不开放门户这几页；
  现场扫码建档/入库的口径不变（建出来打「待完善」，管理员补商务信息）。
- 收货与发货都会写 `movements`，`reference_no` 分别是 ASN 号 / SO 号，
  所以「库存流水」页能直接按单号追。

### 演示数据

`bash restart.sh reset` 之后新库自带：1 个商家（North Peak Apparel，挂 2 个款式）、
1 张 ASN（60 + 40 件待收）、1 张草稿订单（12 + 8 件）。
打开 Inbound ASN 点 Receive、Outbound Orders 点 Allocate → Pick → Ship 就能走完整条链。

## 第十六节 · 控制台改版（对齐 EverOn WMS）

登录后进入 **Supply Chain Workstation** 启动页（OMS / WMS / DUAL-MONITOR），WMS 侧为深色六组侧栏 + 顶部标签页 + 绿色页头条 + 筛选行 + 分页表格的布局，英文优先。

| 菜单 | 页面 | 数据来源 |
| --- | --- | --- |
| Master Data | Item / Location | products / locations + stock |
| Inbound | ASN | asns / asn_items（抽屉内可整单收货） |
| Outbound | Order / Order Pool / Batch / Pick Confirm / Pack / Freight Load | orders / batches / loads |
| Inventory | Inventory Query / Inventory Log | stock / movements |
| Return | Return Record | returns |
| System | Export Task / User / Audit Log | exports / users / audits |

新增表：`batches`、`loads`、`returns`、`exports`，`orders` 增加 `batch_id`、`load_id`。
新增接口全在 `/api/wms/*` 前缀下（home / items / locations / asns / orders / orders/<id>/allocate / pool / batches / batches/<id>/{pick,pack} / loads / loads/<id>/depart / inventory / logs / returns / returns/<id>/review / exports / exports/<id>/file）。

作业链路：下单 → Allocate → Run Batching → Pick Done → Pack Done → Create Load → Depart（Depart 时才真正扣减库存并写流水）。

## 第十七节 · 靛蓝主题 / 质检 QC / 盘点 / 扫码入口

**主题**：控制台改为靛蓝（`#4f46e5`）配色，页头由通栏绿条改为白底 + 左侧色条，标签页改为下划线式，侧栏选中改为左侧细亮条，与 EverOn 视觉区分。

**质检 QC**（Quality 菜单）
- 新表 `qc_records`、`defect_stock`
- `GET /api/wms/qc`、`GET /api/wms/defects`
- `POST /api/wms/qc`：按 ASN 逐行录 pass / fail，fail 部分自动从库存扣出并转入不良品库（跨库位会自动找有货的库位扣）
- `POST /api/wms/defects/<id>/restock`（重新入库）、`/scrap`（报废）
- ASN 抽屉里可直接点「QC Check」带出该 ASN 的收货行

**盘点 Stocktake**（Inventory 菜单）
- 新表 `stocktakes`、`stocktake_items`
- `GET|POST /api/wms/stocktakes`、`GET /api/wms/stocktakes/<id>`
- `POST /api/wms/stocktakes/<id>/count`（扫码/输 SKU + 实盘数）
- `POST .../submit`（提交复核）→ `.../approve`（差异落库，写 adjust 流水）→ `.../cancel`
- 盘点期间库位冻结：`move_stock` 会拦截该库位出入库（`loc_frozen`）

**扫码**
- 侧栏新增 Scan Station，点开在新标签进入 `/w` 工人作业页
- 扫码参数改为宽扁取景框 `qrbox` + `aspectRatio 1.777` + fps 8 + 连续对焦 + 自动 2× 变焦；相机层新增「手电 / 2×」按钮

## 第十八节 · 外贸仓属性 / 中英双语 / 盘点差异报表

**外贸字段（Trade fields）**
- 商品：HS 编码、申报品名（EN）、原产地、单件净重、单件体积（CBM），Item 抽屉里可直接维护
- 入库通知 ASN：柜号 Container、提单号 B/L、贸易方式（一般贸易 / 保税 / 转口 / 过境）、原产地、装运港
- 出库订单：目的国、贸易术语（FOB / CIF / CFR / EXW / DDP / DAP）、报关状态（待报关 / 已申报 / 已放行 / 查验扣留）
- 装车单：柜号、封条号、船名航次
- 质检单：检验方（自检 / 客检 / 商检）、AQL 2.5 抽检数（按 GB/T 2828.1 II 级自动算）、不合格品处理（返工 / 退供应商 / 让步接收 / 报废）
- 导出 CSV 同步带上以上字段

**中英双语**
- 右上角头像 → 语言 → 中文 / English，选择写入 localStorage，刷新后生效
- 全站文案走 EN→中文词典（菜单、标签页、表头、按钮、状态、抽屉字段、提示均覆盖）

**盘点差异报表 Variance Report**
- 盘点列表行 / 计数视图内点「Variance」进入
- 指标：已盘行数、差异行数、盘盈 / 盘亏、净差异、库存准确率
- 明细：System / Counted / Variance / Var %，每行可选差异原因（计数错误 / 上错库位 / 拣货错误 / 错发漏发 / 仓储损坏 / 海关扣留 / 原因不明）
- `GET /api/wms/stocktakes/<id>/variance`、`POST /api/wms/exports {kind:"variance", ref:<id>}`

**修复**
- ASN 整单收货改为按 `item_id` 匹配明细行，SKU 大小写或换版不再报 `asn_line_missing`
- 上架库位默认值从 `A-01-01`（不存在的库位）改为真实库位 `A-01`

## 第十九节 · 扫码看货（Scan & Lookup）/ 条码标签

**一句话**：扫衣服吊牌上的条码（或直接输 SKU / 条码数字），立即看到这件货是什么、谁的货、从哪来、这个款还有哪些颜色尺码、分别多少件，并且当场做出入库。

**条码从哪来**
- 每个 SKU 一个 EAN-13 条码；有厂商原码就用原码（如 `6901236346853`），没有就按 `690 + 序号` 自动生成并算校验位
- 迁移脚本 `migrate()` 启动时自动补齐空条码，已存在的不动

**接口**
- `GET /api/scan?code=<条码或SKU>` → 商品（名称 / SKU / 颜色 / 尺码 / 条码 / 货主公司 / 供应商 / 品牌 / 原产地 / HS 编码 / 申报品名 / 库位分布 / 在库总数）+ 同款 variants（每个颜色尺码的 SKU、条码、数量）+ 最近出入库流水；查不到返回 404 `not_found`
- `GET /ean/<sku>.svg` → 服务端用纯标准库画的 EAN-13 条码图（不依赖任何图片库），可直接贴标签打印
- ~~`GET /labels` 条码标签打印~~ —— 已移除：不自己打印标签，全部用工厂吊牌原码

**两个入口**
- 手机/扫码枪：`/w` 工人页，扫码或输入后出商品卡 → 货主/供应商区、库存分布、颜色×尺码矩阵（点任意格切到那个 SKU）、最近出入库、库位选择、加减数量、确认入库/出库
- 电脑：控制台左侧「扫码工作站 → 扫码看货」，输入条码回车即出同样的信息，右侧可直接调整数量与库位出入库；「条码标签」在新标签打开打印页

**为什么工人扫得动**
- 扫的是吊牌上真实存在的 EAN-13，不需要我们重新贴码；没码的货由 `/labels` 打一张贴上即可
- 相机取景框压扁到 16:9、fps 提到 8、开连续对焦，条码横放时命中率明显提高；光线暗可点手电

## 第二十节 · 吊牌条码直扫 / 库位自定义

**为什么改成扫吊牌原码**
- 实际仓库不会为了系统重新贴码，货进来吊牌上就已经有条码了（例如 `01887782250101`，ITF-14）
- 所以系统不再生成/打印标签，改成「一个 SKU 可以绑多条厂商吊牌码」：
  - 新表 `product_barcodes(product_id, barcode, source, note)`
  - 扫码时按 `SKU / 系统条码 / 厂商吊牌码` 三选一命中
  - 商品卡里可以直接加/删吊牌码（Vendor hangtag barcodes 区）
  - `GET|POST /api/wms/barcodes`、`POST /api/wms/barcodes/<id>`

**控制台也能扫码了**
- 扫码看货页新增「📷 开始扫码 Start Scan」按钮，点开就是摄像头（之前只有输入框，没有相机入口）
- 取景框按吊牌条码比例做成 **4:1 扁长条**，条码横着铺满框即可，不用方框对半天
- 弹层里还有：手电、用照片识别（选相册里拍的吊牌照也能解）、关闭

**自研 ITF 解码兜底（`static/scan1d.js`）**
- 现实问题：ZXing 对细长 ITF-14 吊牌码经常读不出来（静区太窄、宽窄比超范围就直接放弃），拿实拍吊牌照片测确实失败
- 做法：不做通用解码，专门针对一维码做「条码带检测 + 多阈值二值化 + 游程 ITF 解码」
  1. 逐行数黑白跳变，跳变多的连续行 = 条码所在带
  2. 带内多行做列平均，压掉反光/毛边
  3. 用 0.5/0.42/0.35/0.3/0.25 多档阈值分别二值化（浅灰底、反光照片靠低阈值才分得开）
  4. 游程解 ITF：从每个黑条位置都试一次，优先采信从真正起始符解出的完整码
- 相机打开时和 ZXing 并行跑（260ms 一轮），谁先认出来用谁；照片识别失败也会再走一遍它
- 实测：实拍吊牌照片 `01887782250101` 能解，合成 ITF、裁切图、整张吊牌照都通过

**库位可自定义**
- 库位页新增「＋ 新增库位」「⧉ 批量新增」，行内「编辑 / 删除」
- 库位码随便起：`A-01`、`C区-3架-2层`、`COLD-01` 都行；描述中文/英文都能填
- 批量新增：一行一个 `库位码,描述`，粘一批进去一次建完
- 改名会级联搬 `stock`、`movements`、`stocktake_items`、`qc_records`、`defect_stock` 里的旧库位码，历史不断
- 删除保护：库位里还有库存直接拦住（提示还剩多少件）；至少保留一个库位
- `GET|POST /api/wms/locations`、`POST /api/wms/locations/<code>`（`op=update|delete`）

## 第二十一节 · 怎么把系统发给别人看（不用给 GitHub 账号）

**方式 A：Codespaces 公开端口（两分钟，最快）**
1. Codespace 里先跑起来：`bash restart.sh reset`
2. 下方 **PORTS** 面板 → 找到 `8000` → 右键 → **Port Visibility → Public**
3. 复制 `https://<codespace名>-8000.app.github.dev`
4. 把「链接 + `admin / admin123`（或 `keeper / keeper123`）」发给对方

- 仓库可以保持私有，公开的只是这一个端口链接，别人点开就能用
- 缺点：Codespace 一停（默认 30 分钟无操作会休眠）链接就失效；挂着不动会吃免费额度，讲完记得 Stop

**方式 B：Render 免费部署（长期有效，推荐给同学慢慢试）**
仓库里已经有 `Dockerfile` 和 `render.yaml`，不用改代码：
1. 注册 https://render.com （邮箱就行，免费版不要信用卡）
2. New → **Blueprint** → 连接 GitHub → 选中 `cloud-wms`（可以只授权这一个私有仓库，不必把仓库公开）
3. Render 自动读 `render.yaml`，点 **Apply**，等 3–5 分钟
4. 拿到 `https://cloud-wms-xxxx.onrender.com`，这就是可以长期转发的链接
5. 把链接 + `admin / admin123` 发出去即可

- 免费版 15 分钟没人访问会休眠，第一次打开等 30 秒左右唤醒，之后正常
- 免费版没有持久磁盘，重新部署会重置成演示数据（对展示反而方便）
- 想保留数据：Render 加一个 Disk 挂到 `/app/data`（付费），`Dockerfile` 里的 `WMS_DB` 已经指向那里

**不建议**：把 GitHub 账号密码给对方、把仓库转公开再让对方跑（没必要，且会把代码暴露给全网）。

## 第二十二节 · PostgreSQL 模式（参赛 / 真实客户试用版）

### 为什么切 Postgres
SQLite 是「一个文件一把锁」，单机演示够用，但客户/评委真的多人同时点就会出现写入排队、甚至 `database is locked`。
Postgres 是真正的多用户数据库，也是云端（GCP / AWS / Render / Neon）标配，评委问「你这个能不能多仓多人同时用」时这是硬指标。

代码只加了一个方言适配层 `db.py`：**配了 `DATABASE_URL` 走 Postgres，没配就退回 SQLite**，本地零配置照样能跑。

### 本地起 Postgres（推荐 docker，一条命令）
```bash
docker compose up -d --build       # Postgres 16 + 应用一起起
# 打开 http://localhost:8000   admin/admin123
```
不想用 Docker，就用本机已装的 Postgres：
```bash
export DATABASE_URL="postgresql://wms:wms_dev_pw@127.0.0.1:5432/wms"
pip3 install "psycopg[binary]"
python3 app.py
```

### 环境变量
| 变量 | 作用 | 默认 |
|---|---|---|
| `DATABASE_URL` | Postgres 连接串；不填 = SQLite | 空 |
| `PG_POOL_SIZE` | 连接池大小 | 8 |
| `WMS_SESSION_TTL` | 登录有效期（秒），过期自动要求重登 | 43200（12 小时） |
| `WMS_DEBUG` | 设为 1 时 500 报错显示 SQL 明细（**生产必须不设**） | 空 |
| `PORT` | 监听端口 | 8000 |

### 重置成干净的演示数据
```bash
DATABASE_URL=... python3 reset_demo.py     # PG 模式：重建全部表 + 导入服装种子
python3 reset_demo.py                      # SQLite 模式：删库重建
```
账号固定 `admin/admin123`、`keeper/keeper123`。**给客户试用前跑一次这条，保证从头到尾都是干净数据。**

### 云端怎么选（结论先给）
| 方案 | 费用 | 适合 | 坑 |
|---|---|---|---|
| **GCP e2-micro**（推荐） | 永久免费额度 | 这台机器同时跑 App + Postgres，最接近「自己管服务器」的答辩叙事 | 免费区只有 us-central1 等少数区域，延迟 200ms 左右；要自己配防火墙规则和 systemd |
| AWS EC2 t4g.small / Lightsail | 免费层 12 个月后开始收费 | 想写「AWS 部署」进报告 | 免费期一过每月约 5–10 美元；安全组、密钥对配置更啰嗦 |
| Render + Neon（托管 PG） | 都免费 | 最快给同学一个链接，不用管服务器 | Render 免费实例 15 分钟休眠；Neon 免费库会休眠，首次连接慢几秒 |
| 纯 Render（SQLite） | 免费 | 只看界面 | 重部署数据全丢，不能给客户「真的用」 |

**结论：参赛/客户试用用 GCP e2-micro + 本机 Postgres，最省钱、最能讲清「云部署」这件事；只想发个链接给同学看就用 Render + Neon。**

### 上云后自检清单（照做 5 分钟）
1. `curl https://你的域名/api/wms/locations` 未登录应返回 401（不是 500）
2. 用 `admin` 登录 → 首页 KPI 有数 → 商品页 40 个 SKU 在
3. 建一张测试订单 → 配货 → 拣货 → 打包 → 装车 → 发运，库存准确减少
4. 出库数量填大数，应提示「库存不足」且库存**没变**（整单回滚）
5. `WMS_DEBUG` 确认没设；确认数据库密码不是 `wms_dev_pw`
6. 备份：`pg_dump` 一条 cron，别把客户数据只放在一台机器上

## 第二十三节 · 打印中心 / 财务只读账号 / 月度结算

### 1. 打印（五张纸 + 入库标签）
所有单据都是「服务端生成 HTML + `@media print` CSS」，浏览器 **Ctrl+P** 直接出纸，不装 PDF 库、不依赖标签机。
地址带 `&auto=1` 打开即弹打印对话框（仓库用）。

| 打印物 | 地址 | 页面入口 | 纸张 |
|---|---|---|---|
| 商品标签 | `/print/label?skus=SKU1,SKU2&copies=2` | 基础数据 › 商品 → 勾选「打印标签」 | A4 不干胶 3×N |
| 库位标签 | `/print/location?all=1` 或 `?codes=A-01,B-01` | 基础数据 › 库位 → 行内「打印」/「打印全部库位标签」 | A4 不干胶 2×N |
| 拣货单 | `/print/picklist?batch=1` | 出库 › 波次 → 勾选「打印拣货单」或行内「打印」 | A4 |
| 装车单 | `/print/load?id=1` | 出库 › 装车发运 → 行内「打印」 | A4 |
| 装箱单 | `/print/packing?order=SO-0001` | 出库 › 订单 → 行内「打印」 | A4 |
| 入库标签 | `/print/asnlabel?ids=1` | 入库 › ASN → 勾选「打印入库标签」 | A4 不干胶 3×N |

- 拣货单**按库位排序**（A-01 → A-02 → B-01），带勾选框和签名栏
- 标签上的码只放 ID（SKU / 库位码），信息回系统查：扫一下就知道在哪个位、属于谁、还剩多少
- 装箱单优先用「外箱清单」箱规拆箱，没箱规的 SKU 按每行一箱列，净重/CBM 按商品主数据累加
- 打印地址要登录才开，未登录返回 401 页面

### 2. 财务只读账号 `finance / finance123`
- 后端在 `route_post` 最前面统一拦：除「改自己密码 / 退出登录 / 导出」外，**任何 POST 一律拒绝**（新增写接口也不用再逐个补判断）
- 前端：菜单只留 首页 / 商品 / 库位 / ASN / 订单 / 装车发运 / 库存查询 / 库存流水 / 退货 / 导出任务 / 月度结算 / 操作日志；勾选框、新建按钮、kebab 菜单全部隐藏
- 三个账号：`admin/admin123`（全部）、`keeper/keeper123`（出入库作业）、`finance/finance123`（只看+导出）

### 3. 月度结算（零金额）
菜单：系统数 › 月度结算，接口 `GET /api/wms/settlement?month=2026-12`。

- 每个货主一行：SKU 数、期末在库件数、期末体积 CBM、期末净重、**日均在库**、快照天数、入库件数/单数、出库件数/单数
- **不含任何金额字段**，费率由财务自己乘；导出 CSV 走「导出结算数据 CSV」
- 日均在库依赖每日快照：系统每次启动 + 打开结算页都会写入当天快照（`stock_snapshots` 表，同一天覆盖），所以跑得越久越准；新库只有 1 天快照时日均=当天在库

### 4. 分配策略：真 FIFO
出库不再「哪个库位货多先扣哪个」，改成**按该库位最早一次入库时间先进先出**（`FIFO_SQL`）。
订单池页面原来那个 `Allocation Rule: FIFO/FEFO` 下拉是假开关（后端没读），已删掉；`Batch Limit · Orders/CBM` 两栏现在真的会截断超限订单，剩下的留到下一波。

## 第二十四节 · 增值服务工单 / 订单加急

### 1. 增值服务工单（VAS）
中转仓默认不开箱，只有客户要求时才拆箱做增值作业。系统把这类作业做成独立工单，不再是群聊里一句话。

- 五种服务：`retag` 换吊牌 / `repack` 换包装 / `relabel` 重贴箱唛 / `inspect` 开箱查验 / `defect` 不良品处理
- 作业对象：`carton` 箱号 / `tray` 托盘号 / `sku` / `order`，可再绑 SKU 与数量
- 生命周期：`pending → working（认领）→ done`，取消只能管理员做
- 入口：后台 Outbound › Value-Added；手机 `/w` 顶部第三个标签「增值」
- 现场流程：手机认领 → 换吊牌/换包装 → 完成时填结果、不良数量、不良类型、完工库位
- **不良联动**：完成时填了不良数量且工单（或现场补填）有 SKU，自动写入 `defect_stock`，源单号=`VAS-xxxx`，在 Quality › Defect Stock 能看到
- 打印：`/print/vas?id=` 出 A4 增值作业单（工单号 / 服务 / 对象 / 作业指示 / 分服务步骤勾选表 / 结果登记 / 签名）

接口：
```
GET  /api/wms/vas?status=pending|working|done|open
GET  /api/wms/vas/<id>
POST /api/wms/vas                    {service_type, order_no?, target_type, target_ref, sku?, qty?, priority?, note?}
POST /api/wms/vas/<id>/claim
POST /api/wms/vas/<id>/done          {result_note, defect_qty, defect_type, location, sku?}
POST /api/wms/vas/<id>/cancel        （仅 admin）
```

### 2. 订单加急
- `orders.priority`：`normal / urgent / critical` 三档，默认 normal
- 标记入口：订单行 ⋮ 菜单「Mark urgent / Mark critical / Clear priority」，或建工单时直接选优先级（会自动把关联订单一起标急）
- 视觉：订单列表、订单池整行高亮（加急浅橙、特急浅红 + 左侧色条），首页顶部多一枚「⚡ N urgent open」徽标
- 排序：订单列表、订单池都按 特急 → 加急 → 普通 排前，紧急单先被组波
- 波次继承：组波时若没手动选 Priority，波次自动继承所选订单里最高那一档
- 边界：加急只改排序和高亮，**不会强行打断正在做的大单**，是否抽人由主管决定

接口：`POST /api/wms/orders/<id>/priority {priority}`

---

## 第二十五节 · V3「办公室版」：矩阵录单 / 分批发运 / 批次一口价

> 这一版把系统从"仓库现场逐件扫码"改成"办公室一次录一整柜"。仓库工人不再登录任何东西，所有操作由办公室的人完成；也不做客户自助登录。

### 0. 一句话口径
- **一件件的活交给矩阵**：一张单子按「款 × 颜色 × 尺码」填数量，几秒录完一柜，不再一件一条。
- **入库单建单即入库**：不再走"先建 ASN → 再收货 → 再上架"三步，办公室填完就等于货已经在库位上。
- **出库单不拦人**：库存不够、系统里没这个款、客户写法对不上，统统可以先建单，缺的部分自动挂「未发」，绝不允许因为"货不全"就建不出单。
- **计费按批次一口价**：一批货收多少钱，入库时手填一次（USD），跟件数、货值、压多久都无关；这批全部出清那天算服务结束，写清零日。
- **日期必须看得见**：到货日、下单日、客户要求交期、发运日、清零日，全部落库并在列表/详情/打印上显示。

### 1. 数据层新增
| 表 / 字段 | 作用 |
|---|---|
| `shipments` / `shipment_items` | 发运单（一次装车一张），可跨多张出库单、可只发一部分 |
| `product_aliases` | 客户表里的写法 → 我方 SKU 的别名记忆（客户写 `item` 也认得出） |
| `import_profiles` | 每个客户记一套 Excel 表头对应关系，下次粘贴自动套用 |
| `asns.arrived_date` | 到货日（计费起点） |
| `asns.charge_usd` / `charge_note` / `charge_closed_at` | 批次一次性总价 / 费用备注 / 清零时间 |
| `asns.voided_at` / `void_reason` | 撤销入库（红冲） |
| `asn_items.location` / `remark` / `diff_type` / `diff_note` / `line_status` / `want_color` / `want_size` | 行级库位、行备注、三类差异、三态处理（入账 / 待客户确认 / 拒收）、客户原本要的色码 |
| `orders.due_date` / `ship_date` / `voided_at` | 客户要求交期、首次发运日、作废 |
| `order_items.remark` / `raw_text` / `short_reason` / `line_status` / `want_color` / `want_size` | 行备注、客户原文、缺口原因、行状态、客户要的色码 |

### 2. 入库（入库单 = 一张收柜单，建完货就在库里）
1. 选客户、**到货日**、默认库位、柜号、B/L、贸易方式；
2. 填 **这批货仓储费（USD）** 与费用备注（一口价，之后不按天算）；
3. 选款号（`SPU-1001` 这种款号直接查）→ **按颜色 × 尺码矩阵填数字** → 加入明细；
4. 明细里逐行可改：差异类型（正常 / 短装 / 破箱 / 货不对版）、行级库位、处理（入账 / 待客户确认 / 拒收）、行备注；
5. 点「建单并入库」——只有"入账"的行会真正加库存，"待客户确认"的行挂着不占库存。

- 三类差异：`short` 短装、`damaged` 破箱、`mismatch` 货不对版（客户订 Red M 来货黑 S 就记这里，`want_color/want_size` 存客户原本要的）。
- 待确认行后来客户点头了：详情里点「放行」选库位即入账；不认就点「拒收」。
- 撤销入库：详情底部「撤销入库」= 把已入账的数量从库存冲回，批次标作废，不删数据。
- 打印：上架单（给仓里照着上架，只列入账行）、入库标签。

### 3. 出库（零校验建单）
- 建单方式有两种：**矩阵录入**（同入库）、**粘贴导入**（客户 Excel 直接贴）。
- 粘贴导入三步：贴 → 认列（表头写 `Item` 也认，会按整列内容猜，猜错能手改，还能"记住这个客户的表头"）→ 核对结果（🟢精准 / 🟡模糊需你选 / 🔴系统里没有）。
- 系统里没有的款：**不拦单**，保留客户原文当"缺口行"，整行计入未发，并自动写备注「客户要的色码系统里没有，待建档后再发」。
- 每行状态：`ok` 可发 / `short` 不够 / `empty` 无货 / `done` 已发完 / `unmatched` 系统里没有。
- 客户要求交期会跟今天比，超期在列表和首页**标红**。
- 作废：红冲，不动历史。
- 打印：出库单（订购 / 已发 / 未发三列 + 签字栏）。

### 4. 发运（一次装车一张发运单）
- 一张发运单可以只发出库单的一部分：`未发` 与 `在库` 都摆在行上，本次发多少自己填；默认按"未发但不超过在库"预填。
- 可以一单装多张出库单，明细**按订单分行、不汇总**（怕乱）。
- 运输信息：运输方式（海运 / 空运 / 陆运 / 快递 / 铁路）、承运商、主运单号 B/L 或 AWB、柜号、封条、船名航次、航班号、车牌 / 司机、目的地、发运日、备注。
- 状态：`draft` 草稿（不扣库存）→ 点「确认发运」才真扣库存、并回填出库单的已发数 / 首次发运日 → `confirmed`。草稿可取消。
- 库存不够只记缺口（写入 `short_reason`），不会整单回滚；一件都没发出去才报错。
- 打印：发运单（装车发运单，按订单分行 + 核对勾选栏 + 四方签字）。

### 5. 仓储费结算（批次一口价）
- 口径写在页面底部，也写在这里：起点 = 到货日，**没有免租期**；金额 = 入库时手填的那一个数；终点 = 这一批**全部出清**那天（留一件都不算结束）；出账时点 = 清零所在月。
- 页面两块：**本月应收**（本月清零的批次）+ **在库未结 · 预告**（还没清完，不计入本月应收，避免重复收）。
- 空批次（没实物也没填金额）不进表，避免一堆 0 行。
- 导出：CSV（批次 / 客户 / 到货 / 清零 / 停留天 / 入账件数 / 余量 / 仓储费 USD / 状态 / 备注）。
- 全系统只出现"仓储费"这一种钱，没有货值、税率、发票、应收应付。

### 6. 打印与扫码
| 路由 | 单据 |
|---|---|
| `/print/order?id=/no=` | 出库单 |
| `/print/shipment?id=/no=` | 装车发运单 |
| `/print/putaway?id=/no=` | 上架单 |
| `/print/asnlabel?id=` | 入库标签 |
| `/print/vas?id=` | 增值作业单 |
| `/print/labels` `/print/locations` `/print/pick` `/print/packing` `/print/load` | 商品标签 / 库位标签 / 拣货单 / 装箱单 / 装车单（旧版保留） |

扫码统一入口 `/api/scan`：`SO-xxxx` → 出库单、`T` + 数字 → 出库单、`ASN-xxxx` → 入库单、`SHP-xxxx` → 发运单、`VAS-xxxx` → 增值工单、库位码（`A-01`）→ 库位；认不出就当 SKU / 条码查货。

### 7. 账号与权限
| 账号 | 角色 | 能做什么 |
|---|---|---|
| `admin / admin123` | admin | 全部 |
| `finance / finance123` | finance | 只读 + 导出。所有 POST 在后端入口统一拦截，前端也不渲染任何写入按钮（新建 / 撤销 / 发运 / 确认发运 / 作废都看不到） |
| `keeper / keeper123` | operator | 权限同 admin，仅作演示保留 |

手机端 `/w` 已下线：这一版口径是"工人不碰系统"，进去会看到一页说明 + 回后台的按钮。

### 8. 演示数据（`reset_demo.py` 跑完就有）
- 2 个货主、4 个款、40 个 SKU、531 件在库；
- `ASN-0001` North Peak：4 天前到货，一次性总价 **1,200 USD**，3 行已入账 + 1 行「客户订 Red / M，来货 Black / M」待客户确认；
- `ASN-0002` Harbour Kids：今天到货，**480 USD**，2 行已入账 + 1 行破箱少 3 件；
- `SO-0001` North Peak：待发运，2 行有货 + 1 行系统里没有（缺口行 `NP-9999 / Red / M`），要求交期 +5 天，标 Urgent；
- 5 张增值工单（换吊牌 / 换包装 / 开箱查验，含 1 张特急）。

### 9. 自测
```bash
export DATABASE_URL="postgresql://wms:密码@127.0.0.1:5432/wms"
python3 reset_demo.py && python3 app.py
python3 smoke_v3.py        # 端到端：矩阵入库 → 待确认放行 → 零校验建单 → 分批发运 → 批次清零 → 结算 → 四张打印 → 财务只读
```
期望输出最后一行 `全部通过 ✅`。

> 说明：`smoke_v3.py` 用的是演示库里**没有**用过的款号，这样 FIFO 不会先把历史批次的货吃掉，断言才稳定。
