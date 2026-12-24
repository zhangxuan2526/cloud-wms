#!/usr/bin/env python3
"""英文模式打印页中文残留审计。"""
import asyncio, os, re
from playwright.async_api import async_playwright

BASE = "http://127.0.0.1:8130"
OUT = "/home/user/Doubao/chats/38456867249585410/screens_v3"
CJK = re.compile(r"[一-鿿]")

URLS = [
    "/print/order?no=SO-0001",
    "/print/shipment?id=1",
    "/print/putaway?id=2",
    "/print/asnlabel?id=2",
    "/print/vas?id=1",
    "/print/picklist?id=1",
]

async def main():
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path="/usr/local/bin/chromium", args=["--no-sandbox"])
        ctx = await br.new_context(viewport={"width": 1200, "height": 900})
        pg = await ctx.new_page()
        await pg.goto(BASE + "/", wait_until="domcontentloaded")
        await pg.fill("#username", "admin"); await pg.fill("#password", "admin123")
        await pg.click("#loginForm button")
        await pg.wait_for_timeout(1200)
        await pg.evaluate("localStorage.setItem('wms_lang','en');document.cookie='lang=en;path=/'")
        await pg.wait_for_timeout(300)
        report = []
        for u in URLS:
            try:
                await pg.goto(BASE + u, wait_until="domcontentloaded")
                await pg.wait_for_timeout(900)
                items = await pg.evaluate(
                    """() => {
                      const out=[];
                      const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT,{acceptNode:n=>{
                        const p=n.parentElement; if(!p)return 2;
                        if(['SCRIPT','STYLE'].includes(p.tagName))return 2;
                        return 1;}});
                      let n; while((n=w.nextNode())){const v=n.nodeValue.trim();
                        if(v&&/[\\u4e00-\\u9fff]/.test(v))out.push(v.slice(0,100));}
                      return [...new Set(out)];
                    }""")
                report.append(f"\n===== {u} ({len(items)}) =====")
                report.extend(items)
            except Exception as e:
                report.append(f"\n===== {u} ERROR {e}")
        path = os.path.join(OUT, "i18n_print_en.txt")
        open(path, "w", encoding="utf-8").write("\n".join(report))
        print("written", path)
        await br.close()

asyncio.run(main())
