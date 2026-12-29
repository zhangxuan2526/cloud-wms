#!/usr/bin/env python3
"""英文模式残留中文审计：逐页/抽屉收集含 CJK 的可见文本与占位符。

用法：
    python3 i18n_audit.py            # 登录后切 en，遍历
    python3 i18n_audit.py --zh       # 切 zh（对照）
输出：screens_v3/i18n_residual_<lang>.txt
"""
import asyncio
import os
import re
import sys

from playwright.async_api import async_playwright

BASE = os.environ.get("AUDIT_BASE") or "http://127.0.0.1:8130"
OUT = os.environ.get("AUDIT_OUT") or "/tmp/wmstest/screens_v3"
CJK = re.compile(r"[一-鿿]")

PAGES = [
    ("home", "go('home')"),
    ("asn", "go('asn')"),
    ("order", "go('order')"),
    ("ship", "go('ship')"),
    ("settle", "go('settle')"),
    ("invq", "go('invq')"),
    ("invlog", "go('invlog')"),
    ("users", "go('users')"),
    ("audit", "go('audit')"),
]


async def collect(pg, label, out):
    """收集当前 DOM 里所有可见 CJK 文本（含 placeholder/option/title）。"""
    data = await pg.evaluate(
        """() => {
          const res = [];
          const vis = el => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          };
          const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
            acceptNode(n){
              const p = n.parentElement;
              if (!p) return NodeFilter.FILTER_REJECT;
              if (['SCRIPT','STYLE','TEXTAREA'].includes(p.tagName)) return NodeFilter.FILTER_REJECT;
              if (p.closest('.no-i18n')) return NodeFilter.FILTER_REJECT;
              return NodeFilter.FILTER_ACCEPT;
            }
          });
          let n;
          while ((n = walk.nextNode())) {
            const v = n.nodeValue.trim();
            if (v && /[\\u4e00-\\u9fff]/.test(v)) {
              const p = n.parentElement;
              res.push({k:'text', tag:p.tagName.toLowerCase(), cls:(p.className||'').toString().slice(0,40), v:v.slice(0,120)});
            }
          }
          document.querySelectorAll('input[placeholder],textarea[placeholder]').forEach(el=>{
            if (el.placeholder && /[\\u4e00-\\u9fff]/.test(el.placeholder))
              res.push({k:'ph', tag:el.tagName.toLowerCase(), cls:(el.className||'').toString().slice(0,40), v:el.placeholder.slice(0,120)});
          });
          document.querySelectorAll('option').forEach(el=>{
            if (el.textContent && /[\\u4e00-\\u9fff]/.test(el.textContent))
              res.push({k:'opt', tag:'option', cls:'', v:el.textContent.trim().slice(0,120)});
          });
          document.querySelectorAll('[title]').forEach(el=>{
            if (el.title && /[\\u4e00-\\u9fff]/.test(el.title))
              res.push({k:'title', tag:el.tagName.toLowerCase(), cls:(el.className||'').toString().slice(0,40), v:el.title.slice(0,120)});
          });
          return res;
        }"""
    )
    out.append(f"\n===== {label} =====")
    seen = set()
    for item in data:
        key = (item["k"], item["v"])
        if key in seen:
            continue
        seen.add(key)
        out.append(f"[{item['k']}] <{item['tag']} class='{item['cls']}'> {item['v']}")


async def main():
    lang = "zh" if "--zh" in sys.argv else "en"
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path="/usr/local/bin/chromium", args=["--no-sandbox"])
        ctx = await br.new_context(viewport={"width": 1600, "height": 1000})
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(BASE + "/", wait_until="domcontentloaded")
        await pg.fill("#username", "admin")
        await pg.fill("#password", "admin123")
        await pg.click("#loginForm button")
        await pg.wait_for_timeout(1200)
        try:
            await pg.click(".desk-tile.wms", timeout=6000)
        except Exception:
            pass
        await pg.wait_for_selector("#app:not(.hidden)", timeout=15000)
        # 切语言
        await pg.evaluate(
            f"""() => {{
              localStorage.setItem('wms_lang','{lang}');
              document.cookie='lang={lang};path=/;max-age=31536000';
            }}"""
        )
        await pg.reload()
        await pg.wait_for_timeout(1500)
        try:
            await pg.click(".desk-tile.wms", timeout=6000)
            await pg.wait_for_selector("#app:not(.hidden)", timeout=15000)
        except Exception:
            pass

        out = [f"# residual CJK audit lang={lang}"]
        for name, js in PAGES:
            try:
                await pg.evaluate(js)
                await pg.wait_for_timeout(900)
                await collect(pg, name, out)
            except Exception as e:
                out.append(f"\n===== {name} ERROR {e}")

        # 抽屉：新建入库
        try:
            await pg.evaluate("ACT.newin()")
            await pg.wait_for_timeout(900)
            await collect(pg, "drawer_new_in", out)
            await pg.fill("#v3_spu", "SPU-1001")
            await pg.click('[data-v3="loadspu"]')
            await pg.wait_for_timeout(800)
            await collect(pg, "drawer_in_matrix", out)
            await pg.click('[data-act="closeDrawer"]')
            await pg.wait_for_timeout(300)
        except Exception as e:
            out.append(f"\n===== newin ERROR {e}")

        # 粘贴导入
        try:
            await pg.evaluate("ACT.newout()")
            await pg.wait_for_timeout(800)
            await pg.click('[data-v3="paste"]')
            await pg.wait_for_timeout(700)
            await pg.fill("#im_text", "Item\tColor\tSize\tQty\nSPU-1001-01\tBlack\tM\t10\nCotton Tee\tNavy\tL\t5")
            await pg.click('[data-v3="imread"]')
            await pg.wait_for_timeout(1200)
            await collect(pg, "drawer_import", out)
            await pg.click('[data-act="closeDrawer"]')
            await pg.wait_for_timeout(300)
        except Exception as e:
            out.append(f"\n===== import ERROR {e}")

        # 出库矩阵（载入款式后每格带「在库」，最容易漏）
        try:
            await pg.evaluate("ACT.newout()")
            await pg.wait_for_timeout(700)
            await pg.fill("#v3_spu", "SPU-1001")
            await pg.click('[data-v3="loadspu"]')
            await pg.wait_for_timeout(1000)
            await collect(pg, "drawer_out_matrix", out)
            await pg.click('[data-v3="toggleNewSpu"]')
            await pg.wait_for_timeout(400)
            await collect(pg, "drawer_out_newstyle", out)
            await pg.click('[data-act="closeDrawer"]')
            await pg.wait_for_timeout(300)
        except Exception as e:
            out.append(f"\n===== out_matrix ERROR {e}")

        # 入库详情
        try:
            await pg.evaluate("go('asn')")
            await pg.wait_for_timeout(900)
            await pg.click("#page .wt tbody tr:first-child .link")
            await pg.wait_for_timeout(900)
            await collect(pg, "drawer_asn_detail", out)
            await pg.click('[data-act="closeDrawer"]')
            await pg.wait_for_timeout(300)
        except Exception as e:
            out.append(f"\n===== asn_detail ERROR {e}")

        # 出库详情
        try:
            await pg.evaluate("go('order')")
            await pg.wait_for_timeout(900)
            await pg.click("#page .wt tbody tr:first-child .link")
            await pg.wait_for_timeout(900)
            await collect(pg, "drawer_order_detail", out)
            await pg.click('[data-act="closeDrawer"]')
            await pg.wait_for_timeout(300)
        except Exception as e:
            out.append(f"\n===== order_detail ERROR {e}")

        # 发运抽屉
        try:
            await pg.evaluate("go('ship')")
            await pg.wait_for_timeout(900)
            await pg.evaluate("ACT.newship()")
            await pg.wait_for_timeout(900)
            await collect(pg, "drawer_ship", out)
            await pg.click('[data-act="closeDrawer"]')
        except Exception as e:
            out.append(f"\n===== ship ERROR {e}")

        # 登录页（退出后）
        try:
            await pg.evaluate("logout(true)")
            await pg.wait_for_timeout(500)
            await collect(pg, "login", out)
        except Exception as e:
            out.append(f"\n===== login ERROR {e}")

        if errs:
            out.append("\n# pageerrors:\n" + "\n".join(errs[:20]))

        path = os.path.join(OUT, f"i18n_residual_{lang}.txt")
        with open(path, "w", encoding="utf-8") as f:
            f.write("\n".join(out))
        print("written", path, "lines:", len(out))
        await br.close()


if __name__ == "__main__":
    asyncio.run(main())
