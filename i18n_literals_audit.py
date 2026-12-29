#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""静态审计：源码里所有可能渲染到页面的中文字面量，英文模式下能不能翻成英文。

做法：
  1. 从 static/*.js 里抽出所有字符串 / 模板字符串（去掉注释），只留含中文的；
     模板里的 ${...} 用 12 占位，模拟真实渲染出来的样子。
  2. 把候选交给 v3_i18n.js 的 translate()（node 里加载，localStorage= en）。
  3. translate() 返回 null 的，就是英文模式下会直接露出中文的地方。

跑法： python3 i18n_literals_audit.py
退出码非 0 表示还有漏网的中文。
"""
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
JS_DIR = os.path.join(HERE, "static")
CJK = re.compile(r"[\u4e00-\u9fff]")


def strip_comments(src):
    out = []
    i, n = 0, len(src)
    state = None          # None / 'line' / 'block' / 'sq' / 'dq' / 'tpl'
    while i < n:
        ch = src[i]
        nxt = src[i + 1] if i + 1 < n else ""
        if state is None:
            if ch == "/" and nxt == "/":
                state = "line"
                i += 2
                continue
            if ch == "/" and nxt == "*":
                state = "block"
                i += 2
                continue
            if ch == "'":
                state = "sq"
            elif ch == '"':
                state = "dq"
            elif ch == "`":
                state = "tpl"
            out.append(ch)
            i += 1
            continue
        if state == "line":
            if ch == "\n":
                state = None
                out.append(ch)
            i += 1
            continue
        if state == "block":
            if ch == "*" and nxt == "/":
                state = None
                i += 2
                continue
            i += 1
            continue
        # inside a literal: keep everything (so we can extract it later)
        out.append(ch)
        if ch == "\\":
            if i + 1 < n:
                out.append(src[i + 1])
            i += 2
            continue
        if (state == "sq" and ch == "'") or (state == "dq" and ch == '"') or (state == "tpl" and ch == "`"):
            state = None
        i += 1
    return "".join(out)


LIT = re.compile(r"`(?:\\.|[^`\\])*`|'(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\"")


def candidates(path):
    src = strip_comments(open(path, encoding="utf-8").read())
    seen, out = set(), []
    for m in LIT.finditer(src):
        raw = m.group(0)[1:-1]
        if not CJK.search(raw):
            continue
        # ${...} -> 12（模拟渲染），重复几次以处理简单嵌套
        text = raw
        for _ in range(4):
            text = re.sub(r"\$\{[^{}]*\}", "12", text)
        text = text.replace("\\n", "\n").replace("\\'", "'").replace('\\"', '"')
        if not CJK.search(text):
            continue
        for line in text.split("\n"):
            line = line.strip()
            if line and CJK.search(line) and line not in seen:
                seen.add(line)
                out.append(line)
    return out


NODE = r"""
const fs = require('fs');
const path = process.argv[2];
const cands = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
global.window = {};
global.document = {
  readyState: 'complete',
  title: '',
  cookie: 'lang=en',
  documentElement: { setAttribute() {} },
  body: null,
  addEventListener() {},
  createTreeWalker() { return { nextNode() { return false; } }; },
  querySelectorAll() { return []; }
};
global.NodeFilter = { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1 };
global.MutationObserver = function () { this.observe = function () {}; };
Object.defineProperty(globalThis, 'localStorage', {
  value: { store: { wms_lang: 'en' }, getItem(k) { return this.store[k] || null; }, setItem(k, v) { this.store[k] = v; } },
  configurable: true
});
global.setTimeout = () => 0;
global.clearTimeout = () => {};
eval(fs.readFileSync(path, 'utf8'));
const tr = global.window.__v3Translate;
if (typeof tr !== 'function') { console.error('translate() not exposed'); process.exit(2); }
const miss = [];
for (const c of cands) {
  let out = null;
  try { out = tr(c); } catch (e) { out = null; }
  if (out == null || /[\u4e00-\u9fff]/.test(out)) miss.push([c, out]);
}
process.stdout.write(JSON.stringify(miss));
"""


def main():
    # 只扫 index.html 真正加载的脚本；app.js / i18n.js 等旧文件已不参与渲染。
    files = [os.path.join(JS_DIR, f) for f in ("wms.js", "wms_v3.js", "v4.js", "scan1d.js")]
    files.append(os.path.join(HERE, "templates", "index.html"))
    allc = []
    origin = {}
    for f in files:
        if f.endswith(".js"):
            for c in candidates(f):
                if c not in origin:
                    origin[c] = os.path.basename(f)
                allc.append(c)
        else:
            html = open(f, encoding="utf-8").read()
            for m in re.finditer(r">([^<>{}]*[\u4e00-\u9fff][^<>{}]*)<", html):
                t = m.group(1).strip()
                if t and t not in origin:
                    origin[t] = "index.html"
                    allc.append(t)
    allc = sorted(set(allc))
    open("/tmp/_i18n_cands.json", "w", encoding="utf-8").write(json.dumps(allc, ensure_ascii=False))
    open("/tmp/_i18n_check.js", "w", encoding="utf-8").write(NODE)
    res = subprocess.run([sys.executable and "node", "/tmp/_i18n_check.js",
                          os.path.join(JS_DIR, "v3_i18n.js"), "/tmp/_i18n_cands.json"],
                         capture_output=True, text=True)
    if res.returncode != 0:
        print(res.stdout, res.stderr)
        return 2
    miss = json.loads(res.stdout)
    print("候选中文串：%d   英文模式下仍露中文：%d" % (len(allc), len(miss)))
    for c, out in miss:
        print("  [%s] %s%s" % (origin.get(c, "?"), c, "" if out is None else "  -> " + str(out)))
    with open(os.path.join(HERE, "i18n_literals_missing.txt"), "w", encoding="utf-8") as fh:
        for c, out in miss:
            fh.write("%s\t%s\n" % (origin.get(c, "?"), c))
    return 0 if not miss else 1


if __name__ == "__main__":
    sys.exit(main())
