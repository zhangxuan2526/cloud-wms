#!/usr/bin/env python3
"""浏览器实测：V3 办公室版逐页截图 + 抓 console 报错。

    PLAYWRIGHT_BROWSERS_PATH=/tmp/pw-browsers python3 shots_v3.py
"""
import asyncio
import os
import sys

from playwright.async_api import async_playwright

BASE = "http://127.0.0.1:8130"
OUT = "/home/user/Doubao/chats/38456867249585410/screens_v3"
ERRORS = []


async def login(pg):
    await pg.goto(BASE + "/", wait_until="domcontentloaded")
    await pg.fill("#username", "admin")
    await pg.fill("#password", "admin123")
    await pg.click("#loginForm button")
    await pg.wait_for_timeout(1200)
    try:
        await pg.wait_for_selector(".desk-tile.wms", timeout=8000)
        await pg.click(".desk-tile.wms")
    except Exception:
        pass
    await pg.wait_for_selector("#app:not(.hidden)", timeout=20000)


async def shot(pg, name):
    await pg.wait_for_timeout(650)
    os.makedirs(OUT, exist_ok=True)
    p = os.path.join(OUT, name + ".png")
    await pg.screenshot(path=p, full_page=True)
    print("  📸", p)


async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path="/usr/local/bin/chromium", args=["--no-sandbox"])
        ctx = await br.new_context(viewport={"width": 1600, "height": 1000}, device_scale_factor=1)
        pg = await ctx.new_page()
        pg.on("console", lambda m: ERRORS.append("console." + m.type + ": " + m.text) if m.type == "error" else None)
        pg.on("pageerror", lambda e: ERRORS.append("pageerror: " + str(e)))

        async def _accept(d):
            try:
                await d.accept("测试确认")
            except Exception:
                pass
        pg.on("dialog", lambda d: asyncio.ensure_future(_accept(d)))

        print("[1] 登录 + 首页")
        await login(pg)
        await shot(pg, "01_home")

        print("[2] 入库单列表")
        await pg.evaluate("go('asn')")
        await pg.wait_for_timeout(900)
        await shot(pg, "02_asn_list")

        print("[3] 新建入库单：矩阵录入")
        await pg.evaluate("ACT.newin()")
        await pg.wait_for_timeout(900)
        await pg.fill("#v3_spu", "SPU-1001")
        await pg.click('[data-v3="loadspu"]')
        await pg.wait_for_timeout(900)
        await shot(pg, "03_asn_matrix")

        print("[4] 矩阵填数 + 加入明细")
        ins = await pg.query_selector_all("#v3mx .mx-in")
        for i, inp in enumerate(ins[:6]):
            await inp.fill(str([24, 18, 12, 30, 22, 16][i]))
        await pg.click('[data-v3="mxadd"]')
        await pg.wait_for_timeout(700)
        # 第二款
        await pg.fill("#v3_spu", "SPU-1002")
        await pg.click('[data-v3="loadspu"]')
        await pg.wait_for_timeout(800)
        ins2 = await pg.query_selector_all("#v3mx .mx-in")
        if ins2:
            await ins2[0].fill("15")
            await pg.click('[data-v3="mxadd"]')
            await pg.wait_for_timeout(600)
        await shot(pg, "04_asn_lines")

        print("[5] 填费用提交入库")
        await pg.fill("#v3_charge", "480")
        await pg.fill("#v3_chargenote", "本批共 20 箱，按批次一次性计收仓储费")
        await pg.select_option('[data-v3="submit"]', index=0) if False else None
        await pg.click('[data-v3="submit"]')
        await pg.wait_for_timeout(1400)
        await shot(pg, "05_asn_created")

        print("[6] 入库单详情（差异 / 待确认 / 时间轴）")
        try:
            await pg.click("#page .wt tbody tr:first-child .link")
            await pg.wait_for_timeout(900)
            await shot(pg, "06_asn_detail")
            await pg.click('[data-act="closeDrawer"]')
            await pg.wait_for_timeout(300)
        except Exception as e:
            print("   (跳过详情)", e)

        print("[7] 粘贴导入向导")
        await pg.evaluate("ACT.newout()")
        await pg.wait_for_timeout(900)
        await pg.click('[data-v3="paste"]')
        await pg.wait_for_timeout(700)
        await pg.fill("#im_text", "Item\tColor\tSize\tQty\nSPU-1001-01\tBlack\tM\t10\nCotton Tee\tNavy\tL\t5\nCUST-999\tRed\tM\t3")
        await pg.click('[data-v3="imread"]')
        await pg.wait_for_timeout(1200)
        await shot(pg, "07_import_wizard")

        print("[8] 导入结果加入明细 -> 建出库单")
        await pg.click('[data-v3="imapply"]')
        await pg.wait_for_timeout(800)
        await shot(pg, "08_out_lines")
        await pg.fill("#v3_due", "2026-12-31")
        await pg.click('[data-v3="submit"]')
        await pg.wait_for_timeout(1400)
        await shot(pg, "09_order_list")

        print("[9] 出库单详情（行状态四色）")
        await pg.evaluate("go('order')")
        await pg.wait_for_timeout(1000)
        try:
            await pg.click("#page .wt tbody tr:first-child .link")
            await pg.wait_for_timeout(900)
            await shot(pg, "10_order_detail")
            await pg.click('[data-act="closeDrawer"]')
            await pg.wait_for_timeout(300)
        except Exception as e:
            print("   (跳过)", e)

        print("[10] 发运单：新建草稿")
        await pg.evaluate("go('ship')")
        await pg.wait_for_timeout(900)
        await shot(pg, "11_ship_list")
        await pg.evaluate("ACT.newship()")
        await pg.wait_for_timeout(1000)
        try:
            await pg.click('[data-v3="addorder"]')
            await pg.wait_for_timeout(900)
        except Exception as e:
            print("   addorder", e)
        await shot(pg, "12_ship_draft")
        await pg.click('[data-v3="submitship"]')
        await pg.wait_for_timeout(1400)
        await shot(pg, "13_ship_after_create")

        print("[11] 确认发运")
        try:
            await pg.click('[data-v3="shipconfirm"]')
            await pg.wait_for_timeout(1600)
        except Exception as e:
            print("   confirm", e)
        await shot(pg, "14_ship_confirmed")

        print("[12] 结算页")
        await pg.evaluate("go('settle')")
        await pg.wait_for_timeout(1000)
        await shot(pg, "15_settle")

        print("[13] 打印视图")
        for nm, url in [("16_print_order", "/print/order?no=SO-0001"),
                        ("17_print_shipment", "/print/shipment?id=1"),
                        ("18_print_putaway", "/print/putaway?id=2")]:
            await pg.goto(BASE + url, wait_until="domcontentloaded")
            await pg.wait_for_timeout(500)
            await pg.screenshot(path=os.path.join(OUT, nm + ".png"), full_page=True)
            print("  📸", nm)

        print("[14] 财务账号只读")
        pg2 = await (await br.new_context(viewport={"width": 1600, "height": 1000})).new_page()
        await pg2.goto(BASE + "/", wait_until="domcontentloaded")
        await pg2.fill("#username", "finance")
        await pg2.fill("#password", "finance123")
        await pg2.click("#loginForm button")
        await pg2.wait_for_timeout(1200)
        try:
            await pg2.click(".desk-tile.wms", timeout=6000)
        except Exception:
            pass
        await pg2.wait_for_timeout(1400)
        os.makedirs(OUT, exist_ok=True)
        await pg2.screenshot(path=os.path.join(OUT, "19_finance_home.png"), full_page=True)
        print("  📸 19_finance_home")
        await pg2.evaluate("go('settle')")
        await pg2.wait_for_timeout(1200)
        await pg2.screenshot(path=os.path.join(OUT, "20_finance_settle.png"), full_page=True)
        print("  📸 20_finance_settle")

        await br.close()

    print("\n=== console/page errors ===")
    if not ERRORS:
        print("  无")
    else:
        for e in ERRORS[:40]:
            print("  ", e)
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
