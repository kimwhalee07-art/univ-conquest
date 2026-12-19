#!/usr/bin/env python3
"""로컬 프리뷰 스크린샷 + 콘솔 에러/가로 넘침 점검"""
import sys, json, os
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/index.html"
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "shots")
os.makedirs(OUT, exist_ok=True)

def run(browser, name, w, h, mobile=False):
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1,
                              is_mobile=mobile, has_touch=mobile)
    page = ctx.new_page()
    logs = []
    page.on("console", lambda m: logs.append((m.type, m.text)) if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: logs.append(("pageerror", str(e))))
    page.goto(URL, wait_until="networkidle")
    page.wait_for_timeout(1200)
    page.screenshot(path=os.path.join(OUT, f"local_{name}_main.png"))
    info = page.evaluate("""() => ({
      sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
      sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight,
      zones: document.querySelectorAll('#seoulMap path.zone').length,
      pins: document.querySelectorAll('.hq-pin').length,
      clusters: document.querySelectorAll('.battle-cluster').length,
      frame: (()=>{const r=document.getElementById('mapFrame').getBoundingClientRect(); return [Math.round(r.width),Math.round(r.height)]})(),
      fonts: [...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family).slice(0,6)
    })""")
    print(name, json.dumps(info, ensure_ascii=False))
    print(name, "console:", logs[:10])
    ctx.close()

with sync_playwright() as p:
    b = p.chromium.launch()
    run(b, "desktop", 1440, 900)
    run(b, "mobile", 390, 844, mobile=True)
    b.close()
