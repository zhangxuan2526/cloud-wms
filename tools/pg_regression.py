#!/usr/bin/env python3
"""PostgreSQL 回归：一次跑完「页面 / 报表 / 关键接口」，任何一处 4xx-5xx 或 JS 报错即 FAIL。

用法：
    python3 tools/pg_regression.py                 # 默认 http://127.0.0.1:8022/
    python3 tools/pg_regression.py http://127.0.0.1:8011/

为什么要在 PG 上跑：线上是 PostgreSQL（严格），本地默认 SQLite（宽松）。
同一条 SELECT 里取了非分组列，SQLite 静默给值、PG 直接报错——这类错只有 PG 能抓到。
"""
import asyncio
import sys

from playwright.async_api import async_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8022/").rstrip("/") + "/"

# 24 个业务页 + home + ship 发运单
PAGES = ["home", "arrival", "asn", "order", "invq", "invlot", "ctr", "ship", "item", "cust",
         "client", "sup", "move", "export", "guide", "vas", "qc", "defect", "stocktake",
         "invlog", "recycle", "lot", "audit", "users"]

REPORTS = ["order_summary", "style_detail", "box_detail",
           "shipment_summary", "shipment_detail", "inventory_lot"]

ENDPOINTS = [
    "/api/wms/inventory",
    "/api/wms/inventory/by-lot",
    "/api/wms/colors",
    "/api/wms/locations",
    "/api/wms/lots",
    "/api/wms/batches",
    "/api/wms/moves/history",
    "/api/wms/stock/lots",
    "/api/wms/orders",
    "/api/wms/asns",
    "/api/wms/arrivals",
    "/api/wms/shipments",
    "/api/wms/items",
    "/api/wms/suppliers",
    "/api/wms/v4/orders",
    "/api/wms/v4/cartons",
    "/api/wms/v4/availability",
    "/api/wms/v4/vas",
    "/api/wms/defects",
    "/api/wms/qc",
    "/api/wms/stocktakes",
    "/api/wms/logs",
    "/api/wms/exports",
    "/api/wms/home",
    "/api/wms/containers?nos=TEST",
    "/api/reports/onhand?group=merchant",
    "/api/reports/onhand?group=location",
    "/api/reports/onhand?group=sku",
]

fails = []


def fail(where, detail):
    fails.append((where, detail))


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/local/bin/chromium",
                                    args=["--no-sandbox"])
        ctx = await b.new_context(viewport={"width": 1600, "height": 1000},
                                  ignore_https_errors=True)
        pg = await ctx.new_page()
        cur = {"page": ""}
        http_bad, js_bad = [], []
        pg.on("response", lambda r: http_bad.append((cur["page"], r.status, r.url))
              if r.status >= 400 else None)
        pg.on("pageerror", lambda e: js_bad.append((cur["page"], str(e)[:140])))

        await pg.goto(BASE, wait_until="domcontentloaded")
        await pg.fill("#username", "admin")
        await pg.fill("#password", "admin123")
        await pg.click("button.login-btn")
        await pg.wait_for_timeout(2000)

        # 1) 逐页
        for k in PAGES:
            cur["page"] = k
            http_bad.clear()
            js_bad.clear()
            go_err = await pg.evaluate(
                "(k)=>{try{go(k);return null}catch(e){return String(e)}}", k)
            await pg.wait_for_timeout(1400)
            txt = await pg.evaluate(
                "()=>document.querySelector('#page').innerText.slice(0,70)") or ""
            bad = [x for x in http_bad if not x[2].startswith("data:")]
            if go_err:
                fail(f"page:{k}", "go() " + go_err[:100])
            elif bad or js_bad:
                for x in bad[:3]:
                    fail(f"page:{k}", f"http {x[1]} {x[2].split(BASE)[-1][:70]}")
                for x in js_bad[:2]:
                    fail(f"page:{k}", "js " + x[1])
            else:
                print(f"ok    {k:<10} {txt.replace(chr(10), ' | ')[:60]}")

        # 2) V4 报表
        for k in REPORTS:
            cur["page"] = "v4:" + k
            st, note = await pg.evaluate("""async(k)=>{
                try{const r=await fetch('/api/wms/v4/reports/'+k);
                     const t=await r.text();
                     let n=''; try{const j=JSON.parse(t); n='rows='+(j.count!=null?j.count:((j.data||[]).length));}catch(e){n=t.slice(0,60)}
                     return [r.status,n]}catch(e){return [0,String(e)]}
            }""", k)
            if st != 200:
                fail(cur["page"], f"http {st} {note[:80]}")
            else:
                print(f"ok    {cur['page']:<18} {note}")

        # 3) 关键接口
        for u in ENDPOINTS:
            cur["page"] = u
            st, note = await pg.evaluate("""async(u)=>{
                try{const r=await fetch(u);const t=await r.text();
                     let n=''; try{const j=JSON.parse(t); n='rows='+((j.data||[]).length);}catch(e){n=t.slice(0,50)}
                     return [r.status,n]}catch(e){return [0,String(e)]}
            }""", u)
            if st != 200:
                fail(u, f"http {st} {note[:80]}")
            else:
                print(f"ok    {u:<40} {note}")

        await b.close()


asyncio.run(main())

print()
if fails:
    print(f"FAIL {len(fails)} 处：")
    for where, detail in fails:
        print(f"  - {where}: {detail}")
    sys.exit(1)
print("ALL PASS — 页面 / 报表 / 关键接口全部正常")
