"""英文模式中文残留扫描（本地跑，走 UI 真登录）"""
import asyncio, re, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8130"
CJK = re.compile(r'[\u4e00-\u9fff]')


async def snap(page, tag, out):
    txts = await page.evaluate("""() => {
        const res=[];
        const w=document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while(w.nextNode()){const n=w.currentNode;const t=(n.textContent||'').trim();if(!t)continue;
          const el=n.parentElement;if(!el)continue;const s=getComputedStyle(el);
          if(s.display==='none'||s.visibility==='hidden')continue;res.push(t);}
        document.querySelectorAll('[placeholder]').forEach(e=>res.push('ph:'+e.placeholder));
        document.querySelectorAll('[title]').forEach(e=>{if(e.title)res.push('tt:'+e.title);});
        document.querySelectorAll('option').forEach(o=>{if(!o.value)res.push('op:'+o.textContent.trim());});
        return res;}""")
    for t in txts:
        if CJK.search(t):
            out.setdefault(t, set()).add(tag)


async def main():
    out = {}
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/local/bin/chromium",
                                    args=["--no-sandbox", "--disable-dev-shm-usage"])
        ctx = await b.new_context(viewport={"width": 1600, "height": 1000})
        page = await ctx.new_page()
        page.set_default_timeout(12000)
        await page.goto(BASE, wait_until="domcontentloaded")
        await page.evaluate("localStorage.setItem('wms_lang','en')")
        await ctx.add_cookies([{"name": "lang", "value": "en", "url": BASE}])
        await page.reload(wait_until="domcontentloaded")
        await page.wait_for_timeout(800)
        await page.fill("#username", "admin")
        await page.fill("#password", "admin123")
        await page.click("#loginForm button")
        await page.wait_for_timeout(2500)
        await snap(page, "home", out)

        labels = await page.evaluate("""() => Array.from(document.querySelectorAll('.menu a,.menu li,.menu .m-item'))
            .map(e => (e.innerText||'').trim().split('\\n')[0]).filter(Boolean)""")
        seen = set()
        for lab in labels:
            if not lab or lab in seen:
                continue
            seen.add(lab)
            try:
                await page.locator(".menu").get_by_text(lab, exact=False).first.click()
                await page.wait_for_timeout(1100)
                await snap(page, lab[:14], out)
            except Exception:
                pass

        # 打开主要抽屉/弹窗
        for btn in ["＋ 新建入库单", "＋ 新建出库单", "＋ 新建增值工单", "粘贴导入", "打印中心", "打印"]:
            try:
                loc = page.get_by_text(btn, exact=False).first
                if await loc.count() == 0:
                    continue
                await loc.click()
                await page.wait_for_timeout(1200)
                await snap(page, btn[:12], out)
                for close in [".drawer-close", "[data-act=closeDrawer]", ".modal .x", ".x"]:
                    try:
                        c = page.locator(close).first
                        if await c.count() and await c.is_visible():
                            await c.click()
                            break
                    except Exception:
                        pass
                await page.wait_for_timeout(500)
            except Exception:
                pass
        await b.close()

    print(f"共 {len(out)} 条中文残留")
    for t, w in sorted(out.items(), key=lambda x: -len(x[1])):
        print(f"[{'/'.join(sorted(w))[:30]}] {t}")


asyncio.run(main())
