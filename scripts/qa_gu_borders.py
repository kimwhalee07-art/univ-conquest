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
    leaders: document.querySelectorAll('.leader-line, .leader-halo, .leader-svg').length,
    zlabels: document.querySelectorAll('#seoulMap text.zone-label').length,
    layerOrderOk: (() => {
      const ch = [...document.getElementById('seoulMap').children].map(e => e.getAttribute('class') || e.tagName);
      const iGu = ch.indexOf('gu-border-layer'), iGl = ch.indexOf('gu-label-layer'), iCl = ch.indexOf('cluster-layer'), iDot = ch.indexOf('hq-dot-layer');
      return iGu >= 0 && iGu < iGl && iGl < iCl && iCl < iDot && iDot === ch.length - 1;
    })(),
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
  const cl = [...document.querySelectorAll('#seoulMap .battle-cluster-svg')].map(g => ({ id: g.dataset.zone, rects: [...g.querySelectorAll('rect, text')].map(R) }));
  const dots = [...document.querySelectorAll('#seoulMap .hq-dot')].map(g => ({ id: g.dataset.school, zone: g.dataset.zone, r: R(g.querySelector('.dot-bg')) }));
  const out = { guGu: [], guCluster: [], guDot: 0, dotCluster: [] };
  for (let i = 0; i < gl.length; i++) {
    for (let j = i + 1; j < gl.length; j++) if (ov(gl[i].r, gl[j].r)) out.guGu.push(gl[i].gu + '/' + gl[j].gu);
    for (const c of cl) for (const rc of c.rects) if (ov(gl[i].r, rc)) { out.guCluster.push(gl[i].gu + '/' + c.id); break; }
    for (const d of dots) if (ov(gl[i].r, d.r)) out.guDot++;
  }
  for (const d of dots) {
    for (const c of cl) if (c.id === d.zone) {
      for (const rc of c.rects) if (ov(d.r, rc)) { out.dotCluster.push(d.id + '/' + c.id); break; }
    }
  }
  return out;
}"""


def check_all(page, prefix, logs):
    info = page.evaluate(INFO_JS)
    ok(prefix + " zones 45 / dots 35 / clusters 8", info["zones"] == 45 and info["dots"] == 35 and info["clusters"] == 8, f"{info['zones']}/{info['dots']}/{info['clusters']}")
    ok(prefix + " 지시선(leader-line) 전면 제거 = 0", info["leaders"] == 0, info["leaders"])
    ok(prefix + " 작은 동네 이름(zone-label) 전면 제거 = 0", info["zlabels"] == 0, info["zlabels"])
    ok(prefix + " 25개 자치구 굵은 경계선 레이어 = 25", info["guBorders"] == 25, info["guBorders"])
    gs = info["guStroke"] or {}
    ok(prefix + " 자치구 경계선 stroke-width 2.5~3px · #2B2520 · 굵은 선", 2.5 <= gs.get("w", 0) <= 3.2 and gs.get("color") == "rgb(43, 37, 32)" and gs.get("pe") == "none", gs)
    zs = info["zoneStroke"] or {}
    ok(prefix + " 생활권 분할 점선 전면 제거 (stroke-dasharray=none)", zs.get("dash", "none") in ("none", ""), zs)
    ok(prefix + " 레이어 순서: 자치구경계 → 구이름 → 교전클러스터 → 본진핀(최상단)", info["layerOrderOk"], info["layerOrderOk"])
    labels = info["labels"]
    texts = [L["text"] for L in labels]
    ok(prefix + " 자치구 대표 라벨 25개 = 서울 25개 자치구 전체", len(labels) == 25 and sorted(texts) == sorted(GU25), len(labels))
    vis = [L for L in labels if not L["hidden"] and (L["bbox"][2] - L["bbox"][0]) > 0]
    ok(prefix + " 자치구 대표 라벨 25개 모두 표시", len(vis) == 25, len(vis))
    splitvis = [g for g in SPLIT9 if any(L["text"] == g and not L["hidden"] for L in labels)]
    ok(prefix + " 쪼개진 9개 구 이름 전부 표시 (서대문·성북·마포·노원·동대문·동작·광진·종로·서초)", len(splitvis) == 9, splitvis)
    minfs = min(L["fs"] for L in vis) if vis else 0
    maxfs = max(L["fs"] for L in vis) if vis else 0
    ok(prefix + " 대표 라벨 글자 크기 14.5~26 (더 크게 확대)", minfs >= 14.5 and maxfs >= 24, f"min={minfs}, max={maxfs}")
    ok(prefix + " 대표 라벨 크림 헤일로(#FFFDF7, >=4.5px) · Galmuri11", all(L["stroke"] == "rgb(255, 253, 247)" and L["halo"] >= 4.5 and "Galmuri11" in L["family"] for L in vis), {"halo": vis[0]["halo"] if vis else None})
    ok(prefix + " 대표 라벨이 자기 자치구 폴리곤 안에 있음", info["insideAll"], info["notInside"][:4])
    ov = page.evaluate(OVERLAP_JS)
    ok(prefix + " 대표 라벨끼리 겹침 0", len(ov["guGu"]) == 0, ov["guGu"])
    ok(prefix + " 대표 라벨 ↔ 교전 ⚔️ 클러스터 겹침 0", len(ov["guCluster"]) == 0, ov["guCluster"])
    ok(prefix + " 대표 라벨 ↔ 본진 도트 겹침 0", ov["guDot"] == 0, ov["guDot"])
    ok(prefix + " 본진 도트 ↔ 교전 ⚔️ 클러스터 겹침 0 (연세대 등 좁은 구역 포함)", len(ov["dotCluster"]) == 0, ov["dotCluster"])
    ok(prefix + " no horizontal overflow", info["sw"] == info["cw"], f"{info['sw']}/{info['cw']}")
    ok(prefix + " Galmuri11 loaded", info["galmuri"], "")
    ok(prefix + " console errors 0", len(logs) == 0, logs[:3])
    return info


with sync_playwright() as p:
    try:
        b = p.chromium.launch()
    except Exception:
        b = p.chromium.launch(channel="chrome")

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
    # 1단계 구 이름 클릭(서대문구) → 2단계 서대문구 4칸 크게 펼치기 → 3단계 칸 클릭 → 복귀
    page.locator('#seoulMap text.gu-label[data-gu="서대문구"]').click()
    page.wait_for_timeout(350)
    ok("desktop 서대문구 클릭 → 2단계 4칸 지도 크게 펼치기",
       page.evaluate("document.getElementById('guFocusView').classList.contains('open')")
       and page.locator("#guFocusSvg path.gu-sub-zone").count() == 4,
       page.inner_text("#guFocusTitle"))
    page.locator('#guFocusSvg path.gu-sub-zone[data-zone="seodaemun-yonsei"]').click()
    page.wait_for_timeout(300)
    body_txt = page.inner_text("#zonePanelBody")
    ok("desktop 펼쳐진 서대문구에서 신촌·연세권 클릭 → 공격/방어 패널 (생활권 칩 0)",
       page.evaluate("document.getElementById('zonePanel').classList.contains('open')")
       and "신촌" in page.inner_text("#zonePanelTitle")
       and page.locator("#zonePanelBody .gu-chip").count() == 0
       and "구역 땅" not in body_txt,
       page.inner_text("#zonePanelTitle"))
    page.evaluate("document.getElementById('zonePanelClose').click()")
    page.click("#guBackBtn"); page.wait_for_timeout(200)
    # 1칸짜리 구(강동구)도 동일하게 2단계 펼치기 → 칸 클릭 → 복귀
    page.locator('#seoulMap text.gu-label[data-gu="강동구"]').click()
    page.wait_for_timeout(300)
    ok("desktop 1칸짜리 구(강동구) 클릭 → 2단계 1칸 크게 펼치기",
       page.evaluate("document.getElementById('guFocusView').classList.contains('open')")
       and page.locator("#guFocusSvg path.gu-sub-zone").count() == 1,
       page.inner_text("#guFocusTitle"))
    page.locator('#guFocusSvg path.gu-sub-zone[data-zone="gangdong"]').click()
    page.wait_for_timeout(250)
    ok("desktop 펼쳐진 강동구 칸 클릭 → 패널 열림 & 복귀",
       page.inner_text("#zonePanelTitle") == "강동구", page.inner_text("#zonePanelTitle"))
    page.evaluate("document.getElementById('zonePanelClose').click()")
    page.click("#guBackBtn"); page.wait_for_timeout(200)
    # 35개 본진 / 45개 구역 전체 3상태(점령 전 · 전 구역 동시 교전 중 · 점령 후) HQ 핀 전수 검증
    ALL35_JS = r"""() => {
      const G = window.UnivGame;
      const s = G.getState();
      const snapZones = JSON.parse(JSON.stringify(s.zones));
      const snapHqs = JSON.parse(JSON.stringify(s.hqs));
      const R = e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; };
      const ov = (a, b) => a[0] < b[2] - 0.5 && b[0] < a[2] - 0.5 && a[1] < b[3] - 0.5 && b[1] < a[3] - 0.5;
      function checkPhase(phase) {
        const issues = [];
        const dots = [...document.querySelectorAll('#seoulMap .hq-dot')];
        const clusters = [...document.querySelectorAll('#seoulMap .battle-cluster-svg')].map(g => ({
          zone: g.dataset.zone,
          rects: [...g.querySelectorAll('rect, text')].map(el => R(el))
        }));
        if (dots.length !== 35) issues.push(phase + ':dots=' + dots.length);
        for (const d of dots) {
          const sid = d.dataset.school, zid = d.dataset.zone;
          const dr = R(d.querySelector('.dot-bg'));
          if (!(dr[2] - dr[0] > 0 && dr[3] - dr[1] > 0)) issues.push(phase + ':invisible:' + sid);
          if (d.getAttribute('clip-path')) issues.push(phase + ':clipped:' + sid);
          for (const c of clusters) {
            if (c.rects.some(rc => ov(dr, rc))) { issues.push(phase + ':overlap:' + sid + '<-' + c.zone); break; }
          }
        }
        return issues;
      }
      // 1) 점령 전 (45개 구역 평화)
      G.ZONES.forEach(z => {
        s.zones[z.id].owner = null; s.zones[z.id].gauges = {}; s.zones[z.id].shieldUntil = null;
        z.hqs.forEach(hid => { s.hqs[hid].owner = s.hqs[hid].originalOwner; s.hqs[hid].gauges = {}; s.hqs[hid].shieldUntil = null; });
      });
      UnivApp.renderAll();
      const p1 = checkPhase('peaceful');
      // 2) 교전 중 (45개 구역 전부 동시 교전, 3개 학교 공격)
      G.ZONES.forEach(z => {
        s.zones[z.id].owner = z.unis[0] || 'snu';
        s.zones[z.id].gauges = { korea: 140, yonsei: 90, snu: 50 };
        if (s.zones[z.id].owner === 'korea') s.zones[z.id].gauges = { yonsei: 140, snu: 90, sogang: 50 };
        if (s.zones[z.id].owner === 'yonsei') s.zones[z.id].gauges = { korea: 140, sogang: 90, snu: 50 };
        if (s.zones[z.id].owner === 'snu') s.zones[z.id].gauges = { korea: 140, yonsei: 90, cau: 50 };
      });
      UnivApp.renderAll();
      const p2 = checkPhase('contested45');
      // 2b) 35개 본진 핀끼리 헤일로·dot-bg 비겹침 + 3×3 elementsFromPoint 최상단 === 자기 자신
      const hqSelfErr = [];
      const dotsNow = [...document.querySelectorAll('#seoulMap .hq-dot')];
      for (let i = 0; i < dotsNow.length; i++) {
        const a = dotsNow[i], aid = a.dataset.hq;
        const ah = R(a.querySelector('.dot-halo')), ab = R(a.querySelector('.dot-bg'));
        for (let j = i + 1; j < dotsNow.length; j++) {
          const b = dotsNow[j], bid = b.dataset.hq;
          const bh = R(b.querySelector('.dot-halo'));
          if (ov(ah, bh)) hqSelfErr.push('halo:' + aid + '/' + bid);
        }
        const w = ab[2] - ab[0], h = ab[3] - ab[1];
        for (const fx of [0.2, 0.5, 0.8]) for (const fy of [0.2, 0.5, 0.8]) {
          const top = document.elementsFromPoint(ab[0] + w * fx, ab[1] + h * fy)[0];
          const td = top && top.closest ? top.closest('.hq-dot') : null;
          if (!td || td.dataset.hq !== aid) { hqSelfErr.push('top:' + aid); break; }
        }
      }
      // 2c) 45구역 동시 교전 시 25개 구 이름표 3×3 elementsFromPoint 스택에 .battle-cluster-svg 0건
      const guStackErr = [];
      for (const gl of document.querySelectorAll('#seoulMap text.gu-label')) {
        const r = R(gl), w = r[2] - r[0], h = r[3] - r[1];
        for (const fx of [0.15, 0.5, 0.85]) for (const fy of [0.15, 0.5, 0.85]) {
          const els = document.elementsFromPoint(r[0] + w * fx, r[1] + h * fy);
          if (els.some(el => el.closest && el.closest('.battle-cluster-svg'))) { guStackErr.push(gl.textContent); break; }
        }
      }
      // 3) 점령 후 (45개 구역·35개 본진 전부 타교 점령)
      G.ZONES.forEach(z => {
        const inv = (z.unis[0] === 'korea') ? 'yonsei' : 'korea';
        s.zones[z.id].owner = inv; s.zones[z.id].gauges = {};
        z.hqs.forEach(hid => { s.hqs[hid].owner = inv; s.hqs[hid].gauges = {}; });
      });
      UnivApp.renderAll();
      const p3 = checkPhase('captured45');
      const stolenAll = document.querySelectorAll('#seoulMap .hq-dot.stolen').length;
      // 원복
      Object.keys(snapZones).forEach(k => { s.zones[k] = snapZones[k]; });
      Object.keys(snapHqs).forEach(k => { s.hqs[k] = snapHqs[k]; });
      UnivApp.renderAll();
      return { p1, p2, p3, hqSelfErr, guStackErr, stolenAll };
    }"""
    all35_states = page.evaluate(ALL35_JS)
    ok("desktop 35개 본진/45개 구역 전체 3상태 + 3x3 elementsFromPoint(HQ자신·구라벨비겹침) = 0건 오류",
       len(all35_states["p1"]) == 0 and len(all35_states["p2"]) == 0 and len(all35_states["p3"]) == 0
       and len(all35_states["hqSelfErr"]) == 0 and len(all35_states["guStackErr"]) == 0 and all35_states["stolenAll"] == 35,
       all35_states)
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
    all35_mobile = page.evaluate(ALL35_JS)
    ok("mobile 35개 본진/45개 구역 전체 3상태 + 3x3 elementsFromPoint(HQ자신·구라벨비겹침) = 0건 오류",
       len(all35_mobile["p1"]) == 0 and len(all35_mobile["p2"]) == 0 and len(all35_mobile["p3"]) == 0
       and len(all35_mobile["hqSelfErr"]) == 0 and len(all35_mobile["guStackErr"]) == 0 and all35_mobile["stolenAll"] == 35,
       all35_mobile)
    ok("mobile console errors 0", len(logs2) == 0, logs2[:3])
    ctx.close()
    b.close()

failed = [r for r in results if not r["pass"]]
print(f"\n{len(results) - len(failed)}/{len(results)} passed")
if failed:
    print("FAILED:", [f["name"] for f in failed])
sys.exit(1 if failed else 0)
