"""英文模式全站中文残留扫描（遍历所有页面 + 主要抽屉/弹窗）"""
import asyncio, re, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8130"
CJK = re.compile(r'[\u4e00-\u9fff]')

PAGES = ['home','cust','item','location','asn','order','ship','invq','invlog',
         'stocktake','qc','defect','vas','settle','export','users','audit','lookup']

async def snap(page, tag, out):
    txts = await page.evaluate("""() => {
        const res=[];const w=document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while(w.nextNode()){const n=w.currentNode;const t=(n.textContent||'').trim();if(!t)continue;
          const el=n.parentElement;if(!el)continue;const s=getComputedStyle(el);
          if(s.display==='none'||s.visibility==='hidden'||s.opacity==='0')continue;res.push(t);}
        document.querySelectorAll('[placeholder]').forEach(e=>{if(e.offsetParent)res.push('ph: '+e.placeholder);});
        document.querySelectorAll('[title]').forEach(e=>{if(e.title)res.push('tt: '+e.title);});
        document.querySelectorAll('option').forEach(o=>{if(!o.value)res.push('op: '+o.textContent.trim());});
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
        page.set_default_timeout(9000)
        await page.goto(BASE, wait_until="domcontentloaded")
        await page.evaluate("localStorage.setItem('wms_lang','en')")
        await ctx.add_cookies([{"name": "lang", "value": "en", "url": BASE}])
        await page.reload(wait_until="domcontentloaded")
        await page.wait_for_timeout(600)
        await page.fill("#username", "admin"); await page.fill("#password", "admin123")
        await page.click("#loginForm button"); await page.wait_for_timeout(2600)
        await snap(page, "login", out)

        for k in PAGES:
            try:
                await page.evaluate(f"go('{k}')")
                await page.wait_for_timeout(1400)
                await snap(page, k, out)
            except Exception as e:
                print("page fail", k, e)

        # 抽屉：新建入库单 / 出库单 / 发运单 / 客户 / 增值工单 / 粘贴导入 / 打印中心
        for k, act in [('asn','newin'), ('order','newout'), ('ship','newship'),
                       ('cust','custnew'), ('vas','newvas'), ('asn','openImport')]:
            try:
                await page.evaluate(f"go('{k}')"); await page.wait_for_timeout(900)
                await page.evaluate(f"document.querySelector('[data-v3={act}]')?.click()")
                await page.wait_for_timeout(1600)
                await snap(page, "drawer:" + act, out)
                await page.evaluate("document.querySelector('[data-act=closeDrawer]')?.click()")
                await page.wait_for_timeout(400)
            except Exception as e:
                print("drawer fail", act, e)

        # 行明细抽屉
        for k, act in [('asn','asnopen'), ('order','orderopen'), ('ship','shipopen'), ('cust','custopen')]:
            try:
                await page.evaluate(f"go('{k}')"); await page.wait_for_timeout(1100)
                await page.evaluate(f"document.querySelector('[data-v3={act}]')?.click()")
                await page.wait_for_timeout(1600)
                await snap(page, "detail:" + k, out)
                await page.evaluate("document.querySelector('[data-act=closeDrawer]')?.click()")
                await page.wait_for_timeout(300)
            except Exception as e:
                print("detail fail", k, e)

        # 打印中心
        try:
            await page.evaluate("go('home')"); await page.wait_for_timeout(800)
            await page.evaluate("document.querySelector('[data-v3=printcenter]')?.click()")
            await page.wait_for_timeout(1600)
            await snap(page, "printcenter", out)
        except Exception as e:
            print("print fail", e)
        await b.close()

    print(f"共 {len(out)} 条中文残留")
    for t, w in sorted(out.items(), key=lambda x: -len(x[1])):
        print(f"[{'/'.join(sorted(w))[:40]}] {t}")
asyncio.run(main())
