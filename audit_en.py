import asyncio, json, re, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://43.103.46.126"
CJK = re.compile(r'[\u4e00-\u9fff]')

async def collect(page, tag, out):
    txts = await page.evaluate("""() => {
        const res = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const n = walker.currentNode;
            const t = (n.textContent || '').trim();
            if (!t) continue;
            const el = n.parentElement;
            if (!el) continue;
            const st = getComputedStyle(el);
            if (st.display === 'none' || st.visibility === 'hidden') continue;
            res.push(t);
        }
        const attrs = [];
        document.querySelectorAll('input[placeholder],button[title]').forEach(e => {
            if (e.placeholder) attrs.push('placeholder:' + e.placeholder);
            if (e.title) attrs.push('title:' + e.title);
        });
        return res.concat(attrs);
    }""")
    for t in txts:
        if CJK.search(t):
            out.setdefault(t, set()).add(tag)

async def main():
    out = {}
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/local/bin/chromium",
                                    args=["--no-sandbox", "--disable-dev-shm-usage"])
        ctx = await b.new_context(viewport={"width": 1500, "height": 950})
        page = await ctx.new_page()
        await page.goto(BASE, wait_until="domcontentloaded")
        await page.evaluate("localStorage.setItem('wms_lang','en')")
        await ctx.add_cookies([{"name": "lang", "value": "en", "url": BASE}])
        await page.reload(wait_until="domcontentloaded")
        await page.wait_for_timeout(1200)
        # login
        try:
            await page.fill("#loginUser, input[name=username], input[type=text]", "admin")
            await page.fill("#loginPass, input[type=password]", "admin123")
            await page.click("button[type=submit], #loginBtn, .btn-solid")
        except Exception as e:
            print("login UI fallback", e)
        await page.wait_for_timeout(2500)
        if "login" in page.url or await page.locator("#loginUser").count():
            # 用接口登录兜底
            await page.evaluate("""async () => {
                await fetch('/api/login', {method:'POST', headers:{'Content-Type':'application/json'},
                    body: JSON.stringify({username:'admin',password:'admin123'})});
            }""")
            await page.reload(wait_until="domcontentloaded")
            await page.wait_for_timeout(2500)
        await collect(page, "home", out)
        # 遍历左侧菜单
        items = await page.query_selector_all(".menu a, .menu li, .menu .mi")
        n = min(len(items), 30)
        for i in range(n):
            try:
                items = await page.query_selector_all(".menu a, .menu li, .menu .mi")
                if i >= len(items):
                    break
                el = items[i]
                label = (await el.inner_text()).strip().replace("\n", " ")[:20]
                await el.click()
                await page.wait_for_timeout(1300)
                await collect(page, label or f"menu{i}", out)
            except Exception:
                continue
        # 库位/商品等页面的按钮弹窗
        for sel in ["text=Locations", "text=Items"]:
            try:
                await page.click(sel, timeout=2500)
                await page.wait_for_timeout(1200)
                await collect(page, sel, out)
            except Exception:
                pass
        await b.close()
    rows = sorted(([v, " | ".join(sorted(k))] for k, v in out.items()), key=lambda x: x[1])
    print(f"共 {len(rows)} 条中文残留")
    for t, where in rows:
        print(f"[{where[:40]}] {t}")

asyncio.run(main())
