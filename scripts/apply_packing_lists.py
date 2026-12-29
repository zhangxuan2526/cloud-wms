#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把客户 Packing List（xlsx）里的装箱规格灌进商品档案。

只读 PACKING LIST 那个 sheet，按 STYLE# + Color 找到同款同色的所有 SKU（各尺码），
写入：每箱件数 PCS/CTN、箱数、外箱长宽高(cm)、单箱净重/毛重(kg)。
不新增商品、不改数量、不动库存，跑多少次结果都一样（幂等）。

用法：
    python scripts/apply_packing_lists.py                # 处理 data/packing 下所有 xlsx
    python scripts/apply_packing_lists.py --dry-run      # 只打印报告，不写库
    python scripts/apply_packing_lists.py 某文件.xlsx     # 指定文件
"""
import os
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


# ---------- 极简 xlsx 读取（纯标准库，服务器上不用装 openpyxl） ----------
def _col_num(ref):
    m = re.match(r"([A-Z]+)", ref or "")
    if not m:
        return 0
    n = 0
    for ch in m.group(1):
        n = n * 26 + (ord(ch) - 64)
    return n


def read_sheets(path):
    """返回 {sheet 名: [[cell, ...], ...]}，单元格都是字符串或数字。"""
    out = {}
    with zipfile.ZipFile(path) as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root.findall(NS + "si"):
                shared.append("".join(t.text or "" for t in si.iter(NS + "t")))
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        rid2target = {r.get("Id"): r.get("Target") for r in rels}
        for sh in wb.iter(NS + "sheet"):
            name = sh.get("name")
            rid = sh.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
            target = rid2target.get(rid) or ""
            target = target.lstrip("/")
            if not target.startswith("xl/"):
                target = "xl/" + target
            if target not in z.namelist():
                continue
            root = ET.fromstring(z.read(target))
            rows = []
            for row in root.iter(NS + "row"):
                cells = {}
                for c in row.findall(NS + "c"):
                    idx = _col_num(c.get("r"))
                    t = c.get("t")
                    v = c.find(NS + "v")
                    isn = c.find(NS + "is")
                    if t == "s" and v is not None:
                        val = shared[int(v.text)] if v.text else ""
                    elif t == "inlineStr" and isn is not None:
                        val = "".join(x.text or "" for x in isn.iter(NS + "t"))
                    elif v is not None:
                        txt = v.text or ""
                        try:
                            val = float(txt)
                            if val == int(val):
                                val = int(val)
                        except ValueError:
                            val = txt
                    else:
                        val = ""
                    cells[idx] = val
                if cells:
                    width = max(cells)
                    rows.append([cells.get(i, "") for i in range(1, width + 1)])
            out[name] = rows
    return out


def norm(s):
    return re.sub(r"\s+", "", str(s or "")).upper()


def head_index(rows, label):
    for ri, row in enumerate(rows[:15]):
        for ci, v in enumerate(row):
            if norm(v) == norm(label):
                return ri, ci
    return None, None


def parse_packing(path):
    """抽出 [{style, color, pcs, cartons, pcs_total, nw, gw, l, w, h, code}]。"""
    sheets = read_sheets(path)
    sheet = None
    for name, rows in sheets.items():
        if "PACKING" in name.upper():
            sheet = rows
            break
    if sheet is None:
        for name, rows in sheets.items():
            head = " ".join(norm(v) for row in rows[:5] for v in row)
            if "PCS/CTN" in head:
                sheet = rows
                break
    if sheet is None:
        return [], []

    ri, pcs_col = head_index(sheet, "PCS/CTN")
    if pcs_col is None:
        return [], []
    _, style_col = head_index(sheet, "STYLE#")
    _, color_col = head_index(sheet, "Color")
    if style_col is None:
        return [], []

    items, skipped = [], []
    for row in sheet[ri + 1:]:
        def g(i):
            return row[i] if i is not None and i < len(row) else ""
        style = str(g(style_col)).strip()
        pcs = g(pcs_col)
        if not style or not isinstance(pcs, (int, float)) or not pcs:
            if style and style not in ("GRAND TOTAL",):
                skipped.append("行（%s）没有 PCS/CTN，跳过" % style)
            continue
        if norm(style) in ("GRANDTOTAL", "STYLE#"):
            continue
        p = pcs_col
        items.append({
            "style": style,
            "color": str(g(color_col)).strip(),
            "pcs": int(pcs),
            "cartons": int(g(p + 1) or 0),
            "pcs_total": int(g(p + 2) or 0),
            "nw": float(g(p + 3) or 0),
            "gw": float(g(p + 5) or 0),
            "gw_lbs": float(g(p + 8) or 0),
            "l": float(g(p + 9) or 0),
            "w": float(g(p + 10) or 0),
            "h": float(g(p + 11) or 0),
            "carton_no": str(g(pcs_col - 1)).strip(),
        })
    return items, skipped


# ---------- 写库 ----------
def color_match(sys_color, doc_color):
    a, b = norm(sys_color), norm(doc_color)
    if not b:
        return True
    return a == b or a.startswith(b) or b.startswith(a)


def apply_items(conn, items, dry_run=False):
    rows = conn.execute("""SELECT p.id, p.sku, p.color, IFNULL(s.code,'') spu_code,
                                  IFNULL(s.name,'') spu_name
                           FROM products p LEFT JOIN spus s ON s.id=p.spu_id
                           WHERE p.status='active'""").fetchall()
    report = []
    for it in items:
        style = norm(it["style"])
        cands = [r for r in rows
                 if norm(r["spu_code"]) == style
                 or norm(r["sku"]).startswith(style)
                 or style in norm(r["spu_name"])]
        hits = [r for r in cands if color_match(r["color"], it["color"])] or []
        if not hits:
            report.append((it, 0, len(cands), "没找到这个款/色"))
            continue
        if not dry_run:
            for r in hits:
                conn.execute("""UPDATE products SET pcs_per_ctn=?, ctn_count=?,
                                       ctn_l=?, ctn_w=?, ctn_h=?, dim_unit='cm',
                                       ctn_nw=?, ctn_gw=? WHERE id=?""",
                             (it["pcs"], it["cartons"] or None,
                              it["l"] or None, it["w"] or None, it["h"] or None,
                              it["nw"] or None, it["gw"] or None, r["id"]))
        report.append((it, len(hits), len(cands), ""))
    return report


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    dry = "--dry-run" in sys.argv
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    targets = args or sorted(
        os.path.join(here, "data", "packing", f)
        for f in os.listdir(os.path.join(here, "data", "packing"))
        if f.lower().endswith(".xlsx")) if os.path.isdir(os.path.join(here, "data", "packing")) else []

    if not targets:
        print("没找到 Packing List 文件（data/packing/*.xlsx）")
        return 0

    here2 = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    if here2 not in sys.path:
        sys.path.insert(0, here2)
    import app  # app 里已经 import db，不用单独找
    app.init_db()
    conn = app.db()
    total_ok = total_miss = 0
    try:
        for path in targets:
            print("=" * 66)
            print("文件:", os.path.basename(path))
            items, skipped = parse_packing(path)
            if not items:
                print("  这个文件里没读到装箱明细，跳过")
                continue
            print("  读到 %d 条款/色装箱规格" % len(items))
            for s in skipped:
                print("  · " + s)
            for it, hits, cands, why in apply_items(conn, items, dry):
                line = "  %-12s %-22s %2d 件/箱 × %3d 箱 = %5d 件 | %5.1f×%5.1f×%5.1f cm | 净重 %5.1f 毛重 %5.1f kg" % (
                    it["style"], it["color"] or "-", it["pcs"], it["cartons"], it["pcs_total"],
                    it["l"], it["w"], it["h"], it["nw"], it["gw"])
                line += "  →  命中 %d 个 SKU" % hits if hits else "  →  %s（同款 %d 个 SKU）" % (why, cands)
                print(line)
                if hits:
                    total_ok += 1
                else:
                    total_miss += 1
        if not dry:
            conn.commit()
            # 库存查询、矩阵、出库箱数都靠缓存，清一次
            try:
                conn.execute("DELETE FROM app_cache WHERE 1=1")
                conn.commit()
            except Exception:
                pass
        print("=" * 66)
        print("完成：%d 条已写入，%d 条没匹配到款/色%s" % (
            total_ok, total_miss, "（--dry-run 未写库）" if dry else ""))
    finally:
        conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
