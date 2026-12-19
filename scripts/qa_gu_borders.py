#!/usr/bin/env python3
"""대학점령 3차 피드백 검수 — 서울 25개 자치구 굵은 경계선 · 자치구 대표 이름표
데스크톱 1440×900 / 모바일 390×844 (100% · 256% 확대)
"""
import sys, os, json
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "https://univ-conquest.vercel.app/"
TAG = sys.argv[2] if len(sys.argv) > 2 else "live_r3"
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "shots")
os.makedirs(OUT, exist_ok=True)

GU25 = ["강남구", "강동구", "강북구", "강서구", "관악구", "광진구", "구로구", "금천구", "노원구", "도봉구",
        "동대문구", "동작구", "마포구", "서대문구", "서초구", "성동구", "성북구", "송파구", "양천구", "영등포구",
        "용산구", "은평구", "종로구", "중구", "중랑구"]
SPLIT9 = ["서대문구", "성북구", "마포구", "노원구", "동대문구", "동작구", "광진구", "종로구", "서초구"]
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


INFO_JS = r"""() => {
  const gbs = [...document.querySelectorAll('#seoulMap path.gu-border')];
  const zones = [...document.querySelectorAll('#seoulMap path.zone')];
  const gcs = gbs.length ? getComputedStyle(gbs[0]) : null;
  const zcs = zones.length ? getComputedStyle(zones[0]) : null;
  const labels = [...document.querySelectorAll('#seoulMap text.gu-label')];
  const lbl = labels.map(el => {
    const cs = getComputedStyle(el); const b = el.getBBox();
    return { text: el.textContent, gu: el.dataset.gu || '', fs: parseFloat(cs.fontSize), fill: cs.fill, stroke: cs.stroke,
             halo: parseFloat(cs.strokeWidth), family: cs.fontFamily, hidden: el.classList.contains('hidden'),
             bbox: [b.x, b.y, b.x + b.width, b.y + b.height], y: parseFloat(el.getAttribute('y') || '0'), x: parseFloat(el.getAttribute('x') || '0') };
  });
  // 자치구 대표 라벨이 자기 자치구 폴리곤 안에 있는지 (글자 실측 bbox 기준)
  const parsePoly = d => { const n = (d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number); const p = []; for (let i = 0; i + 1 < n.length; i += 2) p.push([n[i], n[i + 1]]); return p; };
  const gpoly = {};
  (window.MAP_DATA.gu_borders || []).forEach(g => { gpoly[g.gu] = parsePoly(g.path); });
  const pip = (x, y, poly) => { let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1]; if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) ins = !ins; } return ins; };
  // 라벨 실측 bbox의 격자 표본으로 폴리곤 포함 비율 추정
  let insideAll = true, notInside = [];
  lbl.forEach(L => {
    const poly = gpoly[L.text] || gpoly[L.gu];
    if (!poly) { insideAll = false; notInside.push(L.text + ':nopoly'); return; }
    const [x0, y0, x1, y1] = L.bbox; let hit = 0, tot = 0;
    for (let i = 0; i < 12; i++) for (let j = 0; j < 5; j++) { const x = x0 + (x1 - x0) * (i + 0.5) / 12, y = y0 + (y1 - y0) * (j + 0.5) / 5; tot++; if (pip(x, y, poly)) hit++; }
    if (hit / tot < 0.94) { insideAll = false; notInside.push(L.text + ':' + Math.round(hit / tot * 100) + '%'); }
  });
  const sw = document.documentElement.scrollWidth, cw = document.documentElement.clientWidth;
  return {
    zones: zones.length,
    guBorders: gbs.length,
    guStroke: gcs ? { w: parseFloat(gcs.strokeWidth), color: gcs.stroke, fill: gcs.fill, pe: gcs.pointerEvents } : null,
    zoneStroke: zcs ? { w: parseFloat(zcs.strokeWidth), dash: zcs.strokeDasharray, color: zcs.stroke } : null,
    dots: document.querySelectorAll('#seoulMap .hq-dot').length,
    clusters: document.querySelectorAll('#seoulMap .battle-cluster-svg').length,
    zlabelsVisible: document.querySelectorAll('#seoulMap text.zone-label:not(.hidden)').length,
    guBordersAfterZones: (() => { const ch = [...document.getElementById('seoulMap').children].map(e => e.getAttribute('class') || e.tagName); return ch.indexOf('gu-border-layer') > ch.indexOf('zone-label-layer') ? false : ch.indexOf('gu-border-layer'); })(),
    labels: lbl,
    insideAll, notInside,
    sw, cw,
    galmuri: document.fonts.check('12px Galmuri11')
  };
}"""

OVERLAP_JS = r"""() => {
  const R = e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; };
  const ov = (a, b) => a[0] < b[2] - 0.5 && b[0] < a[2] - 0.5 && a[1] < b[3] - 0.5 && b[1] < a[3] - 0.5;
  const gl = [...document.querySelectorAll('#seoulMap text.gu-label')].map(e => ({ gu: e.textContent, r: R(e) }));
  const zl = [...document.querySelectorAll('#seoulMap text.zone-label:not(.hidden)')].map(e => ({ t: e.textContent, r: R(e) }));
  const cl = [...document.querySelectorAll('#seoulMap .battle-cluster-svg')].map(g => ({ id: g.dataset.zone, rects: [...g.querySelectorAll('rect')].map(R) }));
  const dots = [...document.querySelectorAll('#seoulMap .hq-dot .dot-bg')].map(R);
  const out = { guGu: [], guZone: [], guCluster: [], guDot: 0 };
  for (let i = 0; i < gl.length; i++) {
    for (let j = i + 1; j < gl.length; j++) if (ov(gl[i].r, gl[j].r)) out.guGu.push(gl[i].gu + '/' + gl[j].gu);
    for (const z of zl) if (z.t !== gl[i].gu && ov(gl[i].r, z.r)) out.guZone.push(gl[i].gu + '/' + z.t);
    for (const c of cl) for (const rc of c.rects) if (ov(gl[i].r, rc)) out.guCluster.push(gl[i].gu + '/' + c.id);
    for (const d of dots) if (ov(gl[i].r, d)) out.guDot++;
  }
  return out;
}"""


def check_all(page, prefix, logs):
    info = page.evaluate(INFO_JS)
    ok(prefix + " zones 45 / dots+clusters = 35", info["zones"] == 45 and info["dots"] + info["clusters"] == 35, f"{info['zones']}/{info['dots']}+{info['clusters']}")
    ok(prefix + " 25개 자치구 굵은 경계선 레이어 = 25", info["guBorders"] == 25, info["guBorders"])
    gs = info["guStroke"] or {}
    ok(prefix + " 자치구 경계선 stroke-width 2.5~3px · #2B2520 · 굵은 선", 2.5 <= gs.get("w", 0) <= 3.2 and gs.get("color") == "rgb(43, 37, 32)" and gs.get("pe") == "none", gs)
    zs = info["zoneStroke"] or {}
    ok(prefix + " 생활권 분할선은 얇은 점선(경계선보다 얇음)", zs.get("w", 9) <= 1.5 and zs.get("w", 9) < gs.get("w", 0) and zs.get("dash", "none") not in ("none", ""), zs)
    ok(prefix + " 자치구 경계선이 구역 위·이름표 아래 레이어", isinstance(info["guBordersAfterZones"], int) and info["guBordersAfterZones"] != False, info["guBordersAfterZones"])
    labels = info["labels"]
    texts = [L["text"] for L in labels]
    ok(prefix + " 자치구 대표 라벨 25개 = 서울 25개 자치구 전체", len(labels) == 25 and sorted(texts) == sorted(GU25), len(labels))
    vis = [L for L in labels if not L["hidden"] and (L["bbox"][2] - L["bbox"][0]) > 0]
    ok(prefix + " 자치구 대표 라벨 25개 모두 표시", len(vis) == 25, len(vis))
    splitvis = [g for g in SPLIT9 if any(L["text"] == g and not L["hidden"] for L in labels)]
    ok(prefix + " 쪼개진 9개 구 이름 전부 표시 (서대문·성북·마포·노원·동대문·동작·광진·종로·서초)", len(splitvis) == 9, splitvis)
    minfs = min(L["fs"] for L in vis) if vis else 0
    ok(prefix + " 대표 라벨 글자 크기 >= 14 (viewBox 단위)", minfs >= 14, minfs)
    ok(prefix + " 대표 라벨 크림 헤일로(#FFFDF7, >=3.5px) · Galmuri11", all(L["stroke"] == "rgb(255, 253, 247)" and L["halo"] >= 3.5 and "Galmuri11" in L["family"] for L in vis), {"halo": vis[0]["halo"] if vis else None})
    ok(prefix + " 대표 라벨이 자기 자치구 폴리곤 안에 있음", info["insideAll"], info["notInside"][:4])
    ov = page.evaluate(OVERLAP_JS)
    ok(prefix + " 대표 라벨끼리 겹침 0", len(ov["guGu"]) == 0, ov["guGu"])
    ok(prefix + " 대표 라벨 ↔ 생활권 이름표 겹침 0", len(ov["guZone"]) == 0, ov["guZone"])
    ok(prefix + " 대표 라벨 ↔ 교전 ⚔️ 클러스터 배지·게이지 겹침 0", len(ov["guCluster"]) == 0, ov["guCluster"])
    ok(prefix + " 대표 라벨 ↔ 본진 도트 겹침 0", ov["guDot"] == 0, ov["guDot"])
    ok(prefix + " 생활권 이름표 표시 >= 25개 (기존 수준 유지)", info["zlabelsVisible"] >= 25, info["zlabelsVisible"])
    ok(prefix + " no horizontal overflow", info["sw"] == info["cw"], f"{info['sw']}/{info['cw']}")
    ok(prefix + " Galmuri11 loaded", info["galmuri"], "")
    ok(prefix + " console errors 0", len(logs) == 0, logs[:3])
    return info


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
    info = check_all(page, "desktop", logs)
    # 경계선·라벨 실제 색/굵기 확인용 디테일
    page.click("#zoomIn"); page.wait_for_timeout(250)
    shot(page, TAG + "_desktop_zoom160")
    page.click("#zoomIn"); page.wait_for_timeout(300)
    shot(page, TAG + "_desktop_zoom256")
    ok("desktop zoom 256%", page.inner_text("#zoomLevel") == "256%", page.inner_text("#zoomLevel"))
    page.click("#zoomReset"); page.wait_for_timeout(200)
    # 구역 선택 → 선택 외곽선이 굵은 경계선 위 레이어에 표시
    page.evaluate("UnivApp.openZonePanel('seodaemun-ewha')"); page.wait_for_timeout(350)
    sel = page.evaluate("[...document.querySelectorAll('#seoulMap .zone-outline')].map(e => e.getAttribute('class'))")
    ok("desktop 구역 선택 시 선택 외곽선 표시(#1: zone-outline selected)", any("selected" in c for c in sel), sel)
    ok("desktop 보호막 구역 외곽선 표시(zone-outline shielded)", any("shielded" in c for c in sel), sel)
    page.evaluate("document.getElementById('zonePanelClose').click()"); page.wait_for_timeout(200)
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
    check_all(page, "mobile", logs2)
    # 256% 확대 (중앙)
    page.tap("#zoomIn"); page.wait_for_timeout(200)
    page.tap("#zoomIn"); page.wait_for_timeout(350)
    ok("mobile + 두 번 → 256%", page.inner_text("#zoomLevel") == "256%", page.inner_text("#zoomLevel"))
    shot(page, TAG + "_mobile_zoom256")
    # 256%에서 동쪽(광진·강동·성동)·서쪽(서대문·마포) 보기
    page.tap("#zoomReset"); page.wait_for_timeout(200)
    page.evaluate("UnivApp.zoomAt(UnivApp.getLayout().cw, UnivApp.getLayout().ch * 0.45, 2.56)"); page.wait_for_timeout(300)
    shot(page, TAG + "_mobile_zoom256_east")
    page.tap("#zoomReset"); page.wait_for_timeout(200)
    page.evaluate("UnivApp.zoomAt(0, UnivApp.getLayout().ch * 0.45, 2.56)"); page.wait_for_timeout(300)
    shot(page, TAG + "_mobile_zoom256_west")
    page.tap("#zoomReset"); page.wait_for_timeout(250)
    ok("mobile reset -> 100%", page.inner_text("#zoomLevel") == "100%", page.inner_text("#zoomLevel"))
    ok("mobile console errors 0", len(logs2) == 0, logs2[:3])
    ctx.close()
    b.close()

failed = [r for r in results if not r["pass"]]
print(f"\n{len(results) - len(failed)}/{len(results)} passed")
if failed:
    print("FAILED:", [f["name"] for f in failed])
sys.exit(1 if failed else 0)
