#!/usr/bin/env python3
"""아이패드 가로 한 화면 피팅 실측 — 1024×768 / 1180×820 / 1194×834 / 1440×900 / 390×844
- 세로 스크롤 0 (scrollHeight <= innerHeight), 가로 넘침 0, 지도·사이드바·푸터 경계 실측 + 스크린샷
"""
import sys, json, os
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "https://univ-conquest.vercel.app/"
TAG = sys.argv[2] if len(sys.argv) > 2 else "live"
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "shots")
os.makedirs(OUT, exist_ok=True)

VIEWPORTS = [
    ("ipad_1024x768", 1024, 768, True),
    ("ipad_1180x820", 1180, 820, True),
    ("ipad_1194x834", 1194, 834, True),
    ("ipad_safari_1180x720", 1180, 720, True),
    ("desktop_1440x900", 1440, 900, False),
    ("mobile_390x844", 390, 844, True),
]

MEASURE = """() => {
  const r = el => { if(!el) return null; const b = el.getBoundingClientRect(); return {x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height),bottom:Math.round(b.bottom),right:Math.round(b.right)}; };
  const q = s => document.querySelector(s);
  const de = document.documentElement;
  const overflow = [];
  document.querySelectorAll('body *').forEach(el => {
    if (el.closest('.zone-panel, .rank-panel, .modal-layer, .map-overlay, .map-fx, .crt, .toast-root, .gu-focus-view, .badge-band')) return;
    const b = el.getBoundingClientRect();
    if (b.width === 0 || b.height === 0) return;
    if (b.bottom > window.innerHeight + 1 || b.right > window.innerWidth + 1) {
      const cs = getComputedStyle(el);
      if (cs.position === 'fixed' || cs.visibility === 'hidden' || cs.display === 'none') return;
      overflow.push((el.id ? '#'+el.id : el.className && typeof el.className === 'string' ? '.'+el.className.split(' ')[0] : el.tagName) + ':' + Math.round(b.bottom) + ',' + Math.round(b.right));
    }
  });
  return {
    innerW: window.innerWidth, innerH: window.innerHeight,
    sw: de.scrollWidth, sh: de.scrollHeight, cw: de.clientWidth, ch: de.clientHeight,
    scrollY: window.scrollY,
    topbar: r(q('.topbar')), topbarRow: r(q('.topbar-row')), billboard: r(q('.billboard')),
    layout: r(q('.layout')), mapStage: r(q('.map-stage')), mapToolbar: r(q('.map-toolbar')),
    mapBox: r(q('.map-box')), mapFrame: r(q('#mapFrame')), mapInner: r(q('#mapInner')),
    bandN: r(q('#bandN')), bandS: r(q('#bandS')), bandW: r(q('#bandW')), bandE: r(q('#bandE')),
    mapHint: r(q('.map-hint')), sidebar: r(q('.sidebar')),
    quizBtn: r(q('#quizBtn')), meCard: r(q('#meCard')), feedCard: r(q('.feed-card')), feedList: r(q('#feedList')), adSlot: r(q('#adSlotSidebar')),
    footer: r(q('.site-footer')),
    mobileBar: r(q('.mobile-bar')),
    zones: document.querySelectorAll('#seoulMap path.zone').length,
    badges: [...document.querySelectorAll('#seoulMap ~ *, .uni-badge')].filter(e=>e.classList && e.classList.contains('uni-badge')).length,
    bandOverflow: (()=>{ const out=[]; ['bandN','bandS','bandW','bandE'].forEach(id=>{ const b=q('#'+id); if(!b||getComputedStyle(b).display==='none') return; if(b.scrollHeight>b.clientHeight+1 || b.scrollWidth>b.clientWidth+1) out.push(id+' scroll '+b.scrollWidth+'x'+b.scrollHeight+' > '+b.clientWidth+'x'+b.clientHeight); const br=b.getBoundingClientRect(); [...b.children].forEach(c=>{const cr=c.getBoundingClientRect(); if(cr.bottom>br.bottom+1||cr.right>br.right+1||cr.top<br.top-1||cr.left<br.left-1) out.push(id+' clip:'+c.textContent.trim());}); }); return out; })(),
    overflow: overflow.slice(0, 20),
    mapFrameStyle: q('#mapFrame') ? {w: q('#mapFrame').style.width, h: q('#mapFrame').style.height} : null,
  };
}"""

def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        for name, w, h, touch in VIEWPORTS:
            ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=1, is_mobile=touch and w < 900, has_touch=touch)
            page = ctx.new_page()
            logs = []
            page.on("console", lambda m: logs.append(f"{m.type}: {m.text}") if m.type == "error" else None)
            page.on("pageerror", lambda e: logs.append("pageerror: " + str(e)))
            page.goto(URL, wait_until="networkidle")
            page.wait_for_timeout(1200)
            page.evaluate("document.fonts.ready")
            page.wait_for_timeout(300)
            info = page.evaluate(MEASURE)
            path = os.path.join(OUT, f"fit_{TAG}_{name}.png")
            page.screenshot(path=path)
            info["shot"] = path
            info["consoleErrors"] = logs[:5]
            info["vscroll"] = info["sh"] > info["innerH"] + 0
            info["hscroll"] = info["sw"] > info["innerW"] + 0
            print("==", name, w, "x", h, "vscroll=", info["vscroll"], "sh/innerH=", info["sh"], info["innerH"], "hscroll=", info["hscroll"], "errors=", len(logs))
            print(json.dumps({k: info[k] for k in ("topbar","billboard","layout","mapStage","mapBox","mapFrame","mapInner","bandN","bandS","bandW","bandE","mapHint","sidebar","quizBtn","meCard","feedCard","feedList","adSlot","footer","mobileBar","bandOverflow","overflow","mapFrameStyle")}, ensure_ascii=False))
            ctx.close()
        b.close()

if __name__ == "__main__":
    main()
