#!/usr/bin/env python3
"""대학점령 피드백 4종 반영 검수 — 데스크톱 1440×900 / 모바일 390×844 (실제 URL)
1) 크림 페이퍼 색감 · 명암비  2) 지도 확대·이동(+ - ⟲, 휠/드래그/핀치)
3) 교전 ⚔️·미니 게이지 구역 폴리곤 clipPath 안으로 제한  4) 대학 이름표 지도 바깥 배치 + 지시선 + 클릭 연결
"""
import sys, json, os
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "https://univ-conquest.vercel.app/"
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "shots")
os.makedirs(OUT, exist_ok=True)
TAG = sys.argv[2] if len(sys.argv) > 2 else "live_r2"
results = []


def ok(name, cond, extra=""):
    results.append({"name": name, "pass": bool(cond), "extra": extra})
    print(("PASS " if cond else "FAIL ") + name + ((" | " + str(extra)) if extra != "" else ""))


def shot(page, name):
    p = os.path.join(OUT, name + ".png")
    page.screenshot(path=p)
    print("shot", p)


def attach(page, logs):
    page.on("console", lambda m: logs.append(f"{m.type}: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: logs.append("pageerror: " + str(e)))
    page.on("requestfailed", lambda r: logs.append("requestfailed: " + r.url))


PALETTE_JS = """() => {
  const parse = (c) => { const m = c.match(/\\d+(\\.\\d+)?/g); return m ? m.map(Number) : null; };
  const alphaOf = (c) => { const p = parse(c); return p && p.length > 3 ? p[3] : 1; };
  const effBg = (el) => { let e = el; while (e) { const c = getComputedStyle(e).backgroundColor; if (alphaOf(c) > 0.01) return c; e = e.parentElement; } return getComputedStyle(document.body).backgroundColor; };
  const lum = (c) => { const p = parse(c); if (!p) return null;
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(p[0]) + 0.7152 * f(p[1]) + 0.0722 * f(p[2]); };
  const cr = (a, b) => { const la = lum(a), lb = lum(b); const hi = Math.max(la, lb), lo = Math.min(la, lb); return (hi + 0.05) / (lo + 0.05); };
  const pick = (sel) => document.querySelector(sel);
  const els = {
    body: document.body, topbar: pick('.topbar'), billboard: pick('.billboard'),
    season: pick('.season-chip'), timer: pick('.season-timer'),
    mapStage: pick('.map-stage'), mapFrame: pick('.map-frame'),
    mapInner: pick('.map-inner'), panel: pick('.panel'), meCard: pick('.me-card'),
    feedCard: pick('.feed-card'), feedItem: pick('.feed-list li'),
    quizBtn: pick('.big-quiz-btn'), modal: pick('.modal'), modalHead: pick('.modal-head'),
    zonePanel: pick('.zone-panel'), zoneHead: pick('.zone-panel-head'),
    rankPanel: pick('.rank-panel'), mobileBar: pick('.mobile-bar'),
    badge: pick('.uni-badge'), hint: pick('.map-hint')
  };
  const out = {};
  for (const k in els) {
    if (!els[k]) { out[k] = null; continue; }
    const cs = getComputedStyle(els[k]);
    const bg = effBg(els[k]);
    out[k] = { bg: bg, color: cs.color, lum: lum(bg) };
  }
  const crt = getComputedStyle(pick('.crt'));
  const crtOp = parseFloat(crt.opacity) || 0;
  const measure = (sel) => { const el = pick(sel); return Math.round(cr(getComputedStyle(el).color, effBg(el)) * 100) / 100; };
  const contrast = {
    bodyText: measure('.panel'),
    mutedOnPanel: measure('.panel-title small'),
    hintOnStage: measure('.map-hint'),
    badgeText: measure('.uni-badge'),
    billboardText: measure('.billboard-track'),
    timerText: measure('.season-timer'),
    panelTitle: measure('.panel-title'),
    feedText: measure('.feed-list li'),
    legendText: measure('.map-legend .lg'),
    meStatus: measure('.me-status'),
    quizSub: measure('.quiz-sub')
  };
  const emptyZones = [...document.querySelectorAll('#seoulMap path.zone')].filter(p => p.getAttribute('fill').toLowerCase() === '#faf5e8').length;
  return { out, crtOpacity: crtOp, crtBg: crt.backgroundImage, contrast, emptyZones,
           bodyLum: lum(effBg(document.body)),
           rootBg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
           rootLine: getComputedStyle(document.documentElement).getPropertyValue('--line').trim(),
           rootInk: getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() };
}"""

BADGE_JS = """() => {
  const frame = document.getElementById('mapFrame').getBoundingClientRect();
  const inner = document.getElementById('mapInner').getBoundingClientRect();
  const badges = [...document.querySelectorAll('.uni-badge')];
  const rects = badges.map(b => { const r = b.getBoundingClientRect(); const cs = getComputedStyle(b);
    return { school: b.dataset.school, text: b.textContent.trim(), x: r.left, y: r.top, w: r.width, h: r.height, fs: parseFloat(cs.fontSize), vis: r.width > 0 }; });
  let overlap = 0, overlapPairs = [];
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    if (!a.vis || !b.vis) continue;
    if (a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5) { overlap++; overlapPairs.push(a.text + '/' + b.text); }
  }
  const insideInner = rects.filter(r => r.vis && r.x < inner.right - 1 && r.x + r.w > inner.left + 1 && r.y < inner.bottom - 1 && r.y + r.h > inner.top + 1).map(r => r.text);
  const inFrame = rects.filter(r => r.vis).every(r => r.x >= frame.left - 1 && r.y >= frame.top - 1 && r.x + r.w <= frame.right + 1 && r.y + r.h <= frame.bottom + 1);
  const lines = [...document.querySelectorAll('.leader-line')].map(l => ({ x1: +l.getAttribute('x1'), y1: +l.getAttribute('y1'), x2: +l.getAttribute('x2'), y2: +l.getAttribute('y2') }));
  const linesOk = lines.length === 35 && lines.every(l => isFinite(l.x1) && isFinite(l.y1) && isFinite(l.x2) && isFinite(l.y2) && Math.hypot(l.x2 - l.x1, l.y2 - l.y1) > 5);
  const minFs = Math.min(...rects.filter(r => r.vis).map(r => r.fs));
  const minH = Math.min(...rects.filter(r => r.vis).map(r => r.h));
  const sample = rects[0];
  return { n: rects.length, vis: rects.filter(r => r.vis).length, overlap, overlapPairs, insideInner, inFrame, lines: lines.length, linesOk, minFs, minH, sample,
           frame: [frame.width, frame.height], inner: [inner.width, inner.height] };
}"""

CLUSTER_JS = """() => {
  const cs = [...document.querySelectorAll('#seoulMap .battle-cluster-svg')];
  const detail = cs.map(g => {
    const zoneId = g.dataset.zone;
    const cp = g.getAttribute('clip-path') || '';
    const m = cp.match(/url\\(#(.+)\\)/);
    const clipEl = m ? document.getElementById(m[1]) : null;
    const clipPathEl = clipEl ? clipEl.querySelector('path') : null;
    const zonePath = document.querySelector('#seoulMap path.zone[data-zone="' + zoneId + '"]');
    const sameD = !!(clipPathEl && zonePath && clipPathEl.getAttribute('d') === zonePath.getAttribute('d'));
    // 렌더된 도형(bbox)이 구역 바운딩박스 밖으로 얼마나 나가는지 '클립 전' 기준으로 참고만 측정
    const bb = g.getBBox(); const zb = zonePath.getBBox();
    return { zoneId, hasClip: !!clipEl, sameD, bbox: [Math.round(bb.x), Math.round(bb.y), Math.round(bb.width), Math.round(bb.height)], zoneBBox: [Math.round(zb.x), Math.round(zb.y), Math.round(zb.width), Math.round(zb.height)] };
  });
  return { n: cs.length, allClipped: detail.every(d => d.hasClip && d.sameD), detail };
}"""


def check_common(page, prefix, logs):
    info = page.evaluate("""() => ({
      sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
      zones: document.querySelectorAll('#seoulMap path.zone').length,
      dots: document.querySelectorAll('#seoulMap .hq-dot').length,
      clusters: document.querySelectorAll('#seoulMap .battle-cluster-svg').length,
      labelsVisible: document.querySelectorAll('#seoulMap text.zone-label:not(.hidden)').length,
      fonts: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family + ':' + f.weight),
      galmuri: document.fonts.check('12px Galmuri11')
    })""")
    ok(prefix + " zones 45 / dots+clusters = 35", info["zones"] == 45 and info["dots"] + info["clusters"] == 35, f"{info['zones']}/{info['dots']}+{info['clusters']}")
    ok(prefix + " no horizontal overflow", info["sw"] == info["cw"], f"{info['sw']}/{info['cw']}")
    ok(prefix + " Galmuri11 loaded", info["galmuri"], info["fonts"][:3])
    ok(prefix + " console errors 0", len(logs) == 0, logs[:3])
    return info


def palette_checks(page, prefix):
    p = page.evaluate(PALETTE_JS)
    ok(prefix + " root tokens cream paper", p["rootBg"].upper() == "#F4EFE0" and p["rootLine"].upper() == "#2B2520" and p["rootInk"].upper() == "#1E1A16", f"{p['rootBg']} / {p['rootLine']} / {p['rootInk']}")
    # 어두운 네이비 잔재 없음: 주요 크림 면의 밝기(휘도) 확인
    navy = []
    for k in ["topbar", "billboard", "season", "timer", "mapStage", "mapFrame", "mapInner", "panel", "meCard", "feedCard", "feedItem", "quizBtn", "modal", "modalHead", "zonePanel", "zoneHead", "rankPanel", "badge"]:
        v = p["out"].get(k)
        if not v:
            continue
        # background-color가 transparent(rgba(0,0,0,0))인 요소는 그라디언트 배경 → 별도 판정에서 제외
        if v["bg"] == "rgba(0, 0, 0, 0)":
            continue
        if v["lum"] is not None and v["lum"] < 0.66:
            navy.append((k, v["bg"], round(v["lum"], 3)))
    ok(prefix + " all main surfaces are cream/light (no dark navy left)", len(navy) == 0, navy)
    ok(prefix + " body background #F4EFE0", p["bodyLum"] is not None and p["bodyLum"] > 0.82, round(p["bodyLum"] or -1, 3))
    ok(prefix + " map empty land #FAF5E8", p["emptyZones"] >= 30, p["emptyZones"])
    # CRT 스캔라인 연하게 (0.01~0.02 수준)
    import re
    m = re.search(r"rgba?\([^)]*?,\s*([0-9.]+)\)", p["crtBg"] or "")
    alpha = float(m.group(1)) if m else 1.0
    eff = alpha * p["crtOpacity"]
    ok(prefix + " CRT scanline subtle (alpha*opacity ~0.01-0.02)", eff <= 0.03, f"alpha={alpha} opacity={p['crtOpacity']} eff={eff:.4f}")
    worst = min(p["contrast"].items(), key=lambda kv: kv[1])
    ok(prefix + " text contrast >= 4.5 on key text", all(v >= 4.5 for v in p["contrast"].values()), {k: round(v, 2) for k, v in p["contrast"].items()})
    return p


def badge_checks(page, prefix):
    b = page.evaluate(BADGE_JS)
    ok(prefix + " 35 external badges visible", b["n"] == 35 and b["vis"] == 35, f"{b['n']}/{b['vis']}")
    ok(prefix + " badges sit OUTSIDE the map (not over zones)", len(b["insideInner"]) == 0, b["insideInner"])
    ok(prefix + " badges do not overlap each other", b["overlap"] == 0, b["overlapPairs"][:4])
    ok(prefix + " badges inside the map frame", b["inFrame"], b["frame"])
    ok(prefix + " badge font >= 14px & height >= 30px", b["minFs"] >= 14 and b["minH"] >= 30, f"fs={b['minFs']} h={b['minH']}")
    ok(prefix + " 35 leader lines connect badges->dots", b["lines"] == 35 and b["linesOk"], b["lines"])
    return b


with sync_playwright() as p:
    b = p.chromium.launch()

    # ================= DESKTOP 1440×900 =================
    ctx = b.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
    page = ctx.new_page()
    logs = []
    attach(page, logs)
    page.goto(URL, wait_until="networkidle")
    page.wait_for_timeout(1200)
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(300)
    shot(page, TAG + "_desktop_main")
    info = check_common(page, "desktop", logs)
    ok("desktop zones labels visible >= 25", info["labelsVisible"] >= 25, info["labelsVisible"])
    palette_checks(page, "desktop")
    badge_checks(page, "desktop")

    # ---- 3) 교전 클러스터 clipPath ----
    cj = page.evaluate(CLUSTER_JS)
    ok("desktop 8 contested clusters, all clipped to own zone polygon", cj["n"] == 8 and cj["allClipped"], cj["detail"])
    # 클러스터 도형이 구역 경계 밖으로 삐져나오지 않는지: 클립 전 bbox가 구역 bbox를 벗어나는 비율 참고 출력
    ok("desktop clusters have data-zone for tap", page.evaluate("[...document.querySelectorAll('#seoulMap .battle-cluster-svg')].every(g => !!g.dataset.zone)"))

    # ---- 4) 바깥 이름표 클릭 → 구역 상세 ----
    page.locator('.uni-badge[data-school="yonsei"]').click()
    page.wait_for_timeout(450)
    ok("desktop badge click opens zone detail", page.evaluate("document.getElementById('zonePanel').classList.contains('open')") and "신촌" in page.inner_text("#zonePanelTitle"), page.inner_text("#zonePanelTitle"))
    shot(page, TAG + "_desktop_badge_zone_panel")
    page.evaluate("document.getElementById('zonePanelClose').click()")
    page.wait_for_timeout(250)

    # ---- 2) 확대/이동 ----
    z0 = page.evaluate("UnivApp.getZoom()")
    ok("desktop zoom starts 100%", abs(z0["scale"] - 1) < 1e-6, z0)
    page.click("#zoomIn")
    page.wait_for_timeout(200)
    z1 = page.evaluate("UnivApp.getZoom()")
    ok("desktop + button zooms in (160%)", z1["scale"] > 1.4 and "160%" in page.inner_text("#zoomLevel"), page.inner_text("#zoomLevel"))
    shot(page, TAG + "_desktop_zoom160")
    page.click("#zoomIn")
    page.wait_for_timeout(250)
    z2 = page.evaluate("UnivApp.getZoom()")
    ok("desktop + again -> 256%", z2["scale"] > 2.4, page.inner_text("#zoomLevel"))
    shot(page, TAG + "_desktop_zoom256")
    # 최대 3.5x~4x
    for _ in range(6):
        page.click("#zoomIn")
        page.wait_for_timeout(40)
    zmax = page.evaluate("UnivApp.getZoom()")
    ok("desktop max zoom 3.5~4x", 3.5 <= zmax["scale"] <= 4.0, round(zmax["scale"], 2))
    page.click("#zoomReset")
    page.wait_for_timeout(200)
    ok("desktop reset -> 100% / tx=ty=0", page.evaluate("UnivApp.getZoom()") == {"scale": 1, "tx": 0, "ty": 0} and page.inner_text("#zoomLevel") == "100%")

    # 드래그 팬(확대 상태) + 오작동 방지
    page.click("#zoomIn")
    page.wait_for_timeout(150)
    box = page.locator("#mapFrame").bounding_box()
    cx, cy = box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.5
    before = page.evaluate("UnivApp.getZoom()")
    page.mouse.move(cx, cy)
    page.mouse.down()
    page.mouse.move(cx - 150, cy - 90, steps=8)
    page.mouse.up()
    page.wait_for_timeout(250)
    after = page.evaluate("UnivApp.getZoom()")
    ok("desktop drag pans zoomed map", abs(after["tx"] - before["tx"]) > 50 or abs(after["ty"] - before["ty"]) > 50, f"{round(before['tx'])},{round(before['ty'])} -> {round(after['tx'])},{round(after['ty'])}")
    ok("desktop drag (>6px) does NOT open zone panel", not page.evaluate("document.getElementById('zonePanel').classList.contains('open')"))
    # 작은 흔들림(3px) 탭은 정상 클릭으로 인정
    pt = page.evaluate("(()=>{const r=document.querySelector('path[data-zone=\"gangseo\"]').getBoundingClientRect(); return {x:r.left+r.width*0.45, y:r.top+r.height*0.55};})()")
    # 클릭 좌표가 화면 안에 있는지 보정
    px = min(max(pt["x"], box["x"] + 30), box["x"] + box["width"] - 30)
    py = min(max(pt["y"], box["y"] + 30), box["y"] + box["height"] - 30)
    page.click("#zoomReset")
    page.wait_for_timeout(150)
    pt = page.evaluate("(()=>{const r=document.querySelector('path[data-zone=\"gangseo\"]').getBoundingClientRect(); return {x:r.left+r.width*0.5, y:r.top+r.height*0.5};})()")
    page.mouse.move(pt["x"], pt["y"])
    page.mouse.down()
    page.mouse.move(pt["x"] + 3, pt["y"] + 2)
    page.mouse.up()
    page.wait_for_timeout(300)
    ok("desktop small tap jitter (<=6px) still opens zone", page.evaluate("document.getElementById('zonePanel').classList.contains('open')"), page.inner_text("#zonePanelTitle"))
    page.evaluate("document.getElementById('zonePanelClose').click()")
    page.wait_for_timeout(200)
    # 휠 확대
    page.mouse.move(cx, cy)
    page.mouse.wheel(0, -300)
    page.wait_for_timeout(250)
    zw = page.evaluate("UnivApp.getZoom()")
    ok("desktop mouse wheel zooms", zw["scale"] > 1.2, round(zw["scale"], 2))
    page.click("#zoomReset")
    page.wait_for_timeout(150)

    # 확대 시 선명도(벡터 SVG 유지) — path는 SVG, zoom은 CSS transform scale
    ok("desktop zoom uses vector SVG transform", page.evaluate("getComputedStyle(document.getElementById('mapZoom')).transform.includes('matrix')"), "")

    # 나머지 크림 모달·패널 스크린샷
    page.evaluate("UnivApp.openZonePanel('gwanak')")
    page.wait_for_timeout(400)
    shot(page, TAG + "_desktop_zone_panel")
    page.evaluate("document.getElementById('zonePanelClose').click()")
    page.wait_for_timeout(200)
    page.click("#rankBtn")
    page.wait_for_timeout(400)
    shot(page, TAG + "_desktop_rank")
    page.click("#rankPanelClose")
    page.wait_for_timeout(200)
    page.click("#profileBtn")
    page.wait_for_timeout(400)
    shot(page, TAG + "_desktop_login")
    page.click("#authCloseBtn")
    page.wait_for_timeout(200)
    page.click("#quizBtn")
    page.wait_for_timeout(400)
    shot(page, TAG + "_desktop_quiz")
    page.evaluate("UnivApp.closeModal()")
    page.wait_for_timeout(200)
    ok("desktop console errors still 0", len(logs) == 0, logs[:3])
    ctx.close()

    # ================= MOBILE 390×844 =================
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    logs2 = []
    attach(page, logs2)
    page.goto(URL, wait_until="networkidle")
    page.wait_for_timeout(1200)
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(300)
    shot(page, TAG + "_mobile_main")
    check_common(page, "mobile", logs2)
    palette_checks(page, "mobile")
    bm = badge_checks(page, "mobile")
    cjm = page.evaluate(CLUSTER_JS)
    ok("mobile 8 contested clusters clipped to zone polygon", cjm["n"] == 8 and cjm["allClipped"], cjm["n"])
    zbtns = page.evaluate("""() => ['zoomIn','zoomOut','zoomReset'].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return [id, Math.round(r.width), Math.round(r.height), r.x >= 0 && r.x + r.width <= innerWidth && r.y >= 0 && r.y + r.height <= innerHeight]; })""")
    ok("mobile + / - / reset buttons visible & >=34px touch", all(z[1] >= 34 and z[2] >= 34 and z[3] for z in zbtns), zbtns)

    # 이름표 탭 → 하단 시트
    page.locator('.uni-badge[data-school="yonsei"]').tap()
    page.wait_for_timeout(500)
    ok("mobile badge tap opens bottom sheet", page.evaluate("document.getElementById('zonePanel').classList.contains('open')") and "신촌" in page.inner_text("#zonePanelTitle"), page.inner_text("#zonePanelTitle"))
    shot(page, TAG + "_mobile_badge_panel")
    page.evaluate("document.getElementById('zonePanelClose').click()")
    page.wait_for_timeout(300)

    # + 버튼 두 번 → 256%
    page.tap("#zoomIn")
    page.wait_for_timeout(180)
    page.tap("#zoomIn")
    page.wait_for_timeout(350)
    zm = page.evaluate("UnivApp.getZoom()")
    ok("mobile + button zoom works (256%)", zm["scale"] > 2.4, page.inner_text("#zoomLevel"))
    shot(page, TAG + "_mobile_zoom256")
    # 두 손가락 핀치 (CDP 터치)
    try:
        cdp = ctx.new_cdp_session(page)
        fbox = page.locator("#mapFrame").bounding_box()
        fx, fy = fbox["x"] + fbox["width"] / 2, fbox["y"] + fbox["height"] / 2

        def touch(tp, pts):
            cdp.send("Input.dispatchTouchEvent", {"type": tp, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(pts)]})

        touch("touchStart", [(fx - 25, fy), (fx + 25, fy)])
        for k in range(1, 5):
            touch("touchMove", [(fx - 25 - k * 10, fy), (fx + 25 + k * 10, fy)])
            page.wait_for_timeout(30)
        touch("touchEnd", [])
        page.wait_for_timeout(300)
        zp = page.evaluate("UnivApp.getZoom()")
        ok("mobile two-finger pinch zooms", zp["scale"] > zm["scale"] * 1.1, f"{round(zm['scale'],2)} -> {round(zp['scale'],2)}")
        shot(page, TAG + "_mobile_pinch")
    except Exception as e:
        ok("mobile two-finger pinch zooms", False, str(e))
    # 한 손가락 드래그 팬 (터치) + 탭 오작동 방지
    try:
        cdp = ctx.new_cdp_session(page)
        before = page.evaluate("UnivApp.getZoom()")
        sx, sy = fx, fy
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": sx, "y": sy, "id": 0}]})
        for k in range(1, 6):
            cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": sx - k * 10, "y": sy - k * 6, "id": 0}]})
            page.wait_for_timeout(25)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        page.wait_for_timeout(300)
        after = page.evaluate("UnivApp.getZoom()")
        ok("mobile one-finger drag pans map", abs(after["tx"] - before["tx"]) > 20 or abs(after["ty"] - before["ty"]) > 20, f"{round(before['tx'])},{round(before['ty'])} -> {round(after['tx'])},{round(after['ty'])}")
        ok("mobile drag does NOT open zone sheet", not page.evaluate("document.getElementById('zonePanel').classList.contains('open')"))
    except Exception as e:
        ok("mobile one-finger drag pans map", False, str(e))
    page.tap("#zoomReset")
    page.wait_for_timeout(250)
    ok("mobile reset -> 100%", page.evaluate("UnivApp.getZoom()")["scale"] == 1 and page.inner_text("#zoomLevel") == "100%", page.inner_text("#zoomLevel"))
    # 구역 화면 탭 → 하단 시트 (교전 클러스터)
    page.evaluate("UnivApp.openZonePanel('gwanak')")
    page.wait_for_timeout(400)
    shot(page, TAG + "_mobile_zone_panel")
    page.evaluate("document.getElementById('zonePanelClose').click()")
    page.wait_for_timeout(250)
    ok("mobile console errors 0", len(logs2) == 0, logs2[:3])
    ctx.close()
    b.close()

failed = [r for r in results if not r["pass"]]
print(f"\n{len(results) - len(failed)}/{len(results)} passed")
if failed:
    print("FAILED:", [f["name"] for f in failed])
sys.exit(1 if failed else 0)
