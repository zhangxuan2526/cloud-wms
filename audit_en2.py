import asyncio, re, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1]
CJK = re.compile(r'[\u4e00-\u9fff]')

async def scan(page, tag, out):
    txts = await page.evaluate("""() => {
        const res=[]; const w=document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while(w.nextNode()){const n=w.currentNode;const t=(n.textContent||'').trim();if(!t)continue;
          const el=n.parentElement;if(!el)continue;const s=getComputedStyle(el);
          if(s.display==='none'||s.visibility==='hidden'||s.opacity==='0')continue;res.push(t);}
        document.querySelectorAll('[placeholder]').forEach(e=>res.push('ph:'+e.placeholder));
        document.querySelectorAll('button,[title]').forEach(e=>{if(e.title)res.push('tt:'+e.title);});
        return res;}""")
    for t in txts:
        if CJK.search(t):
            out.setdefault(t, set()).add(tag)

async def main():
    out={}
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path="/usr/local/bin/chromium",args=["--no-sandbox","--disable-dev-shm-usage"])
        ctx=await b.new_context(viewport={"width":1500,"height":950})
        page=await ctx.new_page()
        page.set_default_timeout(8000)
        await page.goto(BASE, wait_until="domcontentloaded")
        await page.evaluate("localStorage.setItem('wms_lang','en')")
        await ctx.add_cookies([{"name":"lang","value":"en","url":BASE}])
        await page.evaluate("""async()=>{await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({username:'admin',password:'admin123'})});}""")
        await page.reload(wait_until="domcontentloaded")
        await page.wait_for_timeout(2500)
        await scan(page,"home",out)
        labels = await page.evaluate("""()=>Array.from(document.querySelectorAll('.menu a,.menu li,.menu div'))
            .map(e=>e.innerText&&e.innerText.trim()).filter(Boolean).slice(0,40)""")
        for lab in labels:
            try:
                el = page.locator(f".menu >> text={lab.split(chr(10))[0]}").first
                await el.click()
                await page.wait_for_timeout(900)
                await scan(page, lab.split("\n")[0][:16], out)
            except Exception:
                pass
        await b.close()
    print(f"共 {len(out)} 条中文残留")
    for t, w in sorted(out.items(), key=lambda x: x[0]):
        print(f"[{'/'.join(sorted(w))[:36]}] {t}")

asyncio.run(main())
