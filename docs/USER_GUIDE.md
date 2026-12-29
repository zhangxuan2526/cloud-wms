# CloudWMS — User Guide (V3 Office Edition & V4 Fulfillment)

**Audience:** Office operators, supervisors, finance, and administrators of the apparel 3PL / transload warehouse.
**Scope:** Receiving, putaway, outbound order processing, fulfillment, shipping, value-added services, storage billing, and reporting.
**Language:** This guide is written primarily in English; each chapter closes with a **中文对照 / Chinese reference** section. User-facing text in the product is American English; in English mode no Chinese text appears on screen.

> This document describes the functions and workflows available in the current V3 office release and the V4 fulfillment layer (Supplier Cartons, Fulfillment, V4 Reports). Menu names, field names, and button labels follow the on-screen interface. Where a label differs between languages, the English label is shown.

---

## 1. Overview

### 1.1 What the system does

CloudWMS runs the daily paperwork for an apparel foreign-trade transload warehouse: cargo arrives against a supplier Invoice and Packing List, is received and put away into locations, and later ships against a customer order. Every document — inbound order, lot, carton, outbound order, allocation, shipment, value-added work order, storage fee, and export — is recorded in the system, and stock is updated with it. No parallel spreadsheet is required.

The workflow covered by the system starts at **container receipt**. A customer email stating "the goods have shipped" does not trigger any action in the system.

### 1.2 Who uses it

The release is an **office desktop** application. It is operated by office staff who enter and check documents; there is no warehouse-floor mobile scan station and no customer self-service portal in this release.

### 1.3 Accounts and roles

| Role | Capabilities |
| --- | --- |
| **Admin** | Full access: master data, inbound, outbound, fulfillment, settlement, exports, user management, audit log, recycle bin. |
| **Operator** | Day-to-day receiving, order entry, allocation, picking, shipping, and value-added work orders. |
| **Finance** | Read-only: can view documents and export data; cannot edit documents or move stock. All write actions are blocked on the server side. |

Demo accounts are documented in the deployment notes for trial use.

### 1.4 Company entities (who is who)

Three names appear in the business data. They must not be mixed up when filling in documents.

| Name | Position | Where it appears |
| --- | --- | --- |
| **FAMOUS TARGET** | **Warehouse Operator** — the 3PL company running this WMS. | Document headers and footers only. It is never created or selected as a customer, bill-to, or inventory owner. |
| **STITCH FUSION APPAREL GROUP** | The **3PL inventory owner / customer (bill-to)**. | Customer field on inbound and outbound orders. |
| **CATO CORPORATION** | The **Mark-For consignee (ship-to)** for the orders. | Stored separately on the order as the receiving party; it is not the bill-to customer. |

### 1.5 Language, units, and time zone

- **Language:** Interface, documents, and exports can be switched between English and Chinese. English uses American spelling and uppercase table headers.
- **Units:** Cartons, inches (in), pounds (lbs), CBM (cubic meters). The Supplier Cartons register records carton weights in kilograms and dimensions in centimeters.
- **Time zone:** Document times, stock movements, and export files are recorded in Los Angeles time (PT); the header shows PT.
- **Data retention:** Documents and stock movements are retained for 3–5 years; there is no automatic purge within that period.

### 中文对照 / Chinese reference

- **系统定位**：面向服装外贸中转仓的办公端仓储管理系统，覆盖收货、上架、出库处理、履约、发运、增值服务、仓储费结算与报表；单据与库存同步更新，无需另记表格。流程从收柜开始，客户"货已发"的邮件不触发任何系统动作。
- **使用范围**：本版本为办公室桌面端，供办公室人员录单与复核；本版本不包含仓库现场移动端扫码站，也不提供客户自助门户。
- **账号角色**：管理员全权限；操作员负责日常收货、录单、分配、拣货、发运与增值工单；财务只读，可查看与导出，不能改单或动库存，服务端会拦截所有写操作。
- **公司主体**：FAMOUS TARGET 为仓库运营方，仅出现在单据抬头/页脚，绝不能选作客户；STITCH FUSION APPAREL GROUP 为 3PL 货主/账单客户；CATO CORPORATION 仅为 Mark-For 收货方（ship-to），单独记录在订单上。
- **语言与单位**：界面、单据、导出可切换中英文；英文为美式拼写、表头大写。单位为箱、英寸、磅、CBM；供应商箱号登记中的重量用公斤、尺寸用厘米。业务时区为洛杉矶时间（PT）。单据与流水留存 3–5 年，期内不自动清理。

---

## 2. Modules

The sidebar groups functions as follows. The V4 layer adds three pages that appear inside the Inbound, Outbound, and Inventory groups.

| Group | Module | Function |
| --- | --- | --- |
| **Master Data** | Customers | 3PL owners / bill-to customers; contact, address, default receiving site. |
| **Master Data** | Suppliers | Vendor profiles; supplier name, contact, and lot-level information. |
| **Master Data** | Items | Style (SPU) and its SKU matrix (style × color × size); carton specs, weights, dimensions. |
| **Master Data** | Locations | Storage locations; codes are required, editable, and renamable; historical documents keep their record. |
| **Inbound** | Inbound Orders | Receive against a supplier Invoice; enter actual cartons, weight, dimensions, volume, and actual pallets; post received quantities and record discrepancies. |
| **Inbound** | Lots | One lot per customer Invoice; a lot groups the stock received on that Invoice. |
| **Inbound** | **Supplier Cartons (V4)** | Carton master register with carton lines; globally unique supplier box number; carton types and split operations. |
| **Inventory** | Inventory Query | On-hand quantity by style × location, with supplier and date filters. |
| **Inventory** | Stock by Lot | On-hand quantity grouped by lot, supplier, and arrival date. |
| **Inventory** | Stock Transfer | Move whole or partial quantities between locations; lot ownership does not change. |
| **Inventory** | Inventory Log | Full movement history by SKU; one outbound and one inbound movement are written per transfer. |
| **Inventory** | Stocktake | Counting tasks, variance review, and approval; frozen locations cannot be moved during a count. |
| **Inventory** | QC Check | Quality inspection records and dispositions. |
| **Inventory** | Defect Stock | Defective goods held apart from good stock; source document, type, status, restock or scrap disposition. |
| **Inventory** | **V4 Reports** | Six operational reports with custom date range and CSV export. |
| **Outbound** | Outbound Orders | Customer orders built from an order file or entered on the color × size matrix; shortage lines do not block the order. |
| **Outbound** | **Fulfillment (V4)** | Order header, allocation against cartons/lots, picking, partial shipment, shortage recording, and order-level value-added services. Each departure creates a shipment record; an order can ship in several shipments, and a confirmed shipment deducts stock. |
| **Value-Added** | Work Orders | Re-tag, re-pack, relabel, open-box inspection, defect handling; attached to a carton, pallet, SKU, or order. |
| **Settlement** | Storage Settlement | Per-batch storage fee in USD; receivable tracking and open-batch forecast. |
| **Settlement** | Export History | Generated files for all data types; CSV or Excel, detail or summary, selected columns and date range; background generation and re-download. |
| **System** | Users | Account creation and role assignment (admin only). |
| **System** | Audit Log | Every change with operator, entity, and time. |
| **System** | Recycle Bin | Deleted customers and locations can be restored; historical documents and stock records are unaffected. |
| **System** | Scan Lookup | Enter or scan a barcode / SKU / location code to look up the record. |
| **Help** | Operations Manual | In-product copy of the workflow guide, printable. |

### 中文对照 / Chinese reference

- **主数据**：客户（3PL 货主/账单客户）、供应商、商品（款 SPU 与款×色×码 SKU 矩阵、箱规重量尺寸）、库位（必填、可改、可改名，历史单据不受影响）。
- **入库**：入库单（按供应商 Invoice 收货，录入实收箱数、重量、尺寸、体积、实际板数，差异留痕）、来货批次（一张 Invoice 一个批次）、供应商箱号（V4 箱号主表与箱内明细，全局唯一箱号，支持拆箱）。
- **库存**：库存查询（按款×库位，可按供应商、日期筛选）、批次库存、移库（整批或部分，不改批次归属）、库存流水、盘点（冻结库位不可移库）、质检登记、不良品库存（来源、类型、状态、良品回库/报废）、V4 报表（六张，可按日期范围导出 CSV）。
- **出库**：出库单（可由订单文件粘贴导入或矩阵录入，缺料行不阻塞建单）、履约（V4：订单抬头、按箱号/批次分配、拣货、分批发运、短装登记、订单级增值服务；每票货一次发运生成一条发运记录，订单可分批发运，确认后扣库存）。
- **增值服务**：工单（换吊牌、换包装、重贴标、开箱查验、不良处理），可挂在箱、板、SKU 或订单上。
- **结算**：仓储费按批次一次性预收（USD）；导出记录（各数据类型，CSV/Excel，明细/汇总，可选列与日期范围，后台生成后可重新下载）。
- **系统**：用户（仅管理员可建账号与分配角色）、操作日志、回收站（删除的客户与库位可恢复）、扫码查询；帮助菜单内有可打印的操作手册。

---

## 3. End-to-End Flow

A cargo lot moves through the following sequence. Non-adjacent steps can be performed by different people.

1. **Set up master data.** Create the customer and the style before the first order; later documents select them from the dropdowns. Add locations as needed.
2. **Receive the cargo.** Create an inbound order against the supplier Invoice, select customer and supplier, enter invoice number, container, B/L, and arrival date. Enter the actual received cartons, carton dimensions (in), gross weight (lbs), CBM, and actual pallets. Fill the color × size matrix with received quantities, or paste the customer Excel file. Submit to post stock and create the lot.
3. **Put away.** Print the putaway list, place goods style by style, and record the actual location on each inbound line.
4. **Build the outbound order.** Create the outbound order for the customer; enter customer reference, due date, destination, ship-to address, contact, phone, and priority. Load styles and enter quantities on the matrix, or paste the order Excel file. Shipping quantities (cartons, weight, dimensions, volume, pallets) are recorded on the order and printed on the Pick Ticket.
5. **Value-added work, if required.** Open a work order (or add an order-level VAS service in Fulfillment) before picking: re-tag, re-pack, add/remove hang tag or hanger, relabel, inspect. Complete the ticket when the work is done.
6. **Fulfill and ship.** In Fulfillment, allocate stock to order lines (manually or Auto Allocate FIFO), pick the allocations, then ship. Partial shipment is allowed; anything not shipped stays on the original order and can be shipped again (reissue). Short shipments are recorded without closing the line.
7. **Bill.** The storage fee for the batch is entered at receiving; once the batch is fully cleared, the fee becomes receivable. Reconcile it in Settlement and export the required records.

### Stock posting points

- **Stock enters available inventory** when an inbound line is posted as received. Lines pending customer confirmation or rejected do not consume available stock.
- **Stock leaves available inventory** when a shipment is confirmed. Cancelling a shipment does not roll back confirmed stock; it is processed as an actual return.
- **Lots are chosen manually at fulfillment.** The system does not borrow from another lot when the designated lot is short; the line is flagged short and remains open.

### 中文对照 / Chinese reference

1. **建档**：先建客户与款号，后续建单直接选择；按需补库位。
2. **收货**：按供应商 Invoice 建入库单，选择客户与供应商，填写发票号、柜号、B/L、到货日；录入实收箱数、外箱尺寸（英寸）、毛重（磅）、CBM、实际板数；按颜色×尺码矩阵填实收数量，或粘贴客户 Excel；提交后库存入账并生成批次。
3. **上架**：打印上架单，按款上架，回到入库单行上记录实际库位。
4. **建出库单**：填写客户参考、交期、目的地、收货地址、联系人、电话、优先级；矩阵录入数量或粘贴订单 Excel；箱数、重量、尺寸、体积、板数记录在订单上并打印在拣货单上。
5. **增值作业**：拣货前开工单或在履约中添加订单级增值服务（换吊牌、换包装、加/取吊牌或衣架、重贴标、查验），完工后工单置为完成。
6. **履约发运**：按订单行分配库存（手动或 FIFO 自动分配）→ 拣货 → 发运；支持分批发运，未发数量保留在原订单可补发；短装登记后订单行不关闭。
7. **结算**：批次仓储费在收货时录入；批次全部出清后转为应收，在结算中核对并导出所需记录。

**入账时点**：入库行按实收入账后进入可用库存；待确认/已拒收行不占用库存。发运确认后扣减库存；取消发运不回滚已确认库存，按实际退货处理。履约时批次人工指定，指定批次不足时不自动借用其他批次，该行标记短装并保持开放。

---

## 4. Operations

### 4.1 Master Data

#### 4.1.1 Customers

1. Open **Master Data → Customers**.
2. Click **New** to create a customer.
3. Enter the customer name, contact, address, and default receiving site. Keep the name exactly as it appears on the customer documents; import matching is more accurate when names agree.
4. Save. The customer appears in the dropdowns and search boxes when building documents.

> **Entity reminder:** The 3PL inventory owner / bill-to customer in the current data is **STITCH FUSION APPAREL GROUP**. **FAMOUS TARGET** (warehouse operator) must never be entered as a customer. **CATO CORPORATION** is the Mark-For ship-to on the order, not a customer record.

#### 4.1.2 Suppliers

1. Open **Master Data → Suppliers**.
2. Create or open a supplier profile; record the supplier name and contact information.
3. A lot is tied to the supplier Invoice it arrived on; supplier records are selected on inbound orders and shown alongside lot and carton information in stock and fulfillment views.

#### 4.1.3 Items (style and SKU matrix)

1. Open **Master Data → Items** and click **New Style**.
2. Enter the style code and style name.
3. Enter colors and sizes in the same window as comma-separated lists, for example `Black, White` and `S, M, L, XL`. Saving builds the color × size matrix (one SKU per style × color × size combination).
4. On the SKU / style record, maintain carton specs used by the system's volume and pallet calculations: carton count, units per carton, carton L/W/H, net and gross weight. Color names are kept exactly as entered; the system does not guess colors.

#### 4.1.4 Locations

1. Open **Master Data → Locations**.
2. Add a location with its code and description; renaming a location does not break historical documents.
3. Locations are required on inbound and outbound lines and can be changed when the actual putaway location differs from the planned one.
4. Location labels print the location code and a QR code only; scanning it shows what is stored there.

### 4.2 Inbound

#### 4.2.1 Create an inbound order

1. Open **Inbound → Inbound Orders** and click **New Inbound Order**.
2. Select the customer and supplier; enter the invoice number, container, B/L, and arrival date. The lot number defaults to the invoice number and can be changed.
3. In the **Received cargo** area, enter actual values:
   - Received cartons
   - Carton L / W / H (inches)
   - Gross weight (lbs)
   - Volume (CBM)
   - Actual pallets
4. Type a style code and click **Load Style**, then enter received quantities in the matrix by color × size. Alternatively, use **Paste Import** to bring in the customer Excel file; the system matches on style, color, and size.
5. Review the lines and the confirmation page, then submit to post stock and create the lot.

Volume is calculated from cartons × carton dimensions, and the suggested pallet count is estimated for a 48 × 40 inch pallet at the loading height used by the order. Both are marked as reference values and can be overtyped with the actual figures. Pallets are consolidated by style.

#### 4.2.2 Receive and record discrepancies

The discrepancy rule used by the system:

- **Post at actual received quantity and keep a trace.** Whatever was counted posts; the difference is recorded as short shipment, overage, broken carton, wrong color, or wrong size, together with a note. The system never inflates stock to match the paper document.
- Discrepancy types are not broken into extra categories; the note carries the detail.
- **Do not** post by the document quantity first and adjust later.

#### 4.2.3 Release or reject pending lines

Inbound lines carry one of three receiving states:

| State | Stock treatment |
| --- | --- |
| **Received / Posted** | Enters available stock immediately. |
| **Pending Customer Confirmation** | Recorded for trace, but cannot be used, allocated, or picked. Stock posts when the customer confirms and the line is released on the inbound order. |
| **Rejected** | Closed without consuming available stock. |

On the inbound order, open a pending line to release it (post the received quantity) or reject it (close the difference).

#### 4.2.4 Lots and stock by lot; opening balance

- **Inbound → Lots** lists every lot created from an Invoice, with supplier, arrival date, and on-hand quantity. One Invoice = one lot.
- **Inventory → Stock by Lot** shows on-hand quantity grouped by lot and supplier, including stock received in the past year that has not shipped yet.
- **Opening balance import:** On the opening balance entry, select the customer and default location, then paste lines in the format `style, lot number, location, quantity`. Rows without a valid quantity are skipped.

### 4.3 Supplier Cartons (V4)

**Inbound → Supplier Cartons** maintains the carton master and its lines.

**List view**

- Filters: **Box / Barcode** (supplier box number or barcode), **Supplier**, **Carton Type**, **Status** (`OPEN`, `CLOSED`, `SHIPPED`). Use **Search** to apply, **Clear** to reset.
- Columns: Supplier Box No., Type, Supplier, Lot, ASN, Qty, Shipped, Remaining, Location, Pallet, Status, Actions.
- Actions: **View** opens the carton detail; **Split** opens the split dialog.

**Register a carton**

1. Click **+ Register Carton**.
2. Fill the header: **Supplier Box No.*** (globally unique), **Carton Type**, **Supplier**, **Lot ID** (optional), **ASN ID** (optional), **Pallet No.**, Gross Weight (kg), Net Weight (kg), L / W / H (cm), Volume (CBM).
3. Add carton lines with **+ Add Line**: SKU, Color, Size, Qty, Units/Ctn, Location. Mixed styles, colors, and sizes are allowed in one carton.
4. Save as **Register Carton**.

**Carton types**

| Type | Meaning |
| --- | --- |
| **Full Carton** | One style/color/size, full packed carton. |
| **Original Carton** | Original supplier carton kept as-is. |
| **Split Carton** | A carton opened and partially shipped; the original box number and remaining quantity are retained. |
| **Loose** | Loose pieces without a packed carton. |
| **Mixed Carton** | Several styles, colors, or sizes in one carton. |

**Split a carton:** In the carton detail or from the list, click **Split**, enter the quantities to split off. The split record keeps the original box number; the remaining quantity stays against the original carton.

### 4.4 Outbound Orders

1. Open **Outbound → Outbound Orders** and click **New Outbound Order**.
2. Select the customer; enter customer reference, due date, destination, ship-to address, contact, and phone. Set priority to urgent or critical when the order must go first.
3. Load styles and enter quantities in the color × size matrix, or paste the customer Excel file.
4. In **Shipping quantities**, enter cartons, gross weight (lbs), and carton L/W/H (in). Volume is calculated from cartons × dimensions; pallets are estimated for a 48 × 40 inch pallet at a loading height of 80 inches (64 inches optional) and can be edited.
5. Review the lines and save the outbound order.

Creating an order does not validate stock: an order can be built even when stock is short. Lines short of stock are flagged as shortages and do not block the order. The ship-to address is saved as a snapshot, so later edits to the customer record do not change historical documents.

### 4.5 Order Fulfillment (V4)

**Outbound → Fulfillment** processes existing outbound orders from allocation through shipping.

#### 4.5.1 Order list and filters

- Filters: **Search** (order / PO / PT# / container), **Status** (fulfillment status), **PO No.**, **PT#**, **Container**, **Open only** (Yes / No). Use **Search** to apply, **Clear** to reset.
- Columns: Order, Customer, PO, PT#, Container, CONTROL#, Status, Ordered, Shipped, Remaining, Short, Actions.
- Click **Open** to open the fulfillment drawer for the order.

#### 4.5.2 Order header

The drawer shows KPIs: **Ordered, Allocated, Picked, Shipped, Remaining, Short**.

Under **Order Header**, maintain: **PO No.**, **PT#** (customer-provided, editable), **Container No.**, **CONTROL# (owner)**, **Ship Date**, **Carrier**, and **Remark**. Click **Save Header** to persist changes.

The header supports cross-supplier and cross-lot processing: a single order can draw stock from multiple suppliers and multiple lots.

#### 4.5.3 Allocation

- **Auto Allocate (FIFO):** Allocates available stock by first-in-first-out across matching cartons/lots.
- Line-level **Allocate:** Open the order line, review the availability table (Box, Supplier, Lot, Location, On Hand, Allocated, Available), and enter the allocate quantity per carton line, then **Allocate Selected**.
- Allocation rows show: Line, Box, Lot, Supplier, Location, Qty, Status, and the pick checkbox.

#### 4.5.4 Picking

- **Pick Selected:** Marks the checked allocations as picked.
- **Pick All Allocated:** Marks all allocated allocations as picked.

#### 4.5.5 Shipment (partial shipment and reissue)

- Under **Shipment**, enter **Shipment ID** (optional, to reuse an existing shipment number), **Ship Date**, and **Carrier**.
- Picked allocations are listed with Picked Qty and a **Ship Qty** entry per allocation.
- **Ship All Picked** ships every picked allocation; **Ship Entered Quantities** ships only the quantities entered in the table.
- Partial shipment is supported. Anything not shipped stays on the original order and can be allocated and shipped again (reissue).

#### 4.5.6 Shortage recording

- On a line with remaining quantity, click **Short**.
- Enter **Short Quantity** and **Reason** (for example, supplier short pack, damaged carton), then **Record Shortage**.
- Recording a shortage does **not** close the line. The remaining quantity stays open and can be allocated and shipped later.

#### 4.5.7 Value-added services on the order

- In the **Value-Added Services** section, pick a service: **ADD HANG TAG**, **ADD HANGER**, **REMOVE HANGER**, or **ANOTHER**.
- Choose the **Order Line** (or leave as **Whole order**), enter **Quantity** and an optional **Note**, then **Add Service**.
- The service appears in the list with status **pending**. When the work is done, click **Complete** to mark it done.

### 4.6 Value-Added Work Orders (legacy)

The **Value-Added** menu opens the work-order list for operations performed before shipping.

1. Click **＋ New Work Order**.
2. Pick the service: **Re-tag**, **Re-pack**, **Relabel**, **Open-box**, or **Defect**.
3. Select the target: **Carton**, **Pallet**, **SKU**, or **Order**, and attach it to an outbound order where applicable. Enter quantity, priority, and work instructions.
4. The work order moves through **pending → working → done** (or cancelled). Claim a pending ticket with **Claim**; mark a working ticket with **Done**.
5. The work order can be printed for the floor; defective goods are booked into defect stock and must not be mixed back into good stock.

### 4.7 Inventory: Query, Transfer, Log, Stocktake, QC, Defect

- **Inventory Query:** On-hand detail by SKU and location; filter by supplier and date. The top-right **Export** produces a CSV of the on-hand records.
- **Stock Transfer:** Tick the rows to move. Whole rows keep their full quantity; for a partial move, change the **Move qty**. Select the target location and execute the transfer. Total on-hand does not change, only its distribution; lot ownership does not change. Each transfer writes one outbound and one inbound movement with the operator recorded. Locations frozen by a stocktake cannot be moved.
- **Inventory Log:** Full movement history by SKU, with operator and time.
- **Stocktake:** Start a counting task, enter counted quantities, review variances, then submit and approve. Frozen locations are protected during the count.
- **QC Check:** Record inspection type, sample size, disposition, and results per inspection.
- **Defect Stock:** Lists defective goods with source document, defect type, status, and location. Dispositions: restock (back to good stock) or scrap. Defect stock shares the same stock and movement data as regular inventory and can be added to from the defect entry.

### 4.8 Settlement: storage fees

- The storage fee is charged **per batch, one time, in USD**, entered at receiving along with a fee note describing the basis. The system does not derive the fee from a rate table.
- There is **no free period**. A batch is billed until it is fully cleared; a single remaining piece is still charged the original amount.
- **Storage Settlement** shows receivables for the current month and open batches with on-hand forecast. Once a batch is fully cleared, its fee becomes receivable in the current month.
- Use **Export CSV** in the settlement view for the selected month's fee detail.

### 4.9 Reports (V4)

**Inventory → V4 Reports** provides six reports:

| Report | Content |
| --- | --- |
| **Order Summary** | Order-level summary by customer, PO, PT#, and status. |
| **Style Detail** | Style × color × size level detail. |
| **Box Detail** | Carton / box level detail with supplier, lot, and quantities. |
| **Shipment Summary** | Shipment-level summary. |
| **Shipment Detail** | Line-level detail per shipment. |
| **Inventory / Lot Report** | On-hand inventory grouped by lot and supplier. |

- Select a report tab, set the **From** and **To** date range, and click the search/apply action to refresh; **Clear Dates** removes the range.
- **Export CSV** downloads the current report with its columns and rows.
- Other data sets (stock, movements, outbound orders, inbound orders, QC records, defect stock, settlement) are exported as CSV or Excel from **Export History** (see 4.10).

### 4.10 Exports

- **Settlement → Export History** lists generated files: file name, data type, row count, status, creation time, and operator.
- **New Export** lets you choose the data type, format (CSV or Excel), view (detail or summary), the columns to include, and the date range, location, and style filters.
- Large exports are generated in the background so you can keep working; pick the file up in Export History, where past files can be downloaded again.
- CSV files are UTF-8 and open directly in Excel; the Excel format is a standard workbook with a frozen header row. The CSV header records export type, filters, row count, operator, and time.

### 4.11 Documents and printing

The system generates print-ready HTML documents; use the browser print command to paper or save PDF. Product and location labels are small label sheets; business documents carry the warehouse operator footer.

| Document | Contents |
| --- | --- |
| **Outbound Order** | Order header, customer reference, due date, destination, lines with ordered / shipped / remaining quantity and lot, remarks. |
| **Shipment** | Carrier, B/L or AWB, container, seal, vessel/flight/plate, driver, destination, picked lines with lot and supplier, short-shipped note. |
| **Putaway List** | Inbound header with actual cartons, dimensions, gross weight, volume; SKU, quantity, lot, and assigned location per line. |
| **Pick List** | Lines grouped by location for walking the floor; location, SKU, item, color/size, pick quantity, order. |
| **Load Sheet** | Container and seal number, carrier, vessel, B/L, scheduled pickup, orders and total units on the load. |
| **Packing List** | Carton-level packing: SKU, description, color/size, pieces, net weight, CBM, origin, HS code. |
| **Inbound Labels** | One label per SKU: SKU, item, expected quantity, ASN number, QR code. |
| **VAS Work Order** | Service, target, SKU, quantity, priority, instructions, steps, and result entry. |
| **Product Labels** | Barcode / QR, SKU, item, color/size, location. |
| **Location Labels** | Location code and QR code. |

### 4.12 System: Users, Audit Log, Recycle Bin, Scan Lookup

- **Users (admin only):** Create accounts and assign role (Admin / Finance / Operator). Finance accounts are read-only.
- **Audit Log:** Every change to documents and stock, with entity, operator, and time.
- **Recycle Bin:** Restores customers and locations deleted by mistake. Deletion only sets a flag; historical documents and stock records are unaffected. Documents are not deleted — they are voided; a voided document stays searchable and stock is reversed as an actual return.
- **Scan Lookup:** Enter or scan a barcode, SKU, or location code to open the matching record.

### 中文对照 / Chinese reference

**主数据**
- **客户**：新建客户时填写名称、联系人、地址、默认收货地；名称与客户单据保持一致以提高导入匹配率。注意：FAMOUS TARGET 是运营方，绝不能录为客户；CATO CORPORATION 是收货方，不建客户档案。
- **供应商**：维护供应商名称与联系方式；批次按 Invoice 关联，库存与履约视图中随批次、箱号一并显示。
- **商品**：新建款号，颜色与尺码以逗号分隔录入（如 `Black, White`、`S, M, L, XL`），保存后生成款×色×码 SKU 矩阵；箱规、装箱量、外箱尺寸、毛/净重供体积与板数推算使用；颜色名按录入原样保留，系统不猜测。
- **库位**：代码必填、可改名，历史单据不受影响；入库/出库行上必填，实际货位与计划不符时可修改；库位标签只打印库位码与二维码。

**入库**
- **建入库单**：选择客户与供应商，填发票号、柜号、B/L、到货日；批次号默认取发票号可改。实收到货区填实收箱数、外箱长宽高（英寸）、毛重（磅）、CBM、实际板数；矩阵填实收数量或粘贴 Excel。体积按箱数×尺寸推算，建议板数按 48×40 英寸托盘、按装载高度估算，均标注仅供参考、可手改；板数按款合并。
- **差异口径**：按实收入账并留痕；差异记短装、溢装、破箱、错色、错码并附备注，不按票面数量入账再调账；差异类型不另设细分，细节写在备注里。
- **差异行状态**：已入库计入可用库存；待客户确认只登记留痕，不能分配或拣货，客户确认后在入库单放行才入账；已拒收关闭，不占用库存。
- **批次与期初**：一张 Invoice 一个批次；批次库存按批次、供应商、到货日汇总，含近一年未出库库存。期初导入按 `款号, 批次号, 库位, 数量` 粘贴，数量无效的行跳过。

**供应商箱号（V4）**
- 列表筛选：箱号/条码、供应商、箱型、状态（OPEN/CLOSED/SHIPPED）；列含箱号、类型、供应商、批次、ASN、数量、已发、剩余、库位、托盘、状态；操作 View / Split。
- 登记箱号：供应商箱号*（全局唯一）、箱型、供应商、批次 ID、ASN ID、托盘号、毛/净重（kg）、长宽高（cm）、体积（CBM）；箱内行含 SKU、颜色、尺码、数量、装箱量、库位，一箱可混款混色混码。
- 箱型：整箱、原箱、拆箱、散件、混装；拆箱保留原箱号与剩余数量。

**出库与履约**
- **出库单**：填客户参考、交期、目的地、收货地址、联系人、电话、优先级；矩阵录入或粘贴 Excel。建单不校验库存，缺料行标记短装但不阻塞订单；收货地址按快照保存，后续改客户档案不影响历史单据。
- **履约列表**：筛选订单/PO/PT#/柜号、状态、PO、PT#、柜号、仅未结；列含订单、客户、PO、PT#、柜号、CONTROL#、状态、订购、已发、剩余、短装；点击 Open 打开履约抽屉。
- **订单抬头**：KPI 为 Ordered/Allocated/Picked/Shipped/Remaining/Short；可维护 PO、PT#、柜号、CONTROL#（owner）、发运日、承运商、备注，保存抬头。支持跨供应商、跨批次。
- **分配**：Auto Allocate (FIFO) 按先进先出自动分配；单行 Allocate 在可用库存表中按箱号填分配数量后 Allocate Selected。
- **拣货**：Pick Selected 勾选分配行；Pick All Allocated 全部已分配行置为已拣货。
- **发运**：可填发货单号（复用已有单号）、发运日、承运商；Ship All Picked 发全部已拣货；Ship Entered Quantities 按录入数量发；支持分批发运，未发数量保留在原订单可补发。
- **短装**：填短装数量与原因（如供应商短装、破箱），Record Shortage；短装不关闭订单行，剩余数量保持开放。
- **订单级增值服务**：服务类型 ADD HANG TAG / ADD HANGER / REMOVE HANGER / ANOTHER；可挂整单或指定订单行，填数量与备注；待处理（pending）完工后点 Complete。

**其他库存与作业**
- **库存查询**：按 SKU/库位查看在库，可按供应商、日期筛选，可导出 CSV。
- **移库**：勾选行整行移动，部分移动改 Move qty；选目标库位执行；总在库不变，只变分布，批次归属不变；每笔移库写一入一出流水并记录操作员；盘点冻结库位不可移库。
- **盘点 / 质检 / 不良品**：盘点录入实数、复核差异后提交审批；质检登记查验类型、抽样与结论；不良品库存记录来源、类型、状态、库位，可回库或报废，与普通库存共享库存与流水数据。

**结算与报表**
- 仓储费按批次一次性预收（USD），收货时录入并附计费说明；无免租期，批次出清前持续计费，仅剩一件也按原金额收取；出清后转入当月应收，可导出当月费用 CSV。
- V4 报表六张：订单汇总、款式明细、箱号明细、发运汇总、发运明细、库存/批次报表；可按 From/To 日期范围筛选并导出 CSV；其他数据类型在导出记录中选 CSV 或 Excel。
- **导出**：新建导出可选数据类型、格式（CSV/Excel）、明细/汇总、列、日期范围、库位与款式筛选；后台生成，历史文件可重复下载；CSV 为 UTF-8，表头记录导出类型、筛选、行数、操作员与时间。

**单据打印**：出库单、发运单、上架单、拣货单、装车单、装箱单、入库标签、增值工单、商品标签、库位标签；浏览器打印出纸或存 PDF。

**系统**：用户（仅管理员，角色 Admin/Finance/Operator，财务只读）；操作日志留痕；回收站可恢复误删客户与库位，单据只能作废不可删除，作废后库存按实际退货冲回；扫码查询可按条码/SKU/库位码打开记录。

---

## 5. FAQ

**Q1. The received quantity does not match the supplier document. Which quantity posts?**
Actual received quantity. Whatever was counted posts, and the difference is recorded as short shipment, overage, broken carton, wrong color, or wrong size with a note. The system never posts the paper quantity first and adjusts later.

**Q2. Does a line pending customer confirmation count as available stock?**
No. It is recorded for trace, but cannot be used, allocated, or picked. Stock posts when the customer confirms and the line is released; rejecting the line closes it.

**Q3. Can an outbound order be created when stock is short?**
Yes. Creating an order does not validate stock. Shipping deducts only what can actually ship, and the balance stays on the order for reissue.

**Q4. Does fulfillment pick lots first-in-first-out automatically?**
Auto Allocate (FIFO) allocates available stock by first-in-first-out. Manual allocation chooses the carton/lot yourself. If the designated lot is short, the line is flagged short; no other lot is borrowed automatically.

**Q5. How are pallets calculated?**
By carton footprint: for a 48 × 40 inch pallet the system works out how many cartons fit per layer, multiplies by the layers allowed by the loading height (80 inches by default, 64 inches optional), and rounds total cartons up to whole pallets. Changing the loading height recalculates the pallet count; the count is saved on the order and appears on the printed Pick Ticket. If the actual build differs, overtype the number. Pallets are consolidated by style.

**Q6. The customer emailed that the goods have shipped. Do I need to do anything?**
No. The flow starts at container receipt; customer emails are not an input to the system.

**Q7. Where are carton markings, whole-carton scanning, and in-transit tracking?**
This release does not include them and has no entry point for them.

**Q8. Some rows cannot be matched when pasting an import. What now?**
The import wizard provides a download link for the error report. It lists each Excel row with the reason, the original text, and candidate styles; correct those rows in the source file and paste again.

**Q9. Can an export contain only a few columns?**
Yes. In New Export the column list is fully selected by default; clear the ones you do not want. Switch the view to Summary when you need aggregates.

**Q10. Where do I find export files?**
Under **Settlement → Export History**, where each file can be downloaded again. Stock, stock movements, outbound orders, inbound orders, QC records, defect stock, and settlement data can all be exported.

**Q11. How do I restore a customer or location deleted by mistake?**
Use **System → Recycle Bin** and click Restore. Historical documents and stock records are unaffected.

**Q12. How do I restore a deleted document?**
Documents cannot be deleted, only voided. A voided document stays searchable and stock is reversed as an actual return. If historical data must be restored, an administrator restores it from the server backup.

**Q13. Does a transfer change lot ownership?**
No. A transfer only changes where the goods sit; lot ownership and total on-hand stay the same, and the log shows one outbound and one inbound movement per transfer.

**Q14. What money figures are recorded in the system?**
Only the per-batch storage fee in USD, entered manually. The system does not record goods value, taxes, invoices receivable, or payables.

### 中文对照 / Chinese reference

**Q1 来货与单据不符，按什么数量入账？** 按实收数量入账并留痕；差异记短装、溢装、破箱、错色、错码并附备注，不先按票面入账再调账。

**Q2 待客户确认的行算可用库存吗？** 不算；只登记留痕，不能分配或拣货。客户确认后放行才入账，拒收则关闭。

**Q3 库存不足能建出库单吗？** 能。建单不校验库存；发运只扣实际可发数量，余额留在原订单可补发。

**Q4 分配会自动先进先出吗？** Auto Allocate (FIFO) 按先进先出自动分配；手动分配自选箱号/批次。指定批次不足时标记短装，不自动借用其他批次。

**Q5 板数怎么算？** 按 48×40 英寸托盘算每层可装箱数，按装载高度（默认 80 英寸，可选 64 英寸）折算层数，向上取整为整托盘；改装载高度后自动重算板数，板数写入单据并打印在拣货单上；实际打板不同可手改；板数按款合并。

**Q6 客户邮件说货已发，要处理吗？** 不用；流程从收柜开始，客户邮件不作为系统输入。

**Q7 箱唛、整箱扫码、在途跟踪在哪？** 本版本不含，也没有入口。

**Q8 粘贴导入有行匹配不上怎么办？** 导入向导提供错误报告下载，逐行列出原因、原文与候选款式；在原文件修正后重新粘贴。

**Q9 导出可以只选部分列吗？** 可以；新建导出默认全选列，取消不需要的列即可；需要汇总时切换到 Summary 视图。

**Q10 导出文件在哪？** 结算 → 导出记录，可重新下载；库存、流水、出库单、入库单、质检、不良品、结算数据均可导出。

**Q11 误删客户/库位怎么恢复？** 系统 → 回收站点 Restore；历史单据与库存记录不受影响。

**Q12 误删单据怎么恢复？** 单据只能作废不能删除；作废后仍可检索，库存按实际退货冲回。历史数据需由管理员从服务器备份恢复。

**Q13 移库会改变批次归属吗？** 不会；只改变存放位置，批次归属与总在库不变，流水记一入一出。

**Q14 系统记录哪些金额？** 仅按批次录入的仓储费（USD）；不记录货值、税金、应收或应付发票。

---

## 6. Limits and Notes

### 6.1 Functional limits

- **Office desktop only.** This release is operated by office staff on desktop browsers. There is no warehouse-floor mobile scan station and no customer self-service portal.
- **No original file or image retention.** Original Excel files, Invoices, and images are not stored; only the documents and movements entered from them. Archive originals locally.
- **No box-mark scanning, whole-carton scanning, or in-transit module.** These entries are not present in this release.
- **Customer email is not a trigger.** The flow begins at container receipt; "goods shipped" messages from customers do not create or update any document.
- **No goods-value or finance accounting.** The only money field is the per-batch storage fee in USD, entered manually. There is no goods value, tax, invoice receivable, or payable tracking.
- **Color names are kept as entered.** The system does not normalize or guess colors; keep names consistent across files for accurate matching.
- **Single-tenant deployment.** One warehouse operator's data; demo accounts are provided for trial.
- **Concurrent use and data volume.** Sized for the current office team; large exports run in the background. Documents and movements are retained 3–5 years without automatic purge.

### 6.2 Data protection and recovery

- Deleted customers and locations can be restored from **System → Recycle Bin**.
- Documents are voided, not deleted; voiding reverses stock as an actual return.
- The server backs up the database and code daily; backup copies are kept under the server backup directory. Restoration is performed by an administrator.
- Every change is written to the audit log with operator and time.

### 6.3 Operational notes

- English mode shows American English with uppercase headers and no Chinese text on screen.
- Units on inbound and outbound documents: cartons, inches, pounds, CBM; the Supplier Cartons register records carton weights in kilograms and dimensions in centimeters.
- Document times, movements, and exports are recorded in Los Angeles time (PT).
- Storage billing has no free period: a batch is billed until fully cleared, and a single remaining piece still carries the original batch fee.
- If the interface label in your deployment differs from this guide, follow the on-screen label; the workflow described above applies unchanged.

### 中文对照 / Chinese reference

**功能边界**
- 仅办公室桌面端使用；无仓库现场移动端扫码站，无客户自助门户。
- 不留存原始 Excel、Invoice 或图片，只保存据此录入的单据与流水；原始资料自行归档。
- 不含箱唛扫描、整箱扫码与在途运输模块。
- 客户邮件不触发任何单据；流程从收柜开始。
- 不做货值与财务核算；唯一金额字段是按批次手工录入的仓储费（USD），不含货值、税金、应收/应付。
- 颜色名按录入原样保留，系统不做归一化或猜测；各文件中颜色名需保持一致以保证匹配。
- 单租户部署；提供演示账号试用。
- 按当前办公团队规模设计；大导出后台生成；单据与流水留存 3–5 年，不自动清理。

**数据保护与恢复**
- 误删的客户与库位在回收站恢复；单据只能作废，作废按实际退货冲回库存；历史数据由管理员从服务器备份恢复。所有变更写入操作日志，记录操作员与时间。

**操作注意**
- 英文模式为美式英语、表头大写，界面无中文；入库/出库单据单位为箱、英寸、磅、CBM，供应商箱号登记用公斤与厘米；业务时间为洛杉矶时间（PT）。
- 仓储费无免租期，批次出清前持续计费，仅剩一件仍按原批次费用收取。
- 如本指南界面名称与当前部署略有差异，以界面为准，工作流程不变。
