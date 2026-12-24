#!/usr/bin/env python3
"""语言切换 / 持久化 / 筛选 / 菜单搜索 交互验证。"""
import asyncio
from playwright.async_api import async_playwright

BASE = "http://127.0.0.1:8130"
fail = []

def check(name, cond, extra=""):
    print(("PASS" if cond else "FAIL"), name, extra)
    if not cond:
        fail.append(name)

async def enter_app(pg):
    """若停在桌面则进入 WMS（确定性地切显隐并跳转）；已在应用内则直接返回。"""
    try:
        await pg.wait_for_selector(".ubox", state="visible", timeout=2000)
        return
    except Exception:
        pass
    await pg.wait_for_selector(".desk-tile.wms", state="visible", timeout=8000)
    await pg.evaluate(
        "document.getElementById('desk').classList.add('hidden');"
        "document.getElementById('app').classList.remove('hidden');"
    )
    await pg.wait_for_selector(".ubox", timeout=10000)

async def goto_page(pg, name, wait_sel=None):
    await pg.evaluate(f"go('{name}')")
    if wait_sel:
        await pg.wait_for_selector(wait_sel, timeout=15000)
    else:
        await pg.wait_for_timeout(900)
    await pg.wait_for_timeout(400)

async def login(pg):
    await pg.goto(BASE + "/", wait_until="domcontentloaded")
    await pg.fill("#username", "admin")
    await pg.fill("#password", "admin123")
    await pg.click("#loginForm button")
    await pg.wait_for_timeout(1200)
    await enter_app(pg)

async def switch_lang(pg, lang):
    await pg.click(".ubox")
    await pg.wait_for_timeout(300)
    await pg.click('[data-act="umLang"]')
    await pg.wait_for_timeout(200)
    await pg.click(f'[data-act="setLang"][data-v="{lang}"]')
    await pg.wait_for_load_state("networkidle")
    await pg.wait_for_timeout(1200)
    await enter_app(pg)

async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path="/usr/local/bin/chromium", args=["--no-sandbox"])
        ctx = await br.new_context(viewport={"width": 1600, "height": 1000})
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await login(pg)

        # 1) 切到英文
        await switch_lang(pg, "en")
        lang = await pg.evaluate("localStorage.getItem('wms_lang')")
        cookie = await pg.evaluate("document.cookie")
        check("localStorage=en", lang == "en", lang)
        check("cookie lang=en", "lang=en" in cookie, cookie)
        # 工作台标题应为英文
        await goto_page(pg, "home")
        await pg.wait_for_function("()=>document.getElementById('page').innerText.includes('Workbench')", timeout=10000)
        h = await pg.inner_text("#page")
        check("home English", "Workbench" in h and "工作台" not in h, "")

        # 2) 刷新后保持英文
        await pg.reload()
        await pg.wait_for_timeout(1200)
        await enter_app(pg)
        await goto_page(pg, "asn", '[data-f="status"]')
        await pg.wait_for_function("()=>document.getElementById('page').innerText.includes('Inbound Orders')", timeout=10000)
        h2 = await pg.inner_text("#page")
        check("persist en after reload", "Inbound Orders" in h2 and "入库单" not in h2, "")

        # 3) 筛选 All 不应清空列表（option value 仍为中文占位，筛选逻辑已兼容）
        await pg.select_option('[data-f="status"]', "- 全部 -")
        await pg.click('[data-act="search"]')
        await pg.wait_for_timeout(800)
        rows = await pg.eval_on_selector_all("#page tbody tr", "els=>els.length")
        check("filter All keeps rows", rows >= 1, f"rows={rows}")

        # 4) 英文菜单搜索
        await pg.fill("#menuSearch", "inbound")
        await pg.wait_for_timeout(500)
        menu = await pg.inner_text("#menu")
        check("menu search inbound", "Inbound Orders" in menu, "")
        await pg.fill("#menuSearch", "")

        # 5) 切回中文
        await switch_lang(pg, "zh")
        lang2 = await pg.evaluate("localStorage.getItem('wms_lang')")
        check("localStorage=zh", lang2 == "zh", lang2)
        await goto_page(pg, "asn", '[data-f="status"]')
        await pg.wait_for_function("()=>document.getElementById('page').innerText.includes('入库单')", timeout=10000)
        h3 = await pg.inner_text("#page")
        check("zh shows Chinese", "入库单" in h3, "")

        # 6) 刷新保持中文
        await pg.reload()
        await pg.wait_for_timeout(1200)
        await enter_app(pg)
        await goto_page(pg, "home")
        await pg.wait_for_function("()=>document.getElementById('page').innerText.includes('工作台')", timeout=10000)
        h4 = await pg.inner_text("#page")
        check("persist zh after reload", "工作台" in h4, "")

        check("no page errors", len(errs) == 0, str(errs[:3]))
        await br.close()

    print("\nRESULT:", "ALL PASS" if not fail else f"FAILURES={fail}")
    raise SystemExit(1 if fail else 0)

asyncio.run(main())
