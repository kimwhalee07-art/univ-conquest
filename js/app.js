/* =========================================================
   대학점령 UI — 지도 렌더 · 구역 패널 · 인증 모달 · 문제 풀기 · 랭킹
   ========================================================= */
(function () {
  'use strict';

  var G = window.UnivGame;
  var MAP = window.MAP_DATA;
  var AUTH = window.UnivAuth;
  var LIVE_AUTH = !!(AUTH && AUTH.provider && AUTH.provider.mode === 'live');
  G.load();
  var state = G.getState();

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var els = {
    seasonChip: $('seasonChip'), seasonTitle: $('seasonTitle'), seasonSub: $('seasonSub'), seasonTimer: $('seasonTimer'),
    billboard: $('billboard'), billboardTrack: $('billboardTrack'),
    rankBtn: $('rankBtn'), profileBtn: $('profileBtn'), helpBtn: $('helpBtn'),
    mapBox: $('mapBox'), mapFrame: $('mapFrame'), mapZoom: $('mapZoom'), mapCanvas: $('mapCanvas'), mapInner: $('mapInner'),
    seoulMap: $('seoulMap'), mapOverlay: $('mapOverlay'), mapFx: $('mapFx'),
    bandN: $('bandN'), bandS: $('bandS'), bandW: $('bandW'), bandE: $('bandE'),
    uniToggleBtn: $('uniToggleBtn'), mapToolbarActions: $('mapToolbarActions'),
    zoomControls: $('zoomControls'), zoomIn: $('zoomIn'), zoomOut: $('zoomOut'), zoomReset: $('zoomReset'), zoomLevel: $('zoomLevel'),
    guFocusView: $('guFocusView'), guBackBtn: $('guBackBtn'), guFocusTitle: $('guFocusTitle'), guFocusSub: $('guFocusSub'), guFocusSvg: $('guFocusSvg'),
    quizBtn: $('quizBtn'), quizMeta: $('quizMeta'), quizBtnMobile: $('quizBtnMobile'), mobileMe: $('mobileMe'),
    meCard: $('meCard'), feedList: $('feedList'),
    scrim: $('scrim'), zonePanel: $('zonePanel'), zonePanelTitle: $('zonePanelTitle'), zonePanelBody: $('zonePanelBody'), zonePanelClose: $('zonePanelClose'),
    rankPanel: $('rankPanel'), rankBody: $('rankBody'), rankNote: $('rankNote'), rankPanelClose: $('rankPanelClose'),
    modalLayer: $('modalLayer'), modalBackdrop: $('modalBackdrop'), modal: $('modal'), modalTitle: $('modalTitle'), modalBody: $('modalBody'), modalClose: $('modalClose'),
    toastRoot: $('toastRoot')
  };

  var UNI_NAMES_KEY = 'univ_conquest_show_uni_names';
  function loadShowUniNames() {
    try { return localStorage.getItem(UNI_NAMES_KEY) !== '0'; } catch (e) { return true; }
  }
  var ui = {
    focusedGu: null,
    selectedZone: null, focusHq: null,
    showUniNames: loadShowUniNames(),
    authNotice: null, otpEmail: null, otpMatch: null,
    spend: null
  };
  /* =========================================================
     지도 (SVG) 구성 — 크림 페이퍼 톤 · 25개 자치구 라벨 · 바깥 대학 이름표 · 확대/이동
     ========================================================= */
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var EMPTY_FILL = '#FAF5E8';
  var MAP_BBOX = { x0: 32, x1: 968, y0: 32, y1: 800 };
  var ZOOM_MAX = 3.8;
  var ZOOM_STEP = 1.6;

  var zoneGeo = {};      // zoneId -> { pts, vc:[x,y], r(내접 반지름) }
  var pathEls = {};
  var guLabelEls = {};   // gu -> { el, gu, len, pos }
  var guGeo = {};        // gu -> { pts, bbox, zones }
  var layer = { guBorders: null, outline: null, guLabels: null, clusters: null, dots: null };
  var uniBadges = {};    // schoolId -> button
  var zoom = { scale: 1, tx: 0, ty: 0 };
  var layout = { narrow: false, cw: 0, ch: 0, inner: { x: 0, y: 0, w: 0, h: 0 }, topH: 0, botH: 0, sideW: 0 };
  var pointers = new Map();
  var gesture = { moved: false, pinch: false, startX: 0, startY: 0, startTx: 0, startTy: 0, pinchDist: 1, pinchScale: 1, pinchMidX: 0, pinchMidY: 0, pinchTx: 0, pinchTy: 0 };
  var suppressClick = false;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function svgEl(tag, attrs, text) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    if (text != null) el.textContent = text;
    return el;
  }

  function inkOn(hex) {
    if (!hex || hex.charAt(0) !== '#') return '#FFFDF7';
    var h = hex.slice(1);
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    var r = parseInt(h.slice(0, 2), 16) / 255, g = parseInt(h.slice(2, 4), 16) / 255, b = parseInt(h.slice(4, 6), 16) / 255;
    function lin(c) { return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    var L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    return L > 0.26 ? '#1E1A16' : '#FFFDF7';
  }

  /* ---------- 폴리곤 지오메트리 ---------- */
  function parsePoly(d) {
    var nums = d.match(/-?\d+(?:\.\d+)?/g) || [];
    var pts = [];
    for (var i = 0; i + 1 < nums.length; i += 2) pts.push([Number(nums[i]), Number(nums[i + 1])]);
    return pts;
  }
  function pointInPoly(x, y, poly) {
    var inside = false;
    for (var i = 0, n = poly.length, j = n - 1; i < n; j = i++) {
      var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function distToSeg(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay;
    if (dx === 0 && dy === 0) return Math.hypot(px - ax, py - ay);
    var t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0, 1);
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }
  function computeGeo(z) {
    var pts = parsePoly(z.path);
    var bb = z.bbox;
    var best = { d: -1, x: z.center[0], y: z.center[1] };
    function tryPt(x, y) {
      if (!pointInPoly(x, y, pts)) return;
      var d = Infinity;
      for (var i = 0, n = pts.length; i < n; i++) {
        var a = pts[i], b = pts[(i + 1) % n];
        var dd = distToSeg(x, y, a[0], a[1], b[0], b[1]);
        if (dd < d) d = dd;
      }
      if (d > best.d) { best.d = d; best.x = x; best.y = y; }
    }
    var N = 18;
    for (var i = 0; i < N; i++) for (var k = 0; k < N; k++) {
      tryPt(bb[0] + bb[2] * (i + 0.5) / N, bb[1] + bb[3] * (k + 0.5) / N);
    }
    var step = Math.max(bb[2], bb[3]) / N;
    for (var it = 0; it < 4; it++) {
      var bx = best.x, by = best.y;
      step *= 0.5;
      for (var dx = -2; dx <= 2; dx++) for (var dy = -2; dy <= 2; dy++) tryPt(bx + dx * step, by + dy * step);
    }
    if (!(best.d > 0)) best = { d: Math.min(bb[2], bb[3]) * 0.2, x: z.center[0], y: z.center[1] };
    return { pts: pts, vc: [best.x, best.y], r: Math.max(6, best.d) };
  }

  /* ---------- 교전 클러스터 치수 (구역 크기에 맞춘 스케일) ---------- */
  function clusterMetrics(R) {
    var tier = R >= 30 ? 3 : (R >= 17 ? 2 : 1);
    var maxRows = tier === 3 ? 3 : (tier === 2 ? 2 : 1);
    var clashF = Math.max(11, Math.min((tier === 1 ? 1.15 : tier === 2 ? 0.88 : 0.78) * R, 46));
    var badgeF = Math.max(7, 0.36 * R);
    var badgeH = tier === 1 ? 0 : Math.max(10, 0.56 * R);
    var badgeW = badgeF * 2 + badgeF * 0.7;
    var barW = Math.max(16, Math.min(tier === 3 ? 1.35 * R : 1.4 * R, 74));
    var barH = Math.max(2.4, 0.10 * R);
    var rowH = barH + 2.4;
    var rowGap = Math.max(1.6, 0.045 * R);
    var gap = Math.max(1.5, 0.06 * R);
    var maxBarsH = maxRows * rowH + (maxRows - 1) * rowGap;
    var maxTotalH = clashF + (badgeH ? gap + badgeH : 0) + gap + maxBarsH;
    return {
      tier: tier, maxRows: maxRows, clashF: clashF, badgeF: badgeF, badgeH: badgeH, badgeW: badgeW,
      barW: barW, barH: barH, rowH: rowH, rowGap: rowGap, gap: gap,
      maxTotalH: maxTotalH, hw: Math.max(badgeW, barW) / 2, hh: maxTotalH / 2
    };
  }

  /* ---------- 지도 구성 ---------- */
  function buildMap() {
    var defs = svgEl('defs');
    els.seoulMap.appendChild(defs);
    G.ZONES.forEach(function (z) {
      zoneGeo[z.id] = computeGeo(z);
      var cp = svgEl('clipPath', { id: 'clip-zone-' + z.id });
      cp.appendChild(svgEl('path', { d: z.path }));
      defs.appendChild(cp);
    });
    G.ZONES.forEach(function (z) {
      var p = svgEl('path', { d: z.path, 'class': 'zone', fill: EMPTY_FILL });
      p.dataset.zone = z.id;
      var title = svgEl('title', null, z.name + ' · ' + z.gu);
      p.appendChild(title);
      els.seoulMap.appendChild(p);
      pathEls[z.id] = p;
    });

    // 서울 25개 자치구 굵은 경계선 — 생활권 분할선 위에 덧그려 원래 자치구 구역이 한눈에 보이게
    layer.guBorders = svgEl('g', { 'class': 'gu-border-layer' });
    (MAP.gu_borders || []).forEach(function (gb) {
      var p = svgEl('path', { d: gb.path, 'class': 'gu-border', 'data-gu': gb.gu });
      layer.guBorders.appendChild(p);
    });
    els.seoulMap.appendChild(layer.guBorders);

    // 선택 · 보호막 · 점령 연출 외곽선 — 굵은 자치구 경계 위에 표시되는 별도 레이어
    layer.outline = svgEl('g', { 'class': 'zone-outline-layer' });
    els.seoulMap.appendChild(layer.outline);

    // 레이어 순서: 자치구 25개 이름표 → 교전 클러스터 → 본진 핀(최상단·클리핑 없음)
    layer.guLabels = svgEl('g', { 'class': 'gu-label-layer' });
    layer.clusters = svgEl('g', { 'class': 'cluster-layer' });
    layer.dots = svgEl('g', { 'class': 'hq-dot-layer' });
    els.seoulMap.appendChild(layer.guLabels);
    els.seoulMap.appendChild(layer.clusters);
    els.seoulMap.appendChild(layer.dots);

    buildGuLabels();
  }

  /* ---------- 서울 25개 자치구 이름표 (크고 선명하게 · 클릭 가능 · 겹침 없음) ---------- */
  // 25개 자치구 전체 배치표 — [x, y, font-size] (viewBox 1000×836 좌표)
  var GU_LABEL_LAYOUT = {
    '강남구': [668.0, 582.0, 26],
    '강동구': [868.8, 458.6, 26],
    '강북구': [594.4, 219.3, 26],
    '강서구': [149.1, 415.3, 26],
    '관악구': [442.8, 738.5, 26],
    '광진구': [768.8, 443.0, 22],
    '구로구': [210.6, 620.3, 26],
    '금천구': [356.3, 740.0, 20],
    '노원구': [720.2, 121.5, 26],
    '도봉구': [630.7, 98.5, 26],
    '동대문구': [678.6, 387.4, 22],
    '동작구': [487.5, 581.5, 14.5],
    '마포구': [304.1, 405.8, 26],
    '서대문구': [433.5, 347.0, 14.5],
    '서초구': [586.5, 652.2, 26],
    '성동구': [646.0, 466.0, 23],
    '성북구': [687.7, 292.5, 17],
    '송파구': [808.9, 572.2, 26],
    '양천구': [251.8, 547.0, 26],
    '영등포구': [350.5, 531.0, 24],
    '용산구': [511.0, 506.9, 26],
    '은평구': [398.4, 262.8, 26],
    '종로구': [485.0, 274.0, 21],
    '중구': [512.0, 434.0, 22],
    '중랑구': [764.4, 321.8, 26]
  };
  function guDefaultZoneId(gu) {
    var zs = G.GU_ZONES[gu] || [];
    if (!zs.length) return null;
    for (var i = 0; i < zs.length; i++) {
      if (G.isContestedZone(zs[i])) return zs[i];
    }
    return zs[0];
  }
  function buildGuLabels() {
    var gus = (MAP.gu_borders || []).slice();
    gus.forEach(function (gb) {
      guGeo[gb.gu] = { pts: parsePoly(gb.path), bbox: gb.bbox, zones: G.GU_ZONES[gb.gu] || [] };
      var fixed = GU_LABEL_LAYOUT[gb.gu];
      var x = fixed ? fixed[0] : gb.center[0];
      var y = fixed ? fixed[1] : gb.center[1];
      var fs = fixed ? fixed[2] : 22;
      var zid = guDefaultZoneId(gb.gu);
      var el = svgEl('text', {
        'class': 'gu-label',
        'font-size': fs.toFixed(1),
        'data-gu': gb.gu,
        'data-zone': zid || '',
        x: x.toFixed(1),
        y: y.toFixed(1)
      }, gb.gu);
      layer.guLabels.appendChild(el);
      guLabelEls[gb.gu] = { el: el, gu: gb.gu, len: gb.gu.length, pos: { x: x, y: y, fs: fs } };
    });
  }

  /* ---------- 선택 · 보호막 · 점령 연출 외곽선 (굵은 자치구 경계 위) ---------- */
  function syncZoneOutlines() {
    if (!layer.outline) return;
    while (layer.outline.firstChild) layer.outline.removeChild(layer.outline.firstChild);
    G.ZONES.forEach(function (z) {
      var path = pathEls[z.id];
      var st = state.zones[z.id];
      var cls = [];
      if (ui.selectedZone === z.id) cls.push('selected');
      if (G.isShielded(st.shieldUntil)) cls.push('shielded');
      if (path.classList.contains('flash')) cls.push('flash');
      if (!cls.length) return;
      layer.outline.appendChild(svgEl('path', { d: z.path, 'class': 'zone-outline ' + cls.join(' '), 'data-outline-zone': z.id }));
    });
  }

  /* ---------- 본진 픽셀 성(HQ) 핀 — 최상단 레이어·클리핑 없음 ---------- */
  function makeHqDot(hid) {
    var hq = G.HQS[hid];
    var h = state.hqs[hid];
    var owner = G.SCHOOLS[h.owner];
    var stolen = h.owner !== h.originalOwner;
    var contested = G.isContestedZone(hq.zoneId);
    var g = svgEl('g', {
      'class': 'hq-dot' + (stolen ? ' stolen' : '') + (contested ? ' contested' : '') + (ui.selectedZone === hq.zoneId ? ' selected' : ''),
      transform: 'translate(' + hq.pos[0] + ',' + hq.pos[1] + ')'
    });
    g.dataset.zone = hq.zoneId; g.dataset.hq = hid; g.dataset.school = hq.schoolId;
    g.appendChild(svgEl('title', null, hq.name + ' · ' + owner.name + (stolen ? '가 점령 중 (원래 주인 ' + G.SCHOOLS[h.originalOwner].name + ')' : '') + ' · 누르면 구역 상세'));
    g.appendChild(svgEl('rect', { 'class': 'dot-hit', x: -8, y: -10, width: 16, height: 18 }));
    // 크림 헤일로로 교전 클러스터나 어두운 점령색 위에서도 본진 핀이 선명하게 분리
    g.appendChild(svgEl('rect', { 'class': 'dot-halo', x: -9.5, y: -11, width: 19, height: 20.5, rx: 2 }));
    // 픽셀 성곽(본진) 톱니 지붕
    g.appendChild(svgEl('path', { 'class': 'dot-crown', d: 'M-7,-7 L-7,-10 L-4,-10 L-4,-8 L-1.5,-8 L-1.5,-10 L1.5,-10 L1.5,-8 L4,-8 L4,-10 L7,-10 L7,-7 Z' }));
    g.appendChild(svgEl('rect', { 'class': 'dot-bg', x: -7, y: -7, width: 14, height: 14 }));
    g.appendChild(svgEl('rect', { 'class': 'dot-fill', x: -4.2, y: -4.2, width: 8.4, height: 8.4, fill: owner.color }));
    g.appendChild(svgEl('rect', { 'class': 'dot-shine', x: -4.2, y: -4.2, width: 3, height: 3 }));
    if (stolen) g.appendChild(svgEl('rect', { 'class': 'dot-flag', x: 5, y: -13, width: 5, height: 5 }));
    return g;
  }
  function makeHqPin(hid) {
    // (호환용) HTML 핀 — 현재는 도트 핀(SVG) 사용
    return makeHqDot(hid);
  }

  /* ---------- 교전 클러스터 중심 선택 — 35개 본진 핀 + 25개 구 이름표 모두 회피 ---------- */
  function getGuLabelBoxes() {
    var boxes = [];
    Object.keys(guLabelEls).forEach(function (gu) {
      var item = guLabelEls[gu];
      if (!item || !item.el) return;
      var x0, y0, x1, y1;
      try {
        var b = item.el.getBBox();
        if (b && b.width > 0 && b.height > 0) {
          x0 = b.x - 4; y0 = b.y - 4; x1 = b.x + b.width + 4; y1 = b.y + b.height + 4;
        }
      } catch (e) {}
      if (x0 == null) {
        var p = item.pos;
        var w = p.fs * item.len * 1.05 + 8, h = p.fs * 1.2 + 8;
        x0 = p.x - w / 2; y0 = p.y - h / 2; x1 = p.x + w / 2; y1 = p.y + h / 2;
      }
      boxes.push([x0, y0, x1, y1]);
    });
    return boxes;
  }

  function clusterCenterFor(z, m, totalH, guBoxes) {
    var geo = zoneGeo[z.id];
    var bb = z.bbox;
    // 자기 구역뿐 아니라 인접 구역 본진 핀(전체 35개 중 반경 내) + 25개 구 이름표 모두 회피
    var pad = Math.max(m.hw, totalH / 2, 24) + 32;
    var hqPts = [];
    G.HQ_LIST.forEach(function (hq) {
      var p = hq.pos;
      if (p[0] >= bb[0] - pad && p[0] <= bb[0] + bb[2] + pad && p[1] >= bb[1] - pad && p[1] <= bb[1] + bb[3] + pad) {
        hqPts.push(p);
      }
    });
    var nearGus = [];
    (guBoxes || []).forEach(function (gb) {
      if (gb[2] >= bb[0] - pad && gb[0] <= bb[0] + bb[2] + pad && gb[3] >= bb[1] - pad && gb[1] <= bb[1] + bb[3] + pad) {
        nearGus.push(gb);
      }
    });
    if (!hqPts.length && !nearGus.length) return { x: geo.vc[0], y: geo.vc[1], clear: true };
    var cands = [[geo.vc[0], geo.vc[1]]];
    var N = 13;
    for (var i = 0; i < N; i++) {
      for (var j = 0; j < N; j++) {
        var px = bb[0] + bb[2] * (i + 0.5) / N;
        var py = bb[1] + bb[3] * (j + 0.5) / N;
        if (pointInPoly(px, py, geo.pts)) cands.push([px, py]);
      }
    }
    var clHw = Math.max(m.hw, m.clashF * 0.78);
    var clHh = totalH / 2 + m.clashF * 0.14;
    var hwNeed = clHw + 15;
    var hhTop = totalH / 2 + 16;   // 아래쪽 본진 핀의 성곽 톱니(-10)까지 여유
    var hhBot = totalH / 2 + 18;   // 위쪽 본진 핀의 하단(+7) + 이모지 여유
    var best = null;
    for (var k = 0; k < cands.length; k++) {
      var cx = cands[k][0], cy = cands[k][1];
      var overlaps = false;
      var dHq = Infinity;
      for (var h = 0; h < hqPts.length; h++) {
        var dx = Math.abs(cx - hqPts[h][0]);
        var dySigned = cy - hqPts[h][1];
        var dy = Math.abs(dySigned);
        var hhNeed = dySigned < 0 ? hhTop : hhBot;
        if (dx < hwNeed && dy < hhNeed) overlaps = true;
        var dd = Math.hypot(dx, dy);
        if (dd < dHq) dHq = dd;
      }
      // 25개 구 이름표 박스 비겹침 검사
      var cx0 = cx - clHw - 2, cy0 = cy - clHh - 2, cx1 = cx + clHw + 2, cy1 = cy + clHh + 2;
      for (var g = 0; g < nearGus.length; g++) {
        var gb = nearGus[g];
        if (cx0 < gb[2] && gb[0] < cx1 && cy0 < gb[3] && gb[1] < cy1) {
          overlaps = true;
          break;
        }
      }
      // 폴리곤 경계까지의 거리
      var dEdge = Infinity;
      for (var e = 0, en = geo.pts.length; e < en; e++) {
        var a = geo.pts[e], b = geo.pts[(e + 1) % en];
        var de = distToSeg(cx, cy, a[0], a[1], b[0], b[1]);
        if (de < dEdge) dEdge = de;
      }
      // 35개 본진 핀 + 25개 구 이름표 비겹침이 최우선, 그 다음 경계 여유
      var score = (overlaps ? -10000 : 0) + Math.min(dEdge, geo.r) * 2.4 + Math.min(dHq, Math.hypot(hwNeed, hhBot) + 14) * 0.8;
      if (!best || score > best.score) best = { x: cx, y: cy, clear: !overlaps, score: score };
    }
    return best || { x: geo.vc[0], y: geo.vc[1], clear: false };
  }

  function scaleMetrics(m, k) {
    if (k >= 0.999) return m;
    return {
      tier: m.tier, maxRows: m.maxRows,
      clashF: Math.max(7.5, m.clashF * k),
      badgeF: Math.max(5.5, m.badgeF * k),
      badgeH: m.badgeH ? Math.max(7, m.badgeH * k) : 0,
      badgeW: m.badgeW * k,
      barW: Math.max(11, m.barW * k),
      barH: Math.max(1.8, m.barH * k),
      rowH: Math.max(3.2, m.rowH * k),
      rowGap: Math.max(1, m.rowGap * k),
      gap: Math.max(0.8, m.gap * k),
      hw: m.hw * k, hh: m.hh * k
    };
  }

  /* ---------- 교전 클러스터 (SVG · 구역 폴리곤 clipPath 안에만 렌더) ---------- */
  function makeBattleClusterSvg(z, guBoxes) {
    var st = state.zones[z.id];
    var attackers = G.gaugeList('land', z.id);
    var focusHq = null;
    if (!attackers.length) {
      var best = [];
      z.hqs.forEach(function (hid) {
        var list = G.gaugeList('hq', hid);
        if (list.length && (!best.length || list[0].value > best[0].value)) { best = list; focusHq = hid; }
      });
      attackers = best;
    } else if (z.hqs.length) {
      z.hqs.forEach(function (hid) { if (!focusHq && G.gaugeList('hq', hid).length) focusHq = hid; });
    }
    var ownerId = st.owner || (z.hqs.length ? state.hqs[z.hqs[0]].owner : null);
    var ownerS = ownerId ? G.SCHOOLS[ownerId] : null;
    var anyShield = G.isShielded(st.shieldUntil) || z.hqs.some(function (hid) { return G.isShielded(state.hqs[hid].shieldUntil); });

    var geo = zoneGeo[z.id];
    var m0 = clusterMetrics(geo.r);
    var rows = attackers.slice(0, m0.maxRows);
    // 좁은 구역에서 35개 본진 핀 + 25개 구 이름표와 절대 겹치지 않도록 필요 시 단계적으로 축소
    var scales = [1, 0.82, 0.68, 0.56, 0.46, 0.38];
    var m = m0, totalH = 0, ctr = null;
    for (var si = 0; si < scales.length; si++) {
      var ms = scaleMetrics(m0, scales[si]);
      var barsH = rows.length ? rows.length * ms.rowH + (rows.length - 1) * ms.rowGap : 0;
      var th = ms.clashF + (ms.badgeH ? ms.gap + ms.badgeH : 0) + (rows.length ? ms.gap + barsH : 0);
      var cTry = clusterCenterFor(z, ms, th, guBoxes);
      m = ms; totalH = th; ctr = cTry;
      if (cTry.clear) break;
    }
    var cx = ctr.x, cy = ctr.y;

    var g = svgEl('g', {
      'class': 'battle-cluster-svg' + (ui.selectedZone === z.id ? ' selected' : ''),
      'clip-path': 'url(#clip-zone-' + z.id + ')'
    });
    g.dataset.zone = z.id;
    if (focusHq) g.dataset.hq = focusHq;
    g.appendChild(svgEl('title', null, z.name + ' 교전 중! · ' + rows.map(function (a) { return G.SCHOOLS[a.schoolId].short + ' ' + a.pct + '%'; }).join(' / ')));

    var y = cy - totalH / 2;

    // ⚔️ 칼 부딪힘
    g.appendChild(svgEl('text', {
      x: cx.toFixed(1), y: (y + m.clashF * 0.5).toFixed(1),
      'font-size': m.clashF.toFixed(1), 'text-anchor': 'middle', 'dominant-baseline': 'central',
      'class': 'clash-emoji'
    }, '⚔️'));
    y += m.clashF;

    // 주인 학교 배지
    if (m.badgeH && ownerS) {
      y += m.gap;
      g.appendChild(svgEl('rect', {
        x: (cx - m.badgeW / 2).toFixed(1), y: y.toFixed(1), width: m.badgeW.toFixed(1), height: m.badgeH.toFixed(1),
        fill: ownerS.color, stroke: '#2B2520', 'stroke-width': Math.max(1.1, 0.05 * geo.r).toFixed(1),
        'stroke-dasharray': anyShield ? '2.4 1.6' : 'none',
        'class': 'cluster-badge-rect'
      }));
      g.appendChild(svgEl('text', {
        x: cx.toFixed(1), y: (y + m.badgeH * 0.52).toFixed(1), 'font-size': m.badgeF.toFixed(1),
        'text-anchor': 'middle', 'dominant-baseline': 'central', fill: inkOn(ownerS.color),
        'class': 'cluster-badge-text'
      }, ownerS.short));
      y += m.badgeH;
    }

    // 미니 게이지 (최대 3개 학교)
    if (rows.length) {
      y += m.gap;
      rows.forEach(function (a) {
        var s = G.SCHOOLS[a.schoolId];
        g.appendChild(svgEl('rect', {
          x: (cx - m.barW / 2).toFixed(1), y: y.toFixed(1), width: m.barW.toFixed(1), height: m.rowH.toFixed(1),
          fill: '#FFFDF7', stroke: '#2B2520', 'stroke-width': 1.2, 'class': 'mg-track'
        }));
        var w = Math.max(1.5, (m.barW - 2.4) * clamp(a.pct, 0, 100) / 100);
        g.appendChild(svgEl('rect', {
          x: (cx - m.barW / 2 + 1.2).toFixed(1), y: (y + 1.2).toFixed(1), width: w.toFixed(1), height: Math.max(0.8, m.rowH - 2.4).toFixed(1),
          fill: s.color, 'class': 'mg-fill'
        }));
        y += m.rowH + m.rowGap;
      });
    }
    return g;
  }

  function makeLandBadge(z, ownerId) {
    var s = G.SCHOOLS[ownerId];
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hq-pin land-badge';
    btn.style.left = pctX(z.center[0]);
    btn.style.top = pctY(z.center[1]);
    btn.style.background = s.color;
    btn.style.color = inkOn(s.color);
    btn.dataset.zone = z.id;
    btn.title = z.name + ' · ' + s.name + ' 점령';
    btn.innerHTML = '<span>' + s.short + '</span>';
    return btn;
  }

  function pctX(x) { return (x / MAP.width * 100) + '%'; }
  function pctY(y) { return (y / MAP.height * 100) + '%'; }

  function badgeSpan(schoolId, extraClass) {
    var s = G.SCHOOLS[schoolId];
    var ink = inkOn(s.color);
    return '<span class="badge ' + (extraClass || '') + (ink === '#1E1A16' ? ' lite' : '') + '" style="background:' + s.color + ';color:' + ink + '">' + s.short + '</span>';
  }

  function renderMapState() {
    G.ZONES.forEach(function (z) {
      var st = state.zones[z.id];
      var owner = st.owner ? G.SCHOOLS[st.owner] : null;
      var path = pathEls[z.id];
      path.setAttribute('fill', owner ? owner.color : EMPTY_FILL);
      path.classList.toggle('selected', ui.selectedZone === z.id);
      path.classList.toggle('shielded', G.isShielded(st.shieldUntil));
      var title = path.querySelector('title');
      if (title) {
        title.textContent = z.name + ' · ' + (owner ? owner.name + ' 소유' : '빈 땅') +
          (G.isContestedZone(z.id) ? ' · ⚔️ 교전 중' : '') + (G.isShielded(st.shieldUntil) ? ' · 🛡 보호막' : '');
      }
    });

    var overlay = els.mapOverlay;
    overlay.innerHTML = '';
    layer.dots.innerHTML = '';
    layer.clusters.innerHTML = '';
    var guBoxes = getGuLabelBoxes();
    G.ZONES.forEach(function (z) {
      var st = state.zones[z.id];
      // 본진 핀은 점령 전·교전 중·점령 후 항상 최상단 레이어에 표시
      z.hqs.forEach(function (hid) { layer.dots.appendChild(makeHqDot(hid)); });
      if (G.isContestedZone(z.id)) {
        layer.clusters.appendChild(makeBattleClusterSvg(z, guBoxes));
      } else if (z.hqs.length === 0 && st.owner) {
        overlay.appendChild(makeLandBadge(z, st.owner));
      }
    });
    // 각 자치구 라벨의 기본 대상 구역도 교전 상태에 맞춰 갱신
    Object.keys(guLabelEls).forEach(function (gu) {
      var zid = guDefaultZoneId(gu);
      if (zid) guLabelEls[gu].el.setAttribute('data-zone', zid);
    });
    syncZoneOutlines();
    updateBadgeStates();
    if (ui.focusedGu) renderGuFocus();
  }

  /* =========================================================
     2단계: 선택한 구 지도 크게 펼치기 (1~6칸 실제 폴리곤)
     ========================================================= */
  function enterGuView(gu) {
    if (!gu || !guGeo[gu]) return;
    ui.focusedGu = gu;
    els.guFocusView.classList.add('open');
    els.guFocusView.setAttribute('aria-hidden', 'false');
    renderGuFocus();
  }

  function exitGuView() {
    ui.focusedGu = null;
    els.guFocusView.classList.remove('open');
    els.guFocusView.setAttribute('aria-hidden', 'true');
    if (els.zonePanel.classList.contains('open')) closeZonePanel();
  }

  function renderGuFocus() {
    var gu = ui.focusedGu;
    if (!gu || !guGeo[gu]) return;
    var gg = guGeo[gu];
    var zids = gg.zones || [];
    var gb = (MAP.gu_borders || []).find(function (b) { return b.gu === gu; });
    if (!gb) return;
    var bb = gb.bbox;
    var padX = Math.max(12, bb[2] * 0.14);
    var padY = Math.max(12, bb[3] * 0.14);
    var vx = bb[0] - padX, vy = bb[1] - padY, vw = bb[2] + padX * 2, vh = bb[3] + padY * 2;
    var unit = Math.max(vw, vh);

    els.guFocusTitle.textContent = gu + ' · ' + zids.length + '개 구역';
    els.guFocusSub.textContent = zids.length > 1 ? '원하는 칸을 눌러 공격·방어' : '구역을 눌러 공격·방어';

    var svg = els.guFocusSvg;
    svg.innerHTML = '';
    svg.setAttribute('viewBox', vx.toFixed(1) + ' ' + vy.toFixed(1) + ' ' + vw.toFixed(1) + ' ' + vh.toFixed(1));

    var gZones = svgEl('g', { 'class': 'gu-focus-zones' });
    var gOuter = svgEl('g', { 'class': 'gu-focus-outer-layer' });
    var gLabels = svgEl('g', { 'class': 'gu-focus-labels' });
    var gHqs = svgEl('g', { 'class': 'gu-focus-hqs' });
    svg.appendChild(gZones);
    svg.appendChild(gOuter);
    svg.appendChild(gLabels);
    svg.appendChild(gHqs);

    // 1) 구 안의 모든 생활권 칸(1~6칸) 폴리곤
    zids.forEach(function (zid) {
      var z = G.ZONE_MAP[zid];
      var st = state.zones[zid];
      var owner = st.owner ? G.SCHOOLS[st.owner] : null;
      var cls = 'gu-sub-zone' + (ui.selectedZone === zid ? ' selected' : '') + (G.isShielded(st.shieldUntil) ? ' shielded' : '');
      var p = svgEl('path', { d: z.path, 'class': cls, fill: owner ? owner.color : EMPTY_FILL });
      p.dataset.zone = zid;
      p.appendChild(svgEl('title', null, z.name + ' · ' + (owner ? owner.name + ' 점령 중' : '빈 땅') + ' · 목표 ' + G.landTarget(zid) + 'P'));
      gZones.appendChild(p);
    });

    // 2) 구 외곽 굵은 경계
    gOuter.appendChild(svgEl('path', { d: gb.path, 'class': 'gu-focus-outer' }));

    // 3) 본진 핀 배치(핀↔핀 겹침 회피) + 각 칸 라벨 배치(핀 아이콘·이름표·타 라벨 회피)
    var multi = zids.length > 1;
    var fsBase = clamp(unit * (multi ? 0.036 : 0.054), 4.0, multi ? 10.5 : 16);
    var pinScale = clamp(unit / (multi ? 290 : 200), 0.28, multi ? 0.68 : 0.95);
    var padGap = Math.max(1.2, unit * 0.008);

    function boxesOverlap(a, b, gap) {
      var g = gap || 0;
      return a.x0 - g < b.x1 && a.x1 + g > b.x0 && a.y0 - g < b.y1 && a.y1 + g > b.y0;
    }
    function boxOverlapArea(a, b, gap) {
      var g = gap || 0;
      var ox = Math.min(a.x1 + g, b.x1) - Math.max(a.x0 - g, b.x0);
      var oy = Math.min(a.y1 + g, b.y1) - Math.max(a.y0 - g, b.y0);
      return (ox > 0 && oy > 0) ? ox * oy : 0;
    }
    function boxDistance(a, b) {
      var dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1);
      var dy = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
      return Math.hypot(dx, dy);
    }
    function measureTextBox(el, fallbackLen, fs, sw, cy) {
      var pad = sw * 0.58 + 0.4;
      try {
        var b = el.getBBox();
        if (b && b.width > 0 && b.height > 0) {
          return { x0: b.x - pad, y0: b.y - pad, x1: b.x + b.width + pad, y1: b.y + b.height + pad };
        }
      } catch (e) {}
      var hw = (fallbackLen * fs * 0.56) + pad;
      var hh = (fs * 0.58) + pad;
      return { x0: -hw, y0: cy - hh, x1: hw, y1: cy + hh };
    }
    function unionBox(a, b) {
      return {
        x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0),
        x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1)
      };
    }

    // 3-A) 구 안의 모든 본진 핀 생성 및 로컬 bbox 실측
    var pinItems = [];
    zids.forEach(function (zid) {
      var z = G.ZONE_MAP[zid];
      z.hqs.forEach(function (hid) {
        var hq = G.HQS[hid];
        var h = state.hqs[hid];
        var owner = G.SCHOOLS[h.owner];
        var orig = G.SCHOOLS[h.originalOwner];
        var stolen = h.owner !== h.originalOwner;
        var g = svgEl('g', {
          'class': 'gu-hq-pin' + (stolen ? ' stolen' : '') + (ui.selectedZone === zid ? ' selected' : ''),
          transform: 'translate(' + hq.pos[0] + ',' + hq.pos[1] + ') scale(' + pinScale.toFixed(3) + ')'
        });
        g.dataset.zone = zid;
        g.dataset.hq = hid;
        g.dataset.school = hq.schoolId;
        g.appendChild(svgEl('title', null, hq.name + ' · ' + owner.name + ' · 누르면 공격/방어'));
        g.appendChild(svgEl('rect', { 'class': 'dot-halo', x: -10, y: -11.5, width: 20, height: 21, rx: 2 }));
        g.appendChild(svgEl('path', { 'class': 'dot-crown', d: 'M-7,-7 L-7,-10 L-4,-10 L-4,-8 L-1.5,-8 L-1.5,-10 L1.5,-10 L1.5,-8 L4,-8 L4,-10 L7,-10 L7,-7 Z', 'stroke-width': 1.4 }));
        g.appendChild(svgEl('rect', { 'class': 'dot-bg', x: -7, y: -7, width: 14, height: 14, 'stroke-width': 2 }));
        g.appendChild(svgEl('rect', { 'class': 'dot-fill', x: -4.2, y: -4.2, width: 8.4, height: 8.4, fill: owner.color, 'stroke-width': 1 }));
        if (stolen) g.appendChild(svgEl('rect', { fill: '#C0392B', stroke: '#2B2520', 'stroke-width': 0.9, x: 5, y: -13, width: 5, height: 5 }));
        var nameEl = null;
        var nameTxt = orig.short + ' 본진';
        if (ui.showUniNames) {
          nameEl = svgEl('text', { x: 0, y: 13.5, 'font-size': 8.5, 'stroke-width': 2.6 }, nameTxt);
          g.appendChild(nameEl);
        }
        gHqs.appendChild(g);

        var localIcon = { x0: -10.5, y0: stolen ? -13.5 : -12, x1: 10.5, y1: 10 };
        var localText = nameEl ? measureTextBox(nameEl, nameTxt.length, 8.5, 2.6, 13.5) : null;
        var localTotal = localText ? unionBox(localIcon, localText) : localIcon;
        pinItems.push({
          g: g, zid: zid, hid: hid,
          x: hq.pos[0], y: hq.pos[1], origX: hq.pos[0], origY: hq.pos[1],
          scale: pinScale, localIcon: localIcon, localText: localText, localTotal: localTotal
        });
      });
    });

    function pinWorldBox(it, lb) {
      return {
        x0: it.x + lb.x0 * it.scale, y0: it.y + lb.y0 * it.scale,
        x1: it.x + lb.x1 * it.scale, y1: it.y + lb.y1 * it.scale
      };
    }

    // 3-B) 서로 겹치는 본진 핀 간격 확보 (스케일 미세 축소 + 위치 오프셋)
    if (pinItems.length > 1) {
      var pinGap = Math.max(1.0, unit * 0.007);
      var anyInitialOverlap = false;
      for (var pi = 0; pi < pinItems.length; pi++) {
        for (var pj = pi + 1; pj < pinItems.length; pj++) {
          if (boxesOverlap(pinWorldBox(pinItems[pi], pinItems[pi].localTotal), pinWorldBox(pinItems[pj], pinItems[pj].localTotal), pinGap)) {
            anyInitialOverlap = true;
          }
        }
      }
      if (anyInitialOverlap) {
        pinItems.forEach(function (it) { it.scale = Math.max(0.22, it.scale * 0.86); });
      }
      var minPx = bb[0] - padX * 0.55, maxPx = bb[0] + bb[2] + padX * 0.55;
      var minPy = bb[1] - padY * 0.55, maxPy = bb[1] + bb[3] + padY * 0.55;
      for (var iter = 0; iter < 60; iter++) {
        var moved = false;
        for (var a = 0; a < pinItems.length; a++) {
          for (var b = a + 1; b < pinItems.length; b++) {
            var pa = pinItems[a], pb = pinItems[b];
            var ba = pinWorldBox(pa, pa.localTotal), bbx = pinWorldBox(pb, pb.localTotal);
            if (!boxesOverlap(ba, bbx, pinGap)) continue;
            moved = true;
            var ox = Math.min(ba.x1, bbx.x1) - Math.max(ba.x0, bbx.x0) + pinGap;
            var oy = Math.min(ba.y1, bbx.y1) - Math.max(ba.y0, bbx.y0) + pinGap;
            var dx = pb.x - pa.x, dy = pb.y - pa.y;
            if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) { dx = 1; dy = 0.5; }
            if (oy <= ox * 1.15) {
              var sy = (dy >= 0 ? 1 : -1) * (oy * 0.52 + 0.25);
              pa.y = clamp(pa.y - sy, minPy, maxPy);
              pb.y = clamp(pb.y + sy, minPy, maxPy);
            } else {
              var sx = (dx >= 0 ? 1 : -1) * (ox * 0.52 + 0.25);
              pa.x = clamp(pa.x - sx, minPx, maxPx);
              pb.x = clamp(pb.x + sx, minPx, maxPx);
            }
          }
        }
        if (!moved) break;
        if (iter === 30) {
          pinItems.forEach(function (it) { it.scale = Math.max(0.20, it.scale * 0.88); });
        }
      }
      pinItems.forEach(function (it) {
        it.g.setAttribute('transform', 'translate(' + it.x.toFixed(2) + ',' + it.y.toFixed(2) + ') scale(' + it.scale.toFixed(3) + ')');
      });
    }

    // 핀 장애물 박스 목록(아이콘 박스 + 이름표 텍스트 박스)
    var pinObstacles = [];
    pinItems.forEach(function (it) {
      pinObstacles.push(pinWorldBox(it, it.localIcon));
      if (it.localText) pinObstacles.push(pinWorldBox(it, it.localText));
    });

    // 4) 각 칸의 이름 + 상태 라벨 배치 (15×15 그리드 + 핀 아이콘/이름표/타 라벨 박스 회피)
    var sortedZids = zids.slice().sort(function (a, b) {
      return (zoneGeo[a].r || 0) - (zoneGeo[b].r || 0);
    });
    var placedLabelBoxes = [];

    sortedZids.forEach(function (zid) {
      var z = G.ZONE_MAP[zid];
      var st = state.zones[zid];
      var geo = zoneGeo[zid];
      var owner = st.owner ? G.SCHOOLS[st.owner] : null;
      var contested = G.isContestedZone(zid);
      var target = G.landTarget(zid);
      var fsInit = clamp(Math.min(fsBase, geo.r * (multi ? 0.42 : 0.56)), 3.6, fsBase);
      var labelTxt = (contested ? '⚔️ ' : '') + z.name;
      var subTxt = (owner ? owner.short + ' · ' : '빈 땅 · ') + target.toLocaleString() + 'P';

      var t1 = svgEl('text', { 'class': 'gu-sub-label', x: '0', y: '0' }, labelTxt);
      var t2 = svgEl('text', { 'class': 'gu-sub-meta', x: '0', y: '0' }, subTxt);
      gLabels.appendChild(t1);
      gLabels.appendChild(t2);

      // 15×15 후보 그리드 생성 (폴리곤 내부 우선 + 필요 시 근접 확장 후보)
      var zbb = z.bbox;
      var inCands = [[geo.vc[0], geo.vc[1]]];
      var nearCands = [];
      var GRID = 15;
      for (var gi = 0; gi < GRID; gi++) {
        for (var gj = 0; gj < GRID; gj++) {
          var px = zbb[0] + zbb[2] * (gi + 0.5) / GRID;
          var py = zbb[1] + zbb[3] * (gj + 0.5) / GRID;
          if (pointInPoly(px, py, geo.pts)) {
            inCands.push([px, py]);
          } else {
            nearCands.push([px, py]);
          }
        }
      }
      // 구역 바운딩박스 바깥쪽 미세 이동 후보 (회피 실패 대비)
      var extX = Math.max(zbb[2] * 0.22, unit * 0.08);
      var extY = Math.max(zbb[3] * 0.22, unit * 0.08);
      for (var ei = 0; ei < 9; ei++) {
        for (var ej = 0; ej < 9; ej++) {
          var ex = (zbb[0] - extX) + (zbb[2] + extX * 2) * (ei + 0.5) / 9;
          var ey = (zbb[1] - extY) + (zbb[3] + extY * 2) * (ej + 0.5) / 9;
          if (ex >= vx + 2 && ex <= vx + vw - 2 && ey >= vy + 2 && ey <= vy + vh - 2 && !pointInPoly(ex, ey, geo.pts)) {
            nearCands.push([ex, ey]);
          }
        }
      }

      var obstacles = pinObstacles.concat(placedLabelBoxes);

      function measureLabelLocal(fsVal) {
        var sw1 = fsVal * 0.26;
        var fs2 = fsVal * 0.76;
        var sw2 = fsVal * 0.22;
        var y1 = -fsVal * 0.48;
        var y2 = fsVal * 0.70;
        t1.setAttribute('x', '0');
        t1.setAttribute('y', y1.toFixed(2));
        t1.setAttribute('font-size', fsVal.toFixed(2));
        t1.setAttribute('stroke-width', sw1.toFixed(2));
        t2.setAttribute('x', '0');
        t2.setAttribute('y', y2.toFixed(2));
        t2.setAttribute('font-size', fs2.toFixed(2));
        t2.setAttribute('stroke-width', sw2.toFixed(2));
        var b1 = measureTextBox(t1, labelTxt.length, fsVal, sw1, y1);
        var b2 = measureTextBox(t2, subTxt.length, fs2, sw2, y2);
        return unionBox(b1, b2);
      }

      function evaluateCands(candList, lb, insidePoly) {
        var bestClear = null;
        var bestAny = null;
        for (var k = 0; k < candList.length; k++) {
          var cx = candList[k][0], cy = candList[k][1];
          var wb = { x0: cx + lb.x0, y0: cy + lb.y0, x1: cx + lb.x1, y1: cy + lb.y1 };
          var hitArea = 0;
          var minDist = Infinity;
          for (var o = 0; o < obstacles.length; o++) {
            var ob = obstacles[o];
            if (boxesOverlap(wb, ob, padGap)) {
              hitArea += boxOverlapArea(wb, ob, padGap) + 1;
            }
            var d = boxDistance(wb, ob);
            if (d < minDist) minDist = d;
          }
          var dVc = Math.hypot(cx - geo.vc[0], cy - geo.vc[1]);
          var dEdge = Infinity;
          for (var e = 0, en = geo.pts.length; e < en; e++) {
            var ea = geo.pts[e], eb = geo.pts[(e + 1) % en];
            var de = distToSeg(cx, cy, ea[0], ea[1], eb[0], eb[1]);
            if (de < dEdge) dEdge = de;
          }
          if (hitArea === 0) {
            var sc = (insidePoly ? Math.min(dEdge, geo.r) * 1.8 : -dEdge * 1.2)
              + Math.min(minDist, unit * 0.08) * 1.2
              - dVc * 0.35;
            if (!bestClear || sc > bestClear.sc) {
              bestClear = { x: cx, y: cy, wb: wb, sc: sc };
            }
          } else {
            var pen = -hitArea * 100 - dVc * 0.2;
            if (!bestAny || pen > bestAny.sc) {
              bestAny = { x: cx, y: cy, wb: wb, sc: pen };
            }
          }
        }
        return { clear: bestClear, fallback: bestAny };
      }

      var scaleSteps = [1.0, 0.9, 0.8, 0.72, 0.64];
      var chosen = null;
      var chosenFs = fsInit;
      var bestFallback = null;
      var bestFallbackFs = fsInit;

      for (var si = 0; si < scaleSteps.length; si++) {
        var fsTry = Math.max(2.8, fsInit * scaleSteps[si]);
        var lb = measureLabelLocal(fsTry);
        var resIn = evaluateCands(inCands, lb, true);
        if (resIn.clear) {
          chosen = resIn.clear;
          chosenFs = fsTry;
          break;
        }
        if (resIn.fallback && (!bestFallback || resIn.fallback.sc > bestFallback.sc)) {
          bestFallback = resIn.fallback;
          bestFallbackFs = fsTry;
        }
      }
      if (!chosen) {
        for (var sj = 0; sj < scaleSteps.length; sj++) {
          var fsTry2 = Math.max(2.8, fsInit * scaleSteps[sj]);
          var lb2 = measureLabelLocal(fsTry2);
          var resNear = evaluateCands(nearCands, lb2, false);
          if (resNear.clear) {
            chosen = resNear.clear;
            chosenFs = fsTry2;
            break;
          }
          if (resNear.fallback && (!bestFallback || resNear.fallback.sc > bestFallback.sc)) {
            bestFallback = resNear.fallback;
            bestFallbackFs = fsTry2;
          }
        }
      }

      var finalPick = chosen || bestFallback || { x: geo.vc[0], y: geo.vc[1], wb: null };
      var finalFs = chosen ? chosenFs : bestFallbackFs;
      var finalLb = measureLabelLocal(finalFs);
      var lx = finalPick.x, ly = finalPick.y;
      t1.setAttribute('x', lx.toFixed(1));
      t1.setAttribute('y', (ly - finalFs * 0.48).toFixed(1));
      t2.setAttribute('x', lx.toFixed(1));
      t2.setAttribute('y', (ly + finalFs * 0.70).toFixed(1));

      placedLabelBoxes.push({
        x0: lx + finalLb.x0, y0: ly + finalLb.y0,
        x1: lx + finalLb.x1, y1: ly + finalLb.y1
      });
    });

    // 5) 이동된 핀·라벨이 viewBox 밖으로 잘리지 않도록 보정
    var allBoxes = pinObstacles.concat(placedLabelBoxes);
    var minX = vx, minY = vy, maxX = vx + vw, maxY = vy + vh;
    allBoxes.forEach(function (b) {
      if (b.x0 - 3 < minX) minX = b.x0 - 3;
      if (b.y0 - 3 < minY) minY = b.y0 - 3;
      if (b.x1 + 3 > maxX) maxX = b.x1 + 3;
      if (b.y1 + 3 > maxY) maxY = b.y1 + 3;
    });
    if (minX < vx || minY < vy || maxX > vx + vw || maxY > vy + vh) {
      svg.setAttribute('viewBox', minX.toFixed(1) + ' ' + minY.toFixed(1) + ' ' + (maxX - minX).toFixed(1) + ' ' + (maxY - minY).toFixed(1));
    }
  }

  /* =========================================================
     바깥 대학 이름표 · 확대/이동
     ========================================================= */
  function wideSide(u) {
    var x = u.pos[0], y = u.pos[1];
    var dl = (x - MAP_BBOX.x0) / (MAP_BBOX.x1 - MAP_BBOX.x0);
    var dr = (MAP_BBOX.x1 - x) / (MAP_BBOX.x1 - MAP_BBOX.x0);
    var dt = (y - MAP_BBOX.y0) / (MAP_BBOX.y1 - MAP_BBOX.y0);
    var db = (MAP_BBOX.y1 - y) / (MAP_BBOX.y1 - MAP_BBOX.y0);
    var m = Math.min(dl, dr, dt, db);
    if (m === dt) return 'N';
    if (m === db) return 'S';
    if (m === dl) return 'W';
    return 'E';
  }

  function highlightHqDot(schoolId, on) {
    var dot = layer.dots && layer.dots.querySelector('.hq-dot[data-school="' + schoolId + '"]');
    if (dot) dot.classList.toggle('hl', on);
  }

  function buildBadges() {
    G.SCHOOL_LIST.forEach(function (u) {
      var s = G.SCHOOLS[u.id];
      var hq = G.HQS[u.hqId];
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'uni-badge';
      b.dataset.zone = hq.zoneId;
      b.dataset.hq = u.hqId;
      b.dataset.school = u.id;
      b.title = s.name + ' · 누르면 구역 상세';
      b.innerHTML = '<span class="ub-strip" style="background:' + s.color + '"></span><span class="ub-name">' + s.short + '</span>';
      b.addEventListener('mouseenter', function () { highlightHqDot(u.id, true); });
      b.addEventListener('mouseleave', function () { highlightHqDot(u.id, false); });
      b.addEventListener('focus', function () { highlightHqDot(u.id, true); });
      b.addEventListener('blur', function () { highlightHqDot(u.id, false); });
      uniBadges[u.id] = b;
    });
  }

  function syncUniToggleBtn() {
    if (!els.uniToggleBtn) return;
    els.uniToggleBtn.textContent = ui.showUniNames ? '🏫 대학 이름: ON' : '🏫 대학 이름: OFF';
    els.uniToggleBtn.setAttribute('aria-pressed', ui.showUniNames ? 'true' : 'false');
    els.uniToggleBtn.classList.toggle('is-off', !ui.showUniNames);
    if (els.mapFrame) els.mapFrame.classList.toggle('hide-uni-names', !ui.showUniNames);
  }

  function setShowUniNames(on) {
    ui.showUniNames = !!on;
    try { localStorage.setItem(UNI_NAMES_KEY, ui.showUniNames ? '1' : '0'); } catch (e) {}
    syncUniToggleBtn();
    layoutMap();
    if (ui.focusedGu) renderGuFocus();
  }

  function assignBadges(narrow) {
    var groups = { N: [], S: [], W: [], E: [] };
    if (narrow) {
      var byY = G.SCHOOL_LIST.slice().sort(function (a, b) { return a.pos[1] - b.pos[1]; });
      var half = Math.ceil(byY.length / 2);
      groups.N = byY.slice(0, half).sort(function (a, b) { return a.pos[0] - b.pos[0]; });
      groups.S = byY.slice(half).sort(function (a, b) { return a.pos[0] - b.pos[0]; });
    } else {
      G.SCHOOL_LIST.forEach(function (u) { groups[wideSide(u)].push(u); });
      groups.N.sort(function (a, b) { return a.pos[0] - b.pos[0]; });
      groups.S.sort(function (a, b) { return a.pos[0] - b.pos[0]; });
      groups.W.sort(function (a, b) { return a.pos[1] - b.pos[1]; });
      groups.E.sort(function (a, b) { return a.pos[1] - b.pos[1]; });
    }
    var map = { N: els.bandN, S: els.bandS, W: els.bandW, E: els.bandE };
    Object.keys(map).forEach(function (k) {
      var band = map[k];
      while (band.firstChild) band.removeChild(band.firstChild);
      groups[k].forEach(function (u) { band.appendChild(uniBadges[u.id]); });
      band.style.display = (ui.showUniNames && groups[k].length) ? 'flex' : 'none';
    });
  }

  function placeBand(el, o) {
    el.style.left = (o.left != null ? o.left + 'px' : 'auto');
    el.style.top = (o.top != null ? o.top + 'px' : 'auto');
    el.style.width = (o.width != null ? o.width + 'px' : 'auto');
    el.style.height = (o.height != null ? o.height + 'px' : 'auto');
    el.style.right = (o.right != null ? o.right + 'px' : 'auto');
    el.style.bottom = (o.bottom != null ? o.bottom + 'px' : 'auto');
  }

  function layoutMap() {
    var narrow = window.innerWidth <= 980;
    var box = els.mapBox.getBoundingClientRect();
    var boxCs = window.getComputedStyle ? window.getComputedStyle(els.mapBox) : null;
    var boxPadX = boxCs ? (parseFloat(boxCs.paddingLeft) || 0) + (parseFloat(boxCs.paddingRight) || 0) : 0;
    var fwAvail = Math.max(240, Math.floor(box.width - boxPadX));
    var cw, ch, inner, topH = 0, botH = 0, sideW = 0;

    if (narrow) {
      cw = Math.max(200, fwAvail - 6);
      els.mapFrame.style.width = fwAvail + 'px';
      assignBadges(true);
      if (ui.showUniNames) {
        placeBand(els.bandN, { left: 0, top: 0, width: cw });
        placeBand(els.bandS, { left: 0, bottom: 0, width: cw });
        placeBand(els.bandW, { left: 0, top: 0, width: 1, height: 1 });
        placeBand(els.bandE, { left: 0, top: 0, width: 1, height: 1 });
        topH = els.bandN.offsetHeight;
        botH = els.bandS.offsetHeight;
      } else {
        topH = 0; botH = 0;
      }
      var iw = cw, ih = Math.round(iw * MAP.height / MAP.width);
      inner = { x: 0, y: topH, w: iw, h: ih };
      ch = topH + ih + botH;
      els.mapFrame.style.height = (ch + 6) + 'px';
      if (ui.showUniNames) {
        placeBand(els.bandN, { left: 0, top: 0, width: cw, height: topH });
        placeBand(els.bandS, { left: 0, bottom: 0, width: cw, height: botH });
      }
    } else {
      cw = Math.max(320, fwAvail - 6);
      ch = Math.max(300, Math.floor(box.height) - 6);
      els.mapFrame.style.width = fwAvail + 'px';
      els.mapFrame.style.height = (ch + 6) + 'px';
      assignBadges(false);
      if (ui.showUniNames) {
        placeBand(els.bandN, { left: 0, top: 0, width: cw });
        placeBand(els.bandS, { left: 0, bottom: 0, width: cw });
        placeBand(els.bandW, { left: 6, top: 0, height: ch });
        placeBand(els.bandE, { right: 6, top: 0, height: ch });
        topH = els.bandN.offsetHeight;
        botH = els.bandS.offsetHeight;
        sideW = Math.max(els.bandW.offsetWidth, els.bandE.offsetWidth, 40);
        var ih2 = ch - topH - botH - 8, iw2 = ih2 * MAP.width / MAP.height;
        for (var it = 0; it < 4; it++) {
          var maxIw = cw - 2 * (sideW + 10);
          var useIw = Math.min(iw2, maxIw), useIh = useIw * MAP.height / MAP.width;
          placeBand(els.bandW, { left: 6, top: topH + 4, width: sideW, height: Math.round(useIh) });
          placeBand(els.bandE, { right: 6, top: topH + 4, width: sideW, height: Math.round(useIh) });
          var needW = Math.max(els.bandW.scrollWidth, els.bandE.scrollWidth);
          if (needW <= sideW + 1) break;
          sideW = needW + 2;
        }
        var maxIw2 = cw - 2 * (sideW + 10);
        var fw2 = Math.min(ih2 * MAP.width / MAP.height, maxIw2);
        var fh2 = fw2 * MAP.height / MAP.width;
        inner = {
          x: Math.round((cw - fw2) / 2),
          y: Math.round(topH + (ch - topH - botH - fh2) / 2),
          w: Math.round(fw2), h: Math.round(fh2)
        };
        placeBand(els.bandN, { left: 0, top: 0, width: cw, height: topH });
        placeBand(els.bandS, { left: 0, bottom: 0, width: cw, height: botH });
        placeBand(els.bandW, { left: Math.max(2, inner.x - sideW - 6), top: inner.y, width: sideW, height: inner.h });
        placeBand(els.bandE, { right: Math.max(2, inner.x - sideW - 6), top: inner.y, width: sideW, height: inner.h });
      } else {
        topH = 0; botH = 0; sideW = 0;
        var pad = 10;
        var availW = Math.max(240, cw - pad * 2);
        var availH = Math.max(220, ch - pad * 2);
        var fwOff = Math.min(availW, availH * MAP.width / MAP.height);
        var fhOff = fwOff * MAP.height / MAP.width;
        inner = {
          x: Math.round((cw - fwOff) / 2),
          y: Math.round((ch - fhOff) / 2),
          w: Math.round(fwOff), h: Math.round(fhOff)
        };
      }
    }

    els.mapInner.style.left = inner.x + 'px';
    els.mapInner.style.top = inner.y + 'px';
    els.mapInner.style.width = inner.w + 'px';
    els.mapInner.style.height = inner.h + 'px';
    if (narrow && els.mapToolbarActions) {
      if (els.zoomControls.parentNode !== els.mapToolbarActions) {
        els.mapToolbarActions.appendChild(els.zoomControls);
      }
      els.zoomControls.style.left = '';
      els.zoomControls.style.top = '';
    } else {
      if (els.zoomControls.parentNode !== els.mapFrame) {
        els.mapFrame.insertBefore(els.zoomControls, els.guFocusView);
      }
      var zcW = els.zoomControls.offsetWidth || 40;
      els.zoomControls.style.left = Math.max(4, inner.x + inner.w - zcW - 8) + 'px';
      els.zoomControls.style.top = (inner.y + 8) + 'px';
    }

    layout = { narrow: narrow, cw: cw, ch: ch, inner: inner, topH: topH, botH: botH, sideW: sideW };

    clampPan();
    applyTransform();
  }

  function applyTransform() {
    els.mapZoom.style.transform = 'translate(' + zoom.tx.toFixed(1) + 'px,' + zoom.ty.toFixed(1) + 'px) scale(' + zoom.scale.toFixed(3) + ')';
    els.zoomLevel.textContent = Math.round(zoom.scale * 100) + '%';
    els.mapFrame.classList.toggle('zoomed', zoom.scale > 1.001);
  }

  function clampPan() {
    var minTx = layout.cw * (1 - zoom.scale), minTy = layout.ch * (1 - zoom.scale);
    zoom.tx = clamp(isFinite(zoom.tx) ? zoom.tx : 0, minTx, 0);
    zoom.ty = clamp(isFinite(zoom.ty) ? zoom.ty : 0, minTy, 0);
    if (zoom.scale <= 1.0001) { zoom.tx = 0; zoom.ty = 0; }
  }

  function zoomAt(px, py, ns) {
    ns = clamp(ns, 1, ZOOM_MAX);
    var k = ns / zoom.scale;
    zoom.tx = px - (px - zoom.tx) * k;
    zoom.ty = py - (py - zoom.ty) * k;
    zoom.scale = ns;
    clampPan();
    applyTransform();
  }
  function zoomBy(factor) {
    zoomAt(layout.cw / 2, layout.ch / 2, zoom.scale * factor);
  }
  function zoomReset() {
    zoom.scale = 1; zoom.tx = 0; zoom.ty = 0;
    applyTransform();
  }
  function localPoint(e) {
    var r = els.mapFrame.getBoundingClientRect();
    return { x: e.clientX - r.left - els.mapFrame.clientLeft, y: e.clientY - r.top - els.mapFrame.clientTop };
  }

  function updateBadgeStates() {
    G.SCHOOL_LIST.forEach(function (u) {
      var b = uniBadges[u.id];
      if (!b) return;
      var hq = G.HQS[u.hqId];
      var h = state.hqs[u.hqId];
      b.classList.toggle('selected', ui.selectedZone === hq.zoneId);
      b.classList.toggle('stolen', h.owner !== h.originalOwner);
    });
  }

  function bindMapGestures() {
    els.mapFrame.addEventListener('pointerdown', function (e) {
      suppressClick = false;
      if (ui.focusedGu) return;
      if (e.target.closest && e.target.closest('.zoom-controls')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        gesture.moved = false; gesture.pinch = false;
        gesture.startX = e.clientX; gesture.startY = e.clientY;
        gesture.startTx = zoom.tx; gesture.startTy = zoom.ty;
      } else if (pointers.size === 2) {
        var arr = Array.from(pointers.values());
        gesture.pinch = true; gesture.moved = true;
        gesture.pinchDist = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y) || 1;
        var mid = localPoint({ clientX: (arr[0].x + arr[1].x) / 2, clientY: (arr[0].y + arr[1].y) / 2 });
        gesture.pinchMidX = mid.x; gesture.pinchMidY = mid.y;
        gesture.pinchScale = zoom.scale; gesture.pinchTx = zoom.tx; gesture.pinchTy = zoom.ty;
      }
    });

    window.addEventListener('pointermove', function (e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1 && !gesture.pinch) {
        var dx = e.clientX - gesture.startX, dy = e.clientY - gesture.startY;
        if (zoom.scale <= 1.001) {
          // 100% 기본 배율에서는 한 손가락 세로/가로 스와이프가 페이지 스크롤을 가로채지 않게 둠
          if (!gesture.moved && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) gesture.moved = true;
          return;
        }
        if (!gesture.moved && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) gesture.moved = true;
        if (gesture.moved) {
          zoom.tx = gesture.startTx + dx; zoom.ty = gesture.startTy + dy;
          clampPan(); applyTransform();
          els.mapFrame.classList.add('dragging');
          if (e.cancelable) e.preventDefault();
        }
      } else if (pointers.size === 2 && gesture.pinch) {
        var arr = Array.from(pointers.values());
        var dist = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y) || 1;
        var mid = localPoint({ clientX: (arr[0].x + arr[1].x) / 2, clientY: (arr[0].y + arr[1].y) / 2 });
        var ns = clamp(gesture.pinchScale * dist / gesture.pinchDist, 1, ZOOM_MAX);
        var ratio = ns / gesture.pinchScale;
        zoom.scale = ns;
        zoom.tx = mid.x - (gesture.pinchMidX - gesture.pinchTx) * ratio;
        zoom.ty = mid.y - (gesture.pinchMidY - gesture.pinchTy) * ratio;
        clampPan(); applyTransform();
        if (e.cancelable) e.preventDefault();
      }
    }, { passive: false });

    function endPointer(e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      els.mapFrame.classList.remove('dragging');
      if (pointers.size === 0) {
        if (gesture.moved) suppressClick = true;
        gesture.pinch = false; gesture.moved = false;
      } else if (pointers.size === 1) {
        var p = pointers.values().next().value;
        gesture.startX = p.x; gesture.startY = p.y; gesture.startTx = zoom.tx; gesture.startTy = zoom.ty;
        gesture.pinch = false; gesture.moved = true;
      }
    }
    window.addEventListener('pointerup', endPointer);
    window.addEventListener('pointercancel', endPointer);

    // 드래그·핀치 직후의 클릭(탭 오작동) 차단
    els.mapFrame.addEventListener('click', function (e) {
      if (suppressClick) { e.stopPropagation(); e.preventDefault(); suppressClick = false; }
    }, true);

    els.mapFrame.addEventListener('wheel', function (e) {
      if (ui.focusedGu) return;
      e.preventDefault();
      var p = localPoint(e);
      var unit = e.deltaMode === 1 ? 32 : 1;
      var factor = Math.exp(-e.deltaY * unit * 0.0016);
      zoomAt(p.x, p.y, zoom.scale * factor);
    }, { passive: false });

    els.zoomIn.addEventListener('click', function () { zoomBy(ZOOM_STEP); });
    els.zoomOut.addEventListener('click', function () { zoomBy(1 / ZOOM_STEP); });
    els.zoomReset.addEventListener('click', zoomReset);

    // 1단계 서울 전체 지도 클릭:
    // - 바깥 대학 이름표(.uni-badge) 클릭 → 해당 구 펼치기 + 해당 대학 본진 구역 패널 바로 열기
    // - 지도 안쪽(구 폴리곤 · 구 이름표 · 본진 핀 · 교전 클러스터) 클릭 → 2단계: 해당 구 지도 크게 펼치기
    els.mapZoom.addEventListener('click', function (e) {
      var badge = e.target.closest ? e.target.closest('.uni-badge') : null;
      if (badge && badge.dataset.zone) {
        var bz = G.ZONE_MAP[badge.dataset.zone];
        if (bz) enterGuView(bz.gu);
        openZonePanel(badge.dataset.zone, badge.dataset.hq || null);
        return;
      }
      var guLbl = e.target.closest ? e.target.closest('text.gu-label[data-gu]') : null;
      if (guLbl && guLbl.dataset.gu) {
        enterGuView(guLbl.dataset.gu);
        return;
      }
      var zEl = e.target.closest ? e.target.closest('[data-zone]') : null;
      if (!zEl) return;
      var z = G.ZONE_MAP[zEl.dataset.zone];
      if (z) enterGuView(z.gu);
    });

    // 2단계 펼쳐진 구 지도 안의 칸·본진 핀 클릭 → 3단계: 그 칸 점령/방어 패널
    els.guFocusSvg.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('[data-zone]') : null;
      if (!el) return;
      openZonePanel(el.dataset.zone, el.dataset.hq || null);
    });
    els.guBackBtn.addEventListener('click', function () { exitGuView(); });
  }

  /* =========================================================
     헤더 · 사이드바
     ========================================================= */
  function renderHeader() {
    var u = state.user;
    if (u.kakao) {
      var sc = (u.mySchool && u.schoolLocked) ? G.SCHOOLS[u.mySchool] : null;
      els.profileBtn.innerHTML = sc ? ('👤 ' + sc.short + ' · ' + u.balance + 'P') : '👤 대학 확정 필요';
    } else {
      els.profileBtn.innerHTML = '👤 로그인';
    }

    var s = state.season;
    if (s.endsAt) {
      els.seasonChip.classList.add('dominion');
      els.seasonTitle.textContent = '시즌 ' + s.id + ' · 전 구역 점령 완료!';
      els.seasonSub.textContent = '72시간 카운트다운 · 끝나면 시즌 리셋';
      els.seasonTimer.textContent = G.formatDuring(s.endsAt - Date.now());
      els.seasonTimer.dataset.until = s.endsAt;
      els.seasonTimer.dataset.kind = 'season';
    } else {
      els.seasonChip.classList.remove('dominion');
      var owned = G.allCapturedCount();
      els.seasonTitle.textContent = '시즌 ' + s.id + ' · 전 구역 점령 후 72시간';
      els.seasonSub.textContent = '점령 ' + owned + '/' + G.ZONES.length + '구역 · 남은 구역 ' + (G.ZONES.length - owned) + '개';
      els.seasonTimer.textContent = '72:00:00';
      delete els.seasonTimer.dataset.until;
    }

    var items = state.billboard.slice(0, 3).map(function (b) {
      return '<span class="' + (b.cls || '') + '">' + esc(b.text) + '</span>';
    }).join('');
    els.billboardTrack.innerHTML = items + items;
  }

  function renderMe() {
    var u = state.user;
    var limited = G.isRoundLimited();
    var html = '';
    if (!u.kakao) {
      var left = G.roundsLeft();
      html =
        '<div class="panel-title"><span>🎮 내 상태</span><small>' + (limited ? '비로그인 체험' : '무제한 테스트') + '</small></div>' +
        '<div class="me-top"><div class="me-badge empty">?</div>' +
        '<div><div class="me-name">게스트 탐험가</div>' +
        '<div class="me-status">' + (limited
          ? ('비로그인 체험 <span class="warn">' + left + '/3판</span> 남음 · 자동 저장')
          : '<span class="ok">판수 무제한 · 자동 저장</span> · 로그인 시 합산') + '</div></div></div>' +
        '<div class="me-points"><span class="num">' + u.pendingPoints + '</span><span class="unit">P 저장됨 (로그인 시 합산)</span></div>' +
        '<div class="me-bars">' +
        '<div class="mini-stat"><div class="k">' + (limited ? '오늘 체험' : '플레이 판수') + '</div><div class="v">' + (limited ? ((3 - left) + ' / 3판') : (u.anonTrialUsed + '판 (무제한)')) + '</div></div>' +
        '<div class="mini-stat"><div class="k">로그인하면</div><div class="v">+' + u.pendingPoints + 'P 반영</div></div></div>' +
        '<div class="me-actions"><button type="button" class="pbtn gold" data-me="login">💬 카카오 로그인</button>' +
        '<button type="button" class="pbtn ghost small" data-me="info">혜택 보기</button></div>';
    } else {
      var sc = (u.mySchool && u.schoolLocked) ? G.SCHOOLS[u.mySchool] : null;
      var left2 = G.roundsLeft();
      var cap = G.dailyCap();
      html =
        '<div class="panel-title"><span>🎮 내 상태</span><small>' + (!u.schoolLocked ? '대학 미확정' : (u.verified ? '학교메일 인증 ✓' : '카카오 로그인')) + '</small></div>' +
        '<div class="me-top"><div class="me-badge" style="background:' + (sc ? sc.color : '#8C7F6B') + '">' + (sc ? sc.short : '?') + '</div>' +
        '<div><div class="me-name">' + (sc ? sc.name : u.nickname + ' · 대학 미확정') + '</div>' +
        '<div class="me-status">' + (!u.schoolLocked
          ? '<span class="warn">대학 확정 필요</span> · 확정해야 문제 풀기·점령 참여'
          : (u.verified
            ? ('<span class="ok">🎓 ' + esc(u.verifiedDomain) + ' 인증</span>' + (limited ? ' · 하루 5판' : ' · 무제한') + ' · 🎁 응모권')
            : ('<span class="warn">미인증</span>' + (limited ? ' · 하루 3판' : ' · 무제한') + ' · 보유 상한 300P · 🎁 X'))) + '</div></div></div>' +
        '<div class="me-points"><span class="num">' + u.balance + '</span><span class="unit">P 보유</span>' +
        '<span class="trial">' + (limited ? ('오늘 남은 판 ' + left2 + '/' + G.roundLimit()) : ('무제한 · ' + u.daily.roundsUsed + '판')) + '</span></div>' +
        '<div class="me-bars">' +
        '<div class="mini-stat"><div class="k">최대 보유 (상한 ' + cap + 'P)</div><div class="v">' + u.balance + ' / ' + cap + 'P</div></div>' +
        '<div class="mini-stat"><div class="k">' + (u.verified ? '🎁 기프티콘 응모권' : '🎓 학교 메일 인증') + '</div>' +
        '<div class="v">' + (u.verified ? (u.gifticonTickets > 0 ? '1장 보유' : '오늘 사용 완료 ✓') : '→ 보유 상한 400P·🎁') + '</div></div></div>' +
        '<div class="me-actions">' + (!u.schoolLocked ? '<button type="button" class="pbtn gold small" data-me="info">🏫 대학 확정하기</button>' : (u.verified ? '' : '<button type="button" class="pbtn purple small" data-me="info">🎓 학교 메일 인증</button>')) +
        '<button type="button" class="pbtn ghost small" data-me="info">내 정보</button>' +
        '<button type="button" class="pbtn ghost small" data-me="rank">🏆 랭킹</button></div>';
    }
    els.meCard.innerHTML = html;

    if (!u.kakao) {
      els.mobileMe.innerHTML = u.pendingPoints > 0
        ? ('<b>' + u.pendingPoints + 'P 저장됨</b>로그인하면 지도에 합산')
        : (limited ? ('<b>체험 ' + G.roundsLeft() + '/3판</b>자동 저장 · 로그인 시 합산') : '<b>무제한 테스트 중</b>자동 저장 · 로그인 시 합산');
    } else {
      var sc2 = (u.mySchool && u.schoolLocked) ? G.SCHOOLS[u.mySchool] : null;
      els.mobileMe.innerHTML = !u.schoolLocked
        ? ('<b>대학 확정 필요</b>' + u.balance + 'P · 확정 후 참여')
        : ('<b>' + u.balance + 'P' + (sc2 ? ' · ' + sc2.short : '') + '</b>' +
          (u.verified ? '🎓 인증' : '미인증') + (limited ? (' · 남은 판 ' + G.roundsLeft() + '/' + G.roundLimit()) : ' · 무제한 테스트'));
    }
    els.quizMeta.textContent = !u.kakao
      ? (limited ? ('체험 ' + G.roundsLeft() + '/3판 남음 · 로그인하면 지도 반영') : '지금은 판수 제한 없이 무제한 테스트 중 · 로그인하면 지도 반영')
      : (!u.schoolLocked ? '소속 대학을 확정하면 문제 풀기·지도 점령에 참여할 수 있어요'
        : (limited ? ('오늘 남은 판 ' + G.roundsLeft() + '/' + G.roundLimit() + ' · 보유 ' + u.balance + 'P') : ('무제한 테스트 중 · 보유 ' + u.balance + 'P')));
  }

  function renderFeed() {
    els.feedList.innerHTML = state.feed.slice(0, 20).map(function (f) {
      return '<li class="' + (f.cls || '') + '">' + f.html + '<span class="ft">' + G.relativeTime(f.at) + '</span></li>';
    }).join('');
  }

  /* =========================================================
     구역 상세 패널
     ========================================================= */
  function gaugeRowHtml(g, mySchool) {
    var s = G.SCHOOLS[g.schoolId];
    return '<div class="gauge-row">' +
      badgeSpan(g.schoolId) +
      '<span class="gauge-name' + (g.schoolId === mySchool ? ' me' : '') + '">' + s.name.replace('학교', '') + '</span>' +
      '<span class="gauge-track"><span class="gauge-fill" style="width:' + g.pct + '%;--bar:' + s.color + '"></span></span>' +
      '<span class="gauge-val">' + g.value.toLocaleString() + ' / <b>' + g.target.toLocaleString() + '</b></span>' +
      '</div>';
  }

  function shieldChipHtml(until) {
    if (!G.isShielded(until)) return '<span class="shield-chip off">🛡 보호막 없음</span>';
    return '<span class="shield-chip hot" data-until="' + until + '" data-kind="shield">🛡 보호막 ' + G.formatDuring(until - Date.now()) + '</span>';
  }

  function renderZonePanel() {
    var zid = ui.selectedZone;
    if (!zid) return;
    var z = G.ZONE_MAP[zid];
    var st = state.zones[zid];
    var my = state.user.kakao ? state.user.mySchool : null;
    var owner = st.owner ? G.SCHOOLS[st.owner] : null;
    els.zonePanelTitle.textContent = z.name === z.gu ? z.gu : (z.name + ' · ' + z.gu);

    var html = '';

    // 1) 선택한 구 점령 현황 & 공격/방어 바로 표시 ('생활권 선택' · '🏴 구역 땅' 헤더 없음)
    var landAtt = G.gaugeList('land', zid);
    var landTarget = G.landTarget(zid);
    var landShield = G.isShielded(st.shieldUntil);
    var iOwnLand = !!(my && st.owner === my);
    var nextT = G.nextLandTarget(landTarget, !!owner);
    var landSub = owner
      ? owner.name + ' 점령 중 · 뺏으면 <b>+' + G.RULES.RANK_OWNED + '점</b> · 현재 목표 <b>' + landTarget.toLocaleString() + 'P</b> (점령 후 ' + nextT.toLocaleString() + 'P)'
      : '누구도 점령하지 않은 빈 땅 · 점령하면 <b>+' + G.RULES.RANK_EMPTY + '점</b> · 현재 목표 <b>' + landTarget.toLocaleString() + 'P</b> (점령 후 ' + nextT.toLocaleString() + 'P)';
    if (landAtt.length) landSub += '<br><span class="alert">⚔️ 교전 중!</span> 1위 ' + G.SCHOOLS[landAtt[0].schoolId].name + ' ' + landAtt[0].value.toLocaleString() + 'P';

    var atkDisabled = iOwnLand || landShield;
    var atkLabel = iOwnLand ? '🛡️ 우리 구역' : (landShield ? '🛡️ 보호막 ' + G.formatDuring(st.shieldUntil - Date.now()) : '⚔️ 공격 포인트 넣기');
    var defDisabled = !iOwnLand || landShield || landAtt.length === 0;

    html += '<div class="zone-owner-strip">' +
      (owner ? badgeSpan(st.owner, 'lg') + '<b>' + owner.name + '</b> 점령 중' : '<span class="me-badge empty" style="width:32px;height:32px;font-size:16px">⚪</span><b>빈 땅 (무주지)</b>') +
      shieldChipHtml(st.shieldUntil) +
      '</div>';

    html += '<div class="zone-block land">' +
      '<div class="zb-sub">' + landSub + '</div>' +
      '<div class="gauge-list">' +
      (landAtt.length
        ? landAtt.map(function (g) { return gaugeRowHtml(g, my); }).join('')
        : '<div class="gauge-empty">아직 공격 중인 학교가 없어요 — 평화 🕊️</div>') +
      '</div>' +
      '<div class="zb-actions">' +
      '<button type="button" class="pbtn red" data-act="attack" data-type="land" data-id="' + zid + '"' + (atkDisabled ? ' disabled' : '') + '>' + atkLabel + '</button>' +
      '<button type="button" class="pbtn blue" data-act="defend" data-type="land" data-id="' + zid + '"' + (defDisabled ? ' disabled' : '') + '>🛡️ 방어 포인트 넣기</button>' +
      '</div>' +
      '<div class="zb-note">🛡 방어 포인트는 공격 중인 1위 학교의 게이지부터 그만큼 깎아서 저지합니다.</div>' +
      '</div>';

    /* ---------- 2) 이 구 안의 대학 본진들 ---------- */
    if (z.hqs.length > 0) {
      html += '<div class="hq-section-title">🏰 이 구 안의 대학 본진' + (z.hqs.length > 1 ? ('들 (' + z.hqs.length + '곳)') : '') + '</div>';
    }
    z.hqs.forEach(function (hid) {
      var hq = G.HQS[hid];
      var h = state.hqs[hid];
      var orig = G.SCHOOLS[h.originalOwner];
      var ownerS = G.SCHOOLS[h.owner];
      var stolen = h.owner !== h.originalOwner;
      var hp = G.hqHp(h);
      var hqAtt = G.gaugeList('hq', hid);
      var hqShield = G.isShielded(h.shieldUntil);
      var iOwnHq = !!(my && h.owner === my);
      var iOrig = !!(my && h.originalOwner === my);
      var targetForMe = my ? G.hqTargetFor(h, my) : (stolen ? G.RULES.RECAPTURE_TARGET : G.RULES.HQ_TARGET);

      var hqSub = stolen
        ? '<span class="alert">🚨 ' + ownerS.name + '가 점령 중!</span> ' + orig.name + '은(는) <b>300P</b>로 재탈환 → HP 2,000 회복' +
          (iOrig ? '<span class="good"> — 지금 재탈환 가능!</span>' : '') + '<br>다른 학교는 2,000P로 뺏을 수 있어요.'
        : '공격 목표 <b>2,000P</b> · 뺏으면 <b>+' + G.RULES.RANK_HQ_STEAL + '점</b> + 전광판 속보!';
      if (!stolen && hp < G.RULES.HQ_HP && hqAtt.length) {
        hqSub += '<br><span class="alert">⚠️ 위기 경보! ' + G.SCHOOLS[hqAtt[0].schoolId].name + '의 공세로 HP가 ' + hp.toLocaleString() + '까지 떨어졌다!</span>';
      }

      var hqAtkDisabled = iOwnHq || hqShield;
      var hqAtkLabel;
      if (iOwnHq) hqAtkLabel = '🛡️ 우리 본진';
      else if (hqShield) hqAtkLabel = '🛡️ 보호막 ' + G.formatDuring(h.shieldUntil - Date.now());
      else if (stolen && iOrig) hqAtkLabel = '🔄 재탈환 포인트 넣기 (300P)';
      else hqAtkLabel = '⚔️ 공격 포인트 넣기';
      var hqDefDisabled = !iOwnHq || hqShield || hqAtt.length === 0;

      html += '<div class="zone-block hq' + (iOwnHq ? ' mine' : '') + '" data-hq-block="' + hid + '">' +
        '<div class="zb-head">' + badgeSpan(h.owner, 'lg') +
        '<div class="zb-title">🏰 ' + orig.name + ' 본진</div>' +
        '<div class="zb-tag">' + (stolen ? '👑 ' + ownerS.short + ' 점령' : 'HP <b>' + hp.toLocaleString() + '</b>/2,000') + '</div></div>' +
        '<div class="hp-bar' + (stolen ? ' enemy' : '') + '"><div class="hp-fill" style="width:' + Math.round(hp / G.RULES.HQ_HP * 100) + '%"></div>' +
        '<div class="hp-text">HP ' + hp.toLocaleString() + ' / 2,000' + (stolen ? ' — ' + ownerS.short + ' 점령 중' : '') + '</div></div>' +
        '<div class="zb-sub">' + hqSub + '</div>' +
        '<div class="gauge-list">' +
        (hqAtt.length
          ? hqAtt.map(function (g) { return gaugeRowHtml(g, my); }).join('')
          : '<div class="gauge-empty">아직 공격 중인 학교가 없어요 — 평화 🕊️</div>') +
        '</div>' +
        '<div class="zb-actions">' +
        '<button type="button" class="pbtn red" data-act="attack" data-type="hq" data-id="' + hid + '"' + (hqAtkDisabled ? ' disabled' : '') + '>' + hqAtkLabel + '</button>' +
        '<button type="button" class="pbtn blue" data-act="defend" data-type="hq" data-id="' + hid + '"' + (hqDefDisabled ? ' disabled' : '') + '>🛡️ 방어 포인트 넣기</button>' +
        '</div>' +
        '</div>';
    });

    els.zonePanelBody.innerHTML = html;
  }

  function openZonePanel(zoneId, focusHq) {
    if (!G.ZONE_MAP[zoneId]) return;
    ui.selectedZone = zoneId;
    ui.focusHq = focusHq || null;
    closeRankPanel(true);
    renderMapState();
    renderZonePanel();
    ui.zonePanelOpenedAt = Date.now();
    els.zonePanel.classList.add('open');
    els.zonePanel.setAttribute('aria-hidden', 'false');
    els.scrim.classList.add('show');
    if (focusHq) {
      var hqCard = els.zonePanelBody.querySelector('[data-hq-block="' + focusHq + '"]');
      if (hqCard) {
        hqCard.classList.add('focused');
        setTimeout(function () { hqCard.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 60);
      }
    } else {
      els.zonePanelBody.scrollTop = 0;
    }
  }

  function closeZonePanel(silent) {
    els.zonePanel.classList.remove('open');
    els.zonePanel.setAttribute('aria-hidden', 'true');
    ui.selectedZone = null;
    ui.focusHq = null;
    if (!silent) renderMapState();
    if (!els.rankPanel.classList.contains('open')) els.scrim.classList.remove('show');
  }

  /* =========================================================
     랭킹 패널
     ========================================================= */
  function renderRank() {
    var list = G.ranking();
    var my = state.user.mySchool;
    var html = '<div class="rank-head"><span>#</span><span>배지</span><span>대학</span><span>총점</span><span>점령 구역</span><span>뺏은 본진</span></div>';
    list.forEach(function (r, i) {
      var s = G.SCHOOLS[r.schoolId];
      html += '<div class="rank-row ' + (i === 0 ? 'top1' : i === 1 ? 'top2' : i === 2 ? 'top3' : '') + (r.schoolId === my ? ' mine' : '') + '">' +
        '<span class="rk">' + (i + 1) + '</span>' +
        badgeSpan(r.schoolId) +
        '<span class="rn">' + s.name + '</span>' +
        '<span class="rv">' + r.rankPoints + '</span>' +
        '<span class="vc">' + r.ownedZones + '</span>' +
        '<span class="vc">' + r.hqStolen + '</span>' +
        '</div>';
    });
    els.rankBody.innerHTML = html;
    els.rankNote.textContent = '시즌 ' + state.season.id + ' · 총점 = 랭킹 포인트(빈 땅 +1 / 소유 땅 +3 / 본진 뺏기 +10 / 재탈환 +5) · 점령 구역·뺏은 본진은 지도 실시간 반영';
  }

  function openRankPanel() {
    closeZonePanel(true);
    renderRank();
    els.rankPanel.classList.add('open');
    els.rankPanel.setAttribute('aria-hidden', 'false');
    els.scrim.classList.add('show');
  }
  function closeRankPanel(silent) {
    els.rankPanel.classList.remove('open');
    els.rankPanel.setAttribute('aria-hidden', 'true');
    if (!silent && !els.zonePanel.classList.contains('open')) els.scrim.classList.remove('show');
  }

  /* =========================================================
     토스트 · 모달
     ========================================================= */
  function toast(msg, type) {
    var d = document.createElement('div');
    d.className = 'toast ' + (type || '');
    d.innerHTML = msg;
    els.toastRoot.appendChild(d);
    while (els.toastRoot.children.length > 3) els.toastRoot.removeChild(els.toastRoot.firstChild);
    setTimeout(function () { if (d.parentNode) d.remove(); }, 3300);
  }

  function openLayer() {
    els.modalLayer.classList.add('open');
    els.modalLayer.setAttribute('aria-hidden', 'false');
  }
  function closeModal() {
    els.modalLayer.classList.remove('open');
    els.modalLayer.setAttribute('aria-hidden', 'true');
    els.modal.classList.remove('wide');
    window.UnivQuiz.abort();
    ui.spend = null;
  }

  /* =========================================================
     게임 가이드 모달 (? 버튼) — /guide.html 과 동일한 정적 콘텐츠
     ========================================================= */
  var GUIDE_MODAL_HTML = "<div class=\"guide-body\"><p class=\"doc-lead\">서울 25개 자치구·45개 생활권 구역에서 35개 대학이 맞붙는 비동기 픽셀 땅따먹기 퀴즈 게임입니다. 문제로 포인트를 모아 우리 학교 색으로 지도를 칠하는 방법을 처음부터 끝까지 정리했습니다.</p>\n\n  <h2 id=\"sec-basics\">1. 한 판 진행 방식 — 10초 · 3문제</h2>\n  <p>대학점령의 기본 행동은 <strong>[⚔️ 문제 풀기]</strong>입니다. 한 판을 시작하면 아래 순서로 진행됩니다.</p>\n  <ol>\n    <li><strong>난이도 선택</strong> — 🌱 하(문제당 10P), ⚡ 중(문제당 20P), 🔥 상(문제당 30P) 중 하나를 고릅니다. 난이도가 높을수록 한 문제의 배점이 커지지만 계산·추론의 난도도 올라갑니다.</li>\n    <li><strong>3·2·1 카운트다운</strong> — 3초 뒤 첫 문제가 화면에 나타납니다.</li>\n    <li><strong>문제당 10초 타이머</strong> — 한 판에 총 3문제가 출제되고, 문제가 화면에 뜨는 순간부터 10초가 흐릅니다. 4지선다 보기 중 하나를 누르면 즉시 정답 여부가 표시됩니다.</li>\n    <li><strong>정답 즉시 적립</strong> — 맞히면 해당 난이도 배점만큼 보유 포인트가 바로 늘어납니다(보유 상한까지). 틀리거나 시간이 초과되면 0P입니다.</li>\n    <li><strong>[다음 문제] 수동 진행</strong> — 피드백을 읽은 뒤 [다음 문제 →] 버튼을 눌러야 다음 문제로 넘어갑니다. 서두르지 않고 해설을 확인할 수 있습니다.</li>\n  </ol>\n  <p>한 판의 문제는 <strong>🧮 수리·암산, 🧠 수열·논리, ✏️ 어문·맞춤법, 🌍 시사·상식</strong> 4개 장르 중 3개가 무작위로 섞여 나오며, 각 문제는 정답 1개와 오답 3개로 이루어진 4지선다입니다. 한 판이 끝나면 결과 화면에서 맞힌 개수와 획득 포인트를 확인하고 [한 판 더 풀기] 또는 [지도에서 공격하기]로 이어갈 수 있습니다.</p>\n  <div class=\"note\">💾 <strong>이어서 풀기</strong> — 문제를 풀다가 새로고침하거나 앱을 나갔다 와도 진행 상황(남은 문제·이미 적립한 점수)이 브라우저에 저장됩니다. 다음에 문제 풀기 화면을 열면 [▶ 이어서 풀기] 버튼으로 이어서 진행할 수 있고, 비로그인 상태의 누적 점수도 브라우저에 자동 저장되어 로그인할 때 계정으로 합산됩니다.</div>\n\n  <h2 id=\"sec-points\">2. 점수·보유 상한 계산법</h2>\n  <table>\n    <thead>\n      <tr><th>난이도</th><th>문제당 배점</th><th>3문제 만점</th><th>특징</th></tr>\n    </thead>\n    <tbody>\n      <tr><td><b>🌱 하</b></td><td>10P</td><td>30P</td><td>복합 연산·할인 역산·계차수열·시침 각도·기본 상식 등 (기존 중 난도)</td></tr>\n      <tr><td><b>⚡ 중</b></td><td>20P</td><td>60P</td><td>두 자리 나눗셈·제곱차·교대 연산·포함배제·고난도 상식 (기존 상 난도)</td></tr>\n      <tr><td><b>🔥 상</b></td><td>30P</td><td>90P</td><td>3항 혼합 연산·복합 비율·할인+부가세·농도·3중 계차·교대 이중수열·심화 추론</td></tr>\n    </tbody>\n  </table>\n  <p><strong>보유(지갑) 상한</strong>은 한 번에 들고 있을 수 있는 포인트의 최대치입니다. 이전의 '저축 상한'과 달리, 포인트를 써서 보유량이 줄면 그만큼 다시 채울 수 있습니다.</p>\n  <ul>\n    <li><strong>비로그인 · 카카오 로그인(미인증):</strong> 최대 <strong>300P</strong> 보유</li>\n    <li><strong>학교 메일 인증 완료:</strong> 최대 <strong>400P</strong> 보유 + 🎁 기프티콘 응모권 1장</li>\n  </ul>\n  <p><strong>계산 예시 1)</strong> 보유 290P에서 ⚡ 중 난이도 문제 2개를 맞히면 +40P지만, 상한 300P에 막혀 <strong>10P만 반영</strong>되고 30P는 제외됩니다.<br />\n  <strong>계산 예시 2)</strong> 보유 300P인 상태에서 지도 공격에 100P를 쓰면 보유량이 200P로 줄어듭니다. 이제 다시 문제를 풀어 최대 300P(인증 시 400P)까지 적립할 수 있습니다.</p>\n  <p>한 판에서 얻은 포인트는 보유 한도 안에서 문제당 즉시 반영되며, 결과 화면에 반영분·초과 제외분이 함께 표시됩니다. 포인트는 서비스 안에서 공격·방어에만 쓰이며 현금으로 환전되지 않습니다.</p>\n\n  <h2 id=\"sec-map\">3. 지도 공격·방어 규칙</h2>\n  <p>서울 지도는 <strong>25개 자치구</strong> 위에 <strong>45개 생활권 구역</strong>으로 그려져 있습니다. 대학이 여러 곳 모인 자치구는 생활권으로 나뉘고, 각 대학은 자기 생활권 안에 <strong>본진 1칸</strong>을 가집니다. 구를 누르면 그 구의 상세 지도가 펼쳐지고, 각 칸을 눌러 포인트를 투입할 수 있습니다.</p>\n\n  <h3>칸 종류별 점령 목표</h3>\n  <table>\n    <thead>\n      <tr><th>대상</th><th>필요 포인트</th><th>설명</th></tr>\n    </thead>\n    <tbody>\n      <tr><td><b>빈 땅</b></td><td>100P</td><td>아직 어느 학교도 점령하지 않은 중립 칸</td></tr>\n      <tr><td><b>소유된 땅</b></td><td>200P~</td><td>다른 학교가 점령한 일반 칸. 점령·탈취될 때마다 목표치가 ×1.5로 증가</td></tr>\n      <tr><td><b>남의 본진</b></td><td>2,000P</td><td>다른 학교의 본진(HP 2,000). 점령하면 랭킹 +10점과 전체 전광판 속보</td></tr>\n      <tr><td><b>빼앗긴 본진 재탈환</b></td><td>300P</td><td>본진을 빼앗긴 원래 학교만 사용 가능. 성공 시 HP 2,000이 즉시 회복</td></tr>\n    </tbody>\n  </table>\n\n  <h3>학교별 독립 게이지 레이스</h3>\n  <p>점령은 학교별 독립 게이지 경쟁입니다. 여러 학교가 같은 칸에 포인트를 넣으면 학교마다 따로 게이지가 쌓이고, <strong>가장 먼저 목표치를 채운 학교</strong>가 그 칸을 가져갑니다. 점령이 일어나면 같은 칸에 있던 다른 학교들의 게이지는 초기화되고, 점령한 칸에는 <strong>2시간 보호막</strong>이 생겨 곧바로 빼앗기지 않습니다.</p>\n  <p><strong>방어(저지)</strong>는 우리 학교가 방어 포인트를 넣어, 해당 칸에서 앞서가고 있는 공격 학교의 게이지를 그만큼 깎는 방식입니다. 우리 학교 땅을 지킬 때는 공격보다 방어가 효율적일 수 있습니다.</p>\n  <p>구의 목표 점령치는 칸이 점령·탈취될 때마다 ×1.5씩 올라갑니다: <strong>100 → 200 → 300 → 450 → 670 → 1,000 → 1,500</strong>. 같은 땅을 여러 번 주고받을수록 점령 비용이 커지므로, 포인트를 어디에 집중할지 전략적으로 골라야 합니다.</p>\n  <p><strong>랭킹 점수</strong>는 빈 땅 점령 +1점, 소유된 땅 탈취 +3점, 남의 본진 점령 +10점, 본진 재탈환 +5점입니다. <strong>시즌</strong>은 전 구역이 모두 채워진 시점부터 72시간(3일) 카운트다운이 시작되고, 카운트다운이 끝나면 시즌이 마감되고 1위 학교 발표와 추첨이 진행된 뒤 다음 시즌이 시작됩니다.</p>\n\n  <h2 id=\"sec-seoul\">4. 서울 25개 구 거점 특징</h2>\n  <p>대학이 밀집한 곳은 생활권이 여러 개로 나뉘어 교전이 잦고, 대학이 없는 자치구는 통째로 하나의 넓은 중립 구역이 됩니다. 35개 대학 본진의 대략적인 위치는 아래 표와 같습니다.</p>\n  <table>\n    <thead>\n      <tr><th>자치구</th><th>구역(생활권)</th><th>본진 대학</th><th>특징</th></tr>\n    </thead>\n    <tbody>\n      <tr><td><b>종로구</b></td><td>혜화·성균관권 / 홍지·상명권</td><td>성균관대 · 상명대</td><td>도심 한복판 2개 교전 구역</td></tr>\n      <tr><td><b>중구</b></td><td>필동·동국권</td><td>동국대</td><td>서울 중심 단일 구역</td></tr>\n      <tr><td><b>용산구</b></td><td>청파·숙명권</td><td>숙명여대</td><td>한강 이북 관문</td></tr>\n      <tr><td><b>성동구</b></td><td>행당·한양권</td><td>한양대</td><td>한강변 단일 구역</td></tr>\n      <tr><td><b>광진구</b></td><td>화양·건국권 / 군자·세종권 / 광장·장신권</td><td>건국대 · 세종대 · 장로회신학대</td><td>동부 3개 교전 구역</td></tr>\n      <tr><td><b>동대문구</b></td><td>회기·경희권 / 이문·외대권 / 전농·시립권</td><td>경희대 · 한국외대 · 서울시립대</td><td>경희·외대·시립 3파전</td></tr>\n      <tr><td><b>중랑구</b></td><td>중랑구</td><td>—</td><td>대학 없는 중립 외곽 구역</td></tr>\n      <tr><td><b>성북구</b></td><td>안암·고려권 / 정릉숲·국민권 / 돈암·성신권 / 하월곡·동덕권 / 정릉·서경권 / 삼선·한성권</td><td>고려대 · 국민대 · 성신여대 · 동덕여대 · 서경대 · 한성대</td><td>전국 최다 6개 교전 구역</td></tr>\n      <tr><td><b>강북구</b></td><td>강북구</td><td>—</td><td>중립 외곽 구역</td></tr>\n      <tr><td><b>도봉구</b></td><td>쌍문·덕성권</td><td>덕성여대</td><td>북부 단일 거점</td></tr>\n      <tr><td><b>노원구</b></td><td>월계·광운권 / 공릉·과기권 / 공릉·서울여권 / 화랑·삼육권</td><td>광운대 · 서울과기대 · 서울여대 · 삼육대</td><td>노원 4개 교전 구역</td></tr>\n      <tr><td><b>은평구</b></td><td>은평구</td><td>—</td><td>서북부 중립 구역</td></tr>\n      <tr><td><b>서대문구</b></td><td>신촌·연세권 / 대현·이화권 / 남가좌·명지권 / 홍은·추계권</td><td>연세대 · 이화여대 · 명지대 · 추계예술대</td><td>신촌·이대 4개 교전 구역</td></tr>\n      <tr><td><b>마포구</b></td><td>신수·서강권 / 서교·홍익권</td><td>서강대 · 홍익대</td><td>서강·홍대 2개 교전 구역</td></tr>\n      <tr><td><b>양천구</b></td><td>양천구</td><td>—</td><td>서남부 중립 구역</td></tr>\n      <tr><td><b>강서구</b></td><td>강서구</td><td>—</td><td>서쪽 끝 중립 구역</td></tr>\n      <tr><td><b>구로구</b></td><td>구로구</td><td>—</td><td>서남부 중립 구역</td></tr>\n      <tr><td><b>금천구</b></td><td>금천구</td><td>—</td><td>남서부 중립 구역</td></tr>\n      <tr><td><b>영등포구</b></td><td>영등포구</td><td>—</td><td>여의도·영등포 중립 구역</td></tr>\n      <tr><td><b>동작구</b></td><td>흑석·중앙권 / 상도·숭실권 / 사당·총신권</td><td>중앙대 · 숭실대 · 총신대</td><td>동작 3개 교전 구역</td></tr>\n      <tr><td><b>관악구</b></td><td>관악·서울대권</td><td>서울대</td><td>관악산 아래 단일 거점</td></tr>\n      <tr><td><b>서초구</b></td><td>반포·가톨릭권 / 서초·교대권</td><td>가톨릭대 · 서울교대</td><td>강남권 서쪽 2개 교전 구역</td></tr>\n      <tr><td><b>강남구</b></td><td>강남구</td><td>—</td><td>대학 없는 최대 중립 구역</td></tr>\n      <tr><td><b>송파구</b></td><td>잠실·체대권</td><td>한국체육대</td><td>잠실 동부 단일 거점</td></tr>\n      <tr><td><b>강동구</b></td><td>강동구</td><td>—</td><td>동쪽 끝 중립 구역</td></tr>\n    </tbody>\n  </table>\n  <div class=\"note\">🗺️ 대학이 없는 중립 구역은 목표치가 낮은 빈 땅(100P)으로 시작해 비교적 적은 포인트로도 넓은 면적을 차지할 수 있습니다. 반면 대학 밀집 구역은 본진(2,000P)과 생활권 칸들이 맞붙어 대규모 전선이 형성됩니다.</div>\n\n  <h2 id=\"sec-bank\">5. 문제 은행과 중복 방지</h2>\n  <p>대학점령의 문제는 <strong>3개 난이도 × 4개 장르</strong>로 구성되며, 난이도마다 수천 가지의 서로 다른 문제가 출제됩니다. 문제는 두 종류입니다.</p>\n  <ul>\n    <li><strong>정적 문제(어문·맞춤법, 시사·상식, 논리·추론):</strong> 표준어·맞춤법·사자성어·경제·역사·과학·지리·IT 등 정답이 검증된 문항 풀</li>\n    <li><strong>동적 생성 문제(수리·암산, 수열·추론):</strong> 숫자 범위와 패턴 조합을 매번 새로 뽑아 계산식·수열을 즉석에서 만드는 문항</li>\n  </ul>\n  <p><strong>중복 출제 방지 구조</strong> — 같은 문제가 다시 나오지 않도록 출제 이력을 이용자 브라우저(localStorage)에 저장합니다.</p>\n  <ol>\n    <li><strong>정적 문제는 셔플 덱으로 출제:</strong> 장르·난이도별로 문항을 무작위 순서의 덱으로 만들어, 덱을 한 바퀴 다 소진하기 전에는 같은 문제가 절대 다시 나오지 않습니다.</li>\n    <li><strong>동적 문제는 정규화 키로 기억:</strong> 수식·수열 시그니처와 정답 텍스트를 해시한 키를 장르·난이도별로 최근 800개, 전체 최근 500개까지 기억해 동일·유사 문제와 연속 패턴을 피합니다.</li>\n    <li><strong>한 판 내 중복 0건:</strong> 한 판의 3문제는 서로 다른 장르로 뽑고, 같은 판 안에서 문제가 겹치면 즉시 다른 문제로 교체합니다.</li>\n    <li><strong>덱 소진 시에만 리셋:</strong> 해당 난이도의 정적 문제를 전부 소진한 경우에만 덱을 새로 셔플하며, 직전 마지막 문제들은 새 덱의 맨 뒤로 배치해 바로 반복되지 않게 합니다.</li>\n  </ol>\n\n  <h2 id=\"sec-faq\">6. 자주 묻는 질문(FAQ)</h2>\n  <div class=\"faq-item\"><p class=\"q\">Q. 카카오 로그인 없이도 플레이할 수 있나요?</p><p class=\"a\">네. 비로그인 상태로도 문제를 바로 풀 수 있고 점수는 브라우저에 자동 저장됩니다. 카카오로 로그인하면 그때까지 모은 점수가 계정으로 합산되고 내 학교 이름으로 지도에 반영됩니다.</p></div>\n  <div class=\"faq-item\"><p class=\"q\">Q. 학교 메일 인증은 왜 필요한가요?</p><p class=\"a\">학교 메일(@*.ac.kr, skku.edu, dongguk.edu 등) 6자리 인증코드로 재학·졸업 여부를 확인합니다. 인증하면 보유 상한이 300P에서 400P로 늘어나고, 내 학교가 자동 설정되며, 기프티콘 응모권 1장이 지급됩니다.</p></div>\n  <div class=\"faq-item\"><p class=\"q\">Q. 응모권은 어떻게 사용하나요?</p><p class=\"a\">학교 메일 인증을 마치면 프로필의 '기프티콘 응모권' 영역에 [응모하기] 버튼이 생깁니다. 누르면 해당 시즌 추첨에 자동 응모되며, 추첨은 시즌 종료 후 진행됩니다.</p></div>\n  <div class=\"faq-item\"><p class=\"q\">Q. 시즌은 언제 끝나나요?</p><p class=\"a\">서울 45개 구역이 모두 어느 학교의 색으로 채워진 시점부터 72시간 카운트다운이 시작됩니다. 카운트다운이 끝나면 시즌이 마감되고 1위 학교 발표와 추첨이 진행된 뒤 다음 시즌이 시작됩니다.</p></div>\n  <div class=\"faq-item\"><p class=\"q\">Q. 판수 제한이 있나요?</p><p class=\"a\">현재는 판수 제한 없이 무제한으로 연습할 수 있는 테스트 기간입니다. 정식 시즌 운영 시에는 비로그인·미인증·인증 등급별 일일 판수가 적용될 수 있습니다.</p></div>\n  <div class=\"faq-item\"><p class=\"q\">Q. 정답을 맞혔는데 포인트가 안 들어가요.</p><p class=\"a\">보유 상한(300P 또는 400P)에 도달하면 초과분은 반영되지 않습니다. 지도에서 공격·방어에 포인트를 써서 보유량을 줄이면 다시 적립할 수 있습니다.</p></div>\n  <div class=\"faq-item\"><p class=\"q\">Q. 같은 문제가 또 나오나요?</p><p class=\"a\">정적 문제는 덱을 한 바퀴 다 돌기 전까지 재출제되지 않고, 동적 문제도 최근 수백 개의 키를 기억해 반복을 피합니다. 한 판 안에서 같은 문제가 나오는 일은 없습니다.</p></div>\n  <div class=\"faq-item\"><p class=\"q\">Q. 개인정보는 어떻게 처리하나요?</p><p class=\"a\">로그인에 필요한 카카오 닉네임·프로필 정보와 학교 이메일 인증 정보만 수집하며, 자세한 수집 항목·목적·보관 기간·파기 방법은 <a href=\"./privacy.html\">개인정보처리방침</a>에서 확인할 수 있습니다.</p></div>\n\n  <p class=\"meta-line\">대학점령 · 서울 대학 대항전 픽셀 땅따먹기 · 게임 가이드 (최종 갱신: 2026년 12월)</p><div class=\"guide-top-link\"><a class=\"pbtn-link\" href=\"./guide.html\">📄 전체 가이드 페이지로 열기</a></div></div>";

  function openGuideModal() {
    els.modalTitle.textContent = '📖 대학점령 게임 가이드';
    els.modal.classList.add('wide');
    els.modalBody.innerHTML = GUIDE_MODAL_HTML;
    openLayer();
  }

  var AUTH_CONSENT_HTML = '<div class="auth-consent">진행 시 <a href="./terms.html" target="_blank" rel="noopener">이용약관</a> 및 <a href="./privacy.html" target="_blank" rel="noopener">개인정보처리방침</a>에 동의하게 됩니다</div>';

  /* =========================================================
     로그인 · 학교 메일 인증 모달
     ========================================================= */
  function tierHtml() {
    var u = state.user;
    return '<div class="tier-grid">' +
      '<div class="tier-box' + (!u.kakao ? ' now' : '') + '"><span class="t-ico">👤</span><b>비로그인</b> ' + (G.isRoundLimited() ? '3판 체험' : '무제한') + '<br>점수 자동 저장</div>' +
      '<div class="tier-box' + (u.kakao && !u.verified ? ' now' : '') + '"><span class="t-ico">💬</span><b>카카오</b> ' + (G.isRoundLimited() ? '하루 3판' : '무제한') + '<br>보유 상한 300P</div>' +
      '<div class="tier-box' + (u.verified ? ' now' : '') + '"><span class="t-ico">🎓</span><b>학교메일 인증</b> ' + (G.isRoundLimited() ? '하루 5판' : '무제한') + '<br>보유 상한 400P + 🎁응모권</div>' +
      '</div>';
  }

  function openAuthModal(notice) {
    ui.authNotice = notice || null;
    ui.otpEmail = null;
    els.modalTitle.textContent = '👤 로그인 · 학교 메일 인증';
    renderAuthBody();
    openLayer();
  }

  function renderAuthBody() {
    var u = state.user;
    var html = '';
    if (ui.authNotice) {
      html += '<div class="auth-section" style="border-color:var(--yellow)"><h4 style="color:var(--yellow)">📣 안내</h4>' +
        '<div style="font-size:12.5px;line-height:1.6">' + ui.authNotice + '</div></div>';
    }
    if (!u.kakao) {
      html += '<div class="auth-hero"><div class="ah-ico">🎓</div><h3>카카오로 3초 로그인</h3>' +
        '<p>점수를 모아, 내 학교 이름으로 지도에 공격·방어하세요!</p></div>' +
        '<button type="button" class="kakao-btn" id="kakaoTestBtn">💬 카카오로 시작하기' + (LIVE_AUTH ? '' : ' <span style="font-size:11px;font-weight:400">(테스트 원클릭)</span>') + '</button>' +
        '<div class="auth-note">' + (LIVE_AUTH
          ? '카카오계정으로 안전하게 로그인합니다. 비밀번호는 대학점령에 저장되지 않아요.'
          : 'MVP 테스트 모드예요. 실제 오픈 시에는 카카오 OAuth(카카오 REST API 키)로 연결됩니다.') + '</div>' +
        AUTH_CONSENT_HTML +
        tierHtml();
    } else {
      var sc = (u.mySchool && u.schoolLocked) ? G.SCHOOLS[u.mySchool] : null;
      html += '<div class="profile-card">' +
        '<div class="me-badge" style="background:' + (sc ? sc.color : '#8C7F6B') + '">' + (sc ? sc.short : '?') + '</div>' +
        '<div><div class="pc-name">' + esc(u.nickname || '체험 학우') + '</div>' +
        '<div class="pc-sub">카카오 로그인 · ' + (!u.schoolLocked ? '소속 대학 미확정' : (u.verified ? '학교 메일 인증 완료' : '미인증')) + '</div></div>' +
        '<span class="' + (u.verified ? 'chip-ok' : 'chip-warn') + '">' + (!u.schoolLocked ? '대학 확정 전' : (u.verified ? '🎓 인증됨' : '미인증')) + '</span></div>' +
        '<div style="margin-top:8px;text-align:right"><button type="button" class="link-btn" id="logoutBtn">로그아웃</button></div>' +
        tierHtml();

      if (!u.schoolLocked) {
        html += '<div class="auth-section"><h4>🏫 내 학교 확정 <span style="color:var(--red)">(1회 한정)</span></h4>' +
          '<select class="school-select" id="schoolSelect">' +
          '<option value="" selected disabled>— 내 학교를 선택하세요 —</option>' +
          G.SCHOOL_LIST.map(function (s) {
            return '<option value="' + s.id + '">' + s.name + ' (' + s.short + ')</option>';
          }).join('') + '</select>' +
          '<div class="domain-hint" id="schoolPreviewHint">대학을 선택하면 확정 후 학교 메일 도메인이 자동으로 고정돼요.</div>' +
          '<div class="warn-box">⚠️ 한 번 확정하면 <b>변경할 수 없습니다.</b> 신중하게 선택해 주세요.</div>' +
          '<button class="pbtn gold" id="schoolConfirmBtn" type="button" disabled style="width:100%;margin-top:8px">✅ 이 대학으로 확정</button>' +
          '</div>' +
          '<div class="auth-section"><h4>🎓 학교 메일 인증</h4>' +
          '<div class="domain-hint">소속 대학을 확정하면 그 학교 도메인(@학교메일)으로 학교 메일 인증이 열려요.</div></div>';
      } else {
        var scLocked = G.SCHOOLS[u.mySchool];
        var lockDomains = AUTH.domainsForSchool(u.mySchool);
        html += '<div class="auth-section"><h4>🏫 내 소속 대학</h4>' +
          '<div class="school-fixed">' + G.badgeHtml(u.mySchool) + '<b>' + scLocked.name + '</b> (' + scLocked.short + ') <span class="fixed-chip">확정됨 · 변경 불가</span></div>' +
          '<div class="domain-hint">내 소속 대학은 ' + scLocked.name + '(으)로 고정되어 있어요. 다른 학교로는 바꿀 수 없어요.</div></div>';

        if (!u.verified) {
          var multi = lockDomains.length > 1;
          var suffixHtml = multi
            ? '<select class="pixel-input email-domain-select" id="schoolDomainSelect" aria-label="학교 메일 도메인">' +
              lockDomains.map(function (d) { return '<option value="' + d + '">@' + d + '</option>'; }).join('') + '</select>'
            : '<span class="email-domain-fixed" id="schoolDomainFixed">@' + esc(lockDomains[0] || '') + '</span>';
          html += '<div class="auth-section"><h4>🎓 학교 메일 인증 — 보유 상한 400P · 기프티콘 응모권</h4>' +
            '<div class="email-compose">' +
            '<input class="pixel-input" id="schoolEmail" type="text" placeholder="학번 (아이디만 입력)" autocomplete="off" spellcheck="false" inputmode="email">' +
            suffixHtml + '</div>' +
            '<div class="field-row" style="margin-top:6px"><button class="pbtn gold" id="sendCodeBtn" type="button" style="width:100%">인증코드 받기</button></div>' +
            '<div class="domain-hint" id="domainHint">' + (multi
              ? '아이디만 입력하면 @' + esc(lockDomains[0]) + ' 또는 @' + esc(lockDomains[1] || lockDomains[0]) + ' 가 자동으로 붙어요.'
              : '아이디만 입력하면 @' + esc(lockDomains[0] || '') + ' 가 자동으로 붙어요.') + '</div>' +
            '<div id="otpArea"></div>' +
            '<div class="auth-note" style="text-align:left">' + (LIVE_AUTH
              ? '확정된 소속 대학의 학교 메일로만 6자리 인증코드가 실제 발송됩니다. (10분 이내 입력)'
              : '테스트 모드에서는 실제 메일 대신 아래 화면에 6자리 코드가 표시돼요.') + '</div>' +
            AUTH_CONSENT_HTML + '</div>';
        } else {
          html += '<div class="auth-section"><h4>🎁 기프티콘 응모권</h4>' +
            '<div class="gift-box"><span>' + (u.gifticonTickets > 0 ? '🎟️ 응모권 <b>1장</b> 보유' : '✅ 오늘 응모 완료!') + '</span>' +
            (u.gifticonTickets > 0 ? '<button class="pbtn purple small" id="gifticonBtn" type="button">응모하기</button>' : '') + '</div>' +
            '<div class="domain-hint">인증 메일: ' + esc(u.verifiedEmail) + ' (' + esc(u.verifiedDomain) + ')</div></div>';
        }
      }
    }
    html += '<div class="auth-footer"><button class="link-btn" id="resetDemoBtn" type="button">↺ 데모 초기화</button>' +
      '<button class="pbtn ghost small" id="authCloseBtn" type="button">닫기</button></div>';
    els.modalBody.innerHTML = html;
    bindAuthBody();
  }

  function schoolNameOfMatch(match) {
    if (match && match.schoolId) return G.SCHOOLS[match.schoolId].name;
    return '학교';
  }

  function bindAuthBody() {
    var kakaoBtn = $('kakaoTestBtn');
    if (kakaoBtn) {
      kakaoBtn.addEventListener('click', async function () {
        kakaoBtn.disabled = true;
        kakaoBtn.textContent = '💬 카카오 연결 중...';
        try {
          var res = await AUTH.provider.loginWithKakao();
          if (res && res.redirecting) return;
          if (res && res.ok) {
            var r = G.loginKakao(res.user);
            renderAll();
            ui.authNotice = r.applied > 0
              ? '🎉 로그인 완료! 체험 점수 <b>' + r.applied + 'P</b>가 보유 포인트에 일괄 반영됐어요.' + (r.overflow > 0 ? ' (보유 상한 초과 ' + r.overflow + 'P는 제외)' : '')
              : '🎉 카카오 로그인 완료! 이제 점수가 지도에 반영됩니다. 내 학교를 선택하고 학교 메일을 인증해 보세요.';
            if (r.applied > 0) toast('💬 카카오 로그인 완료 · 체험 점수 ' + r.applied + 'P 반영!', 'ok');
            renderAuthBody();
          }
        } catch (e) {
          toast('로그인 중 문제가 생겼어요. 다시 시도해 주세요.', 'err');
          kakaoBtn.disabled = false;
          kakaoBtn.textContent = LIVE_AUTH ? '💬 카카오로 시작하기' : '💬 카카오로 시작하기 (테스트 원클릭)';
        }
      });
    }

    var logoutBtn = $('logoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async function () {
        logoutBtn.disabled = true;
        try { await AUTH.provider.logout(); } catch (e) {}
        G.clearSessionLocal();
        renderAll();
        ui.authNotice = '👋 로그아웃했어요.';
        renderAuthBody();
        toast('👋 로그아웃 완료', 'info');
      });
    }

    var sel = $('schoolSelect');
    var confirmBtn = $('schoolConfirmBtn');
    if (sel) {
      var previewHint = $('schoolPreviewHint');
      var updateSchoolPreview = function () {
        var sid = sel.value;
        if (confirmBtn) confirmBtn.disabled = !sid;
        if (!previewHint) return;
        if (!sid) {
          previewHint.className = 'domain-hint';
          previewHint.textContent = '대학을 선택하면 확정 후 학교 메일 도메인이 자동으로 고정돼요.';
          return;
        }
        var scSel = G.SCHOOLS[sid];
        var domsSel = AUTH.domainsForSchool(sid);
        previewHint.className = 'domain-hint ok';
        previewHint.textContent = '✓ ' + scSel.name + ' · 학교 메일 도메인 @' + domsSel.join(' / @') + ' 자동 고정';
      };
      sel.addEventListener('change', updateSchoolPreview);
      if (confirmBtn) {
        confirmBtn.addEventListener('click', async function () {
          var sid = sel.value;
          if (!sid) return;
          var scSel = G.SCHOOLS[sid];
          var domsSel = AUTH.domainsForSchool(sid).map(function (d) { return '@' + d; }).join(' / ');
          if (!window.confirm(scSel.name + '(으)로 확정할까요?\n확정 후 학교 메일 도메인은 ' + domsSel + ' 로 고정됩니다.\n한 번 확정하면 변경할 수 없습니다.')) return;
          confirmBtn.disabled = true;
          confirmBtn.textContent = '확정 저장 중...';
          var r = await G.confirmSchool(sid);
          if (!r.ok) {
            toast('❌ ' + (r.message || '대학 확정에 실패했어요.'), 'err');
            renderAll();
            ui.authNotice = '⚠️ ' + esc(r.message || '대학 확정에 실패했어요.');
            renderAuthBody();
            return;
          }
          renderAll();
          toast('🏫 ' + scSel.name + '로 확정됐어요! 이제 문제 풀기·지도 점령에 참여할 수 있어요.', 'ok');
          ui.authNotice = '🏫 <b>' + scSel.name + '</b>(으)로 확정됐어요! 이제 문제 풀기·지도 점령에 참여할 수 있고, 학교 메일 인증도 열렸어요.';
          renderAuthBody();
        });
      }
    }

    var emailInput = $('schoolEmail');
    var hint = $('domainHint');
    var domSel = $('schoolDomainSelect');
    var domFixed = $('schoolDomainFixed');
    function currentDomain() {
      if (domSel) return String(domSel.value || '');
      if (domFixed) return String(domFixed.textContent || '').replace(/^@/, '').trim();
      return '';
    }
    function schoolDomains() { return AUTH.domainsForSchool(state.user.mySchool); }
    function normalizeLocalInput() {
      var v = String(emailInput.value || '').trim().toLowerCase();
      if (v.indexOf('@') >= 0) {
        var parts = v.split('@');
        var local = parts[0].replace(/\s+/g, '');
        var dom = (parts[1] || '').trim();
        var allowed = schoolDomains();
        emailInput.value = local;
        if (dom && allowed.indexOf(dom) >= 0 && domSel) domSel.value = dom;
        return { local: local, pastedDomain: dom };
      }
      return { local: v.replace(/\s+/g, ''), pastedDomain: null };
    }
    function refreshEmailHint() {
      if (!hint) return;
      var allowed = schoolDomains();
      var local = String(emailInput.value || '').trim().toLowerCase();
      var dom = currentDomain();
      if (!local) {
        hint.className = 'domain-hint';
        hint.textContent = allowed.length > 1
          ? ('아이디만 입력하면 @' + allowed.join(' 또는 @') + ' 가 자동으로 붙어요.')
          : ('아이디만 입력하면 @' + (allowed[0] || '') + ' 가 자동으로 붙어요.');
        return;
      }
      if (!/^[a-z0-9._%+-]+$/.test(local)) {
        hint.className = 'domain-hint no';
        hint.textContent = '✗ 아이디(학번) 부분만 영문·숫자로 입력해 주세요.';
        return;
      }
      var full = local + '@' + dom;
      var m = AUTH.matchSchool(full);
      if (!m.valid || m.schoolId !== state.user.mySchool) {
        hint.className = 'domain-hint no';
        hint.textContent = '✗ ' + G.SCHOOLS[state.user.mySchool].name + ' 학교 메일(@' + allowed.join(' / @') + ')만 인증할 수 있어요.';
        return;
      }
      hint.className = 'domain-hint ok';
      hint.textContent = '✓ ' + full + ' 로 인증코드를 받습니다.';
    }
    if (emailInput && hint) {
      emailInput.addEventListener('input', function () {
        var parsed = normalizeLocalInput();
        if (parsed.pastedDomain && schoolDomains().indexOf(parsed.pastedDomain) < 0) {
          hint.className = 'domain-hint no';
          hint.textContent = '✗ 확정된 소속 대학의 학교 메일(@' + schoolDomains().join(' / @') + ')만 인증할 수 있어요.';
          return;
        }
        refreshEmailHint();
      });
      if (domSel) domSel.addEventListener('change', refreshEmailHint);
      refreshEmailHint();
    }

    var sendBtn = $('sendCodeBtn');
    if (sendBtn) {
      sendBtn.addEventListener('click', async function () {
        var parsed = normalizeLocalInput();
        var local = parsed.local;
        var domain = currentDomain();
        if (!local || !/^[a-z0-9._%+-]+$/.test(local)) {
          hint.className = 'domain-hint no';
          hint.textContent = '✗ 아이디(학번) 부분만 입력해 주세요.';
          return;
        }
        var email = local + '@' + domain;
        var m = AUTH.matchSchool(email);
        if (!m.valid || m.schoolId !== state.user.mySchool) {
          hint.className = 'domain-hint no';
          hint.textContent = '✗ ' + G.SCHOOLS[state.user.mySchool].name + ' 학교 메일(@' + schoolDomains().join(' / @') + ')만 인증할 수 있어요.';
          return;
        }
        sendBtn.disabled = true;
        sendBtn.textContent = '발송 중...';
        var res = await G.sendSchoolCode(email);
        sendBtn.disabled = false;
        sendBtn.textContent = '다시 받기';
        if (!res.ok) {
          hint.className = 'domain-hint no';
          hint.textContent = '✗ ' + (res.message || res.error || '발송에 실패했어요.');
          return;
        }
        ui.otpEmail = email;
        ui.otpMatch = res.match;
        var otpArea = $('otpArea');
        var codeHtml = res.testCode
          ? '<div class="test-code"><span>📨 (테스트) ' + schoolNameOfMatch(res.match) + ' 메일 도착 — 인증코드</span><b>' + res.testCode + '</b></div>'
          : '<div class="domain-hint ok">📨 <b>' + esc(email) + '</b> 로 6자리 코드를 보냈어요. 10분 안에 입력해 주세요.</div>';
        otpArea.innerHTML = codeHtml +
          '<div class="verify-row"><input class="pixel-input" id="otpInput" inputmode="numeric" maxlength="6" placeholder="6자리 코드 입력" autocomplete="off">' +
          '<button class="pbtn green" id="verifyCodeBtn" type="button">확인</button></div>';
        var otpInput = $('otpInput');
        var verifyBtn = $('verifyCodeBtn');
        otpInput.addEventListener('input', function () {
          otpInput.value = otpInput.value.replace(/\D/g, '').slice(0, 6);
        });
        verifyBtn.addEventListener('click', async function () {
          verifyBtn.disabled = true;
          var r = await G.verifySchoolCode(ui.otpEmail, otpInput.value);
          verifyBtn.disabled = false;
          if (!r.ok) {
            toast('❌ ' + (r.message || r.error || '인증에 실패했어요.'), 'err');
            return;
          }
          var schoolTxt = r.match.schoolId ? G.SCHOOLS[r.match.schoolId].name + ' ' : '';
          toast('🎓 ' + schoolTxt + '학교 메일 인증 완료! 보유 상한 400P · 🎁 응모권 1장 획득!', 'ok');
          G.addFeed(G.badgeHtml(state.user.mySchool) + '🎓 <b>' + schoolTxt + '학교 메일 인증 완료</b> — 보유 상한 400P · 기프티콘 응모권 1장!', 'qz');
          renderAll();
          ui.authNotice = '🎓 학교 메일 인증 완료! 이제 보유 상한 <b>400P</b>, <b>기프티콘 응모권</b>이 열렸어요.';
          renderAuthBody();
        });
        otpInput.focus();
      });
    }

    var giftBtn = $('gifticonBtn');
    if (giftBtn) {
      giftBtn.addEventListener('click', function () {
        var r = G.enterGifticon();
        if (!r.ok) { toast('❌ ' + r.error, 'err'); return; }
        toast('🎁 기프티콘 응모 완료! 추첨은 시즌 종료 후 진행돼요.', 'ok');
        G.addFeed('🎁 <b>기프티콘 응모권 1장 사용</b> — 시즌 추첨 응모 완료!', 'qz');
        renderAll();
        renderAuthBody();
      });
    }

    var resetBtn = $('resetDemoBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        if (!window.confirm('데모 상태를 처음(시드)으로 되돌릴까요?\n내 포인트·로그인·점령 기록이 초기화됩니다.')) return;
        G.resetDemo();
        closeModal();
        closeZonePanel(true);
        closeRankPanel(true);
        els.scrim.classList.remove('show');
        ui.selectedZone = null; ui.focusHq = null;
        renderAll();
        toast('↺ 데모가 시드 상태로 초기화됐어요.', 'info');
      });
    }

    var closeBtn = $('authCloseBtn');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
  }

  /* =========================================================
     포인트 투입(공격/방어) 모달
     ========================================================= */
  function openSpendModal(opts) {
    var u = state.user;
    if (!u.kakao) {
      openAuthModal('포인트를 넣으려면 <b>카카오 로그인</b>이 필요해요! 로그인하고 소속 대학을 확정하면 지도 점령에 참여할 수 있어요.');
      return;
    }
    if (!u.schoolLocked || !u.mySchool) {
      openAuthModal('🏫 먼저 <b>소속 대학</b>을 선택하고 <b>[이 대학으로 확정]</b>을 눌러 주세요. 대학을 확정해야 지도 점령에 참여할 수 있어요.');
      return;
    }
    if (u.balance <= 0) {
      toast('보유 포인트가 없어요! 문제당 10초 · 3문제를 풀고 오세요 ⚔️', 'info');
      openQuizModal();
      return;
    }
    var isLand = opts.type === 'land';
    var obj = isLand ? state.zones[opts.id] : state.hqs[opts.id];
    if (!obj) return;
    var zoneId = isLand ? opts.id : G.HQS[opts.id].zoneId;
    var my = u.mySchool;
    var cur = obj.gauges[my] || 0;
    var target, label, maxSpend;
    if (isLand) {
      target = G.landTarget(opts.id);
      label = G.ZONE_MAP[opts.id].name + ' 땅';
    } else {
      target = G.hqTargetFor(obj, my);
      label = G.HQS[opts.id].name + (opts.mode === 'attack' && target === G.RULES.RECAPTURE_TARGET ? ' (재탈환 300P)' : '');
    }
    if (opts.mode === 'attack') {
      maxSpend = Math.min(u.balance, Math.max(0, target - cur));
      if (maxSpend <= 0) { toast('이미 목표만큼 게이지가 찼어요!', 'info'); return; }
    } else {
      var attackers = G.gaugeList(opts.type, opts.id);
      var totalAtk = attackers.reduce(function (s, a) { return s + a.value; }, 0);
      maxSpend = Math.min(u.balance, totalAtk);
      if (maxSpend <= 0) { toast('지금 공격 중인 학교가 없어 방어할 대상이 없어요.', 'info'); return; }
    }

    ui.spend = { mode: opts.mode, type: opts.type, id: opts.id, zoneId: zoneId, cur: cur, target: target, maxSpend: maxSpend };
    var start = Math.min(maxSpend, Math.max(1, Math.min(20, maxSpend)));

    els.modalTitle.textContent = opts.mode === 'attack' ? '⚔️ 공격 포인트 투입' : '🛡️ 방어 포인트 투입';
    els.modal.classList.remove('wide');

    var quickVals = [10, 20, 30];
    var quickHtml = quickVals.filter(function (v) { return v <= maxSpend; }).map(function (v) {
      return '<button type="button" class="pbtn ghost small" data-spend-quick="' + v + '">+' + v + '</button>';
    }).join('') + '<button type="button" class="pbtn ghost small" data-spend-quick="max">최대 ' + maxSpend + '</button>';

    var html = '<div class="spend-target">대상: <b>' + label + '</b>' +
      (opts.mode === 'attack'
        ? ' · 내 게이지 <b>' + cur.toLocaleString() + '</b> / 목표 <b>' + target.toLocaleString() + '</b>'
        : ' · 주인 학교 방어 (공격 1위부터 차감)') + '</div>' +
      '<div class="spend-balance"><span>보유 포인트</span><span class="num">' + u.balance + '</span><span>P</span>' +
      '<span style="margin-left:auto;font-size:11px;color:var(--muted)">최대 투입 ' + maxSpend + 'P</span></div>' +
      '<input type="range" class="spend-slider" id="spendRange" min="1" max="' + maxSpend + '" value="' + start + '" aria-label="투입 포인트">' +
      '<div class="spend-quick">' + quickHtml + '</div>' +
      '<div class="spend-input-row"><input class="pixel-input" id="spendInput" type="number" inputmode="numeric" min="1" max="' + maxSpend + '" value="' + start + '"><span>P</span></div>' +
      '<div class="spend-preview" id="spendPreview"></div>' +
      '<button type="button" class="pbtn ' + (opts.mode === 'attack' ? 'red' : 'blue') + '" id="spendConfirm" style="width:100%;padding:12px;font-size:15px">' +
      (opts.mode === 'attack' ? '⚔️ ' + (isLand ? '공격' : '본진 공격') + ' 투입!' : '🛡️ 방어!') + '</button>';
    els.modalBody.innerHTML = html;
    openLayer();
    bindSpendModal();
  }

  function clampSpend(v) {
    var sp = ui.spend;
    v = Math.floor(Number(v) || 0);
    if (v < 1) v = 1;
    if (v > sp.maxSpend) v = sp.maxSpend;
    return v;
  }

  function spendPreviewText(v) {
    var sp = ui.spend;
    var my = state.user.mySchool;
    if (sp.mode === 'attack') {
      var after = sp.cur + v;
      if (after >= sp.target) {
        return '✅ 투입 즉시 <b>목표 달성 — 점령!</b> (' + after.toLocaleString() + ' / ' + sp.target.toLocaleString() + ')' +
          (sp.type === 'land' ? ' · 랭킹 +' + (state.zones[sp.id].owner ? G.RULES.RANK_OWNED : G.RULES.RANK_EMPTY) + '점' : ' · 랭킹 +' + (G.hqTargetFor(state.hqs[sp.id], my) === G.RULES.RECAPTURE_TARGET ? G.RULES.RANK_HQ_RECAPTURE : G.RULES.RANK_HQ_STEAL) + '점');
      }
      return '투입 후 내 게이지: <b>' + after.toLocaleString() + ' / ' + sp.target.toLocaleString() + '</b> (남은 목표 ' + (sp.target - after).toLocaleString() + 'P)';
    }
    // defend preview: leader first
    var list = G.gaugeList(sp.type, sp.id).map(function (a) { return { schoolId: a.schoolId, value: a.value }; });
    var left = v; var parts = [];
    for (var i = 0; i < list.length && left > 0; i++) {
      var cut = Math.min(list[i].value, left);
      list[i].value -= cut; left -= cut;
      parts.push(G.SCHOOLS[list[i].schoolId].short + ' −' + cut + 'P → ' + list[i].value + 'P');
    }
    return '방어 차감: <b>' + parts.join(' · ') + '</b>' + (left > 0 ? '<br>남은 ' + left + 'P는 차감할 공격 게이지가 없어 증발해요.' : '');
  }

  function bindSpendModal() {
    var range = $('spendRange'), input = $('spendInput'), preview = $('spendPreview'), confirm = $('spendConfirm');
    function sync(v) {
      v = clampSpend(v);
      range.value = v; input.value = v;
      preview.innerHTML = spendPreviewText(v);
    }
    range.addEventListener('input', function () { sync(range.value); });
    input.addEventListener('input', function () {
      var v = Math.floor(Number(input.value) || 1);
      v = Math.min(ui.spend.maxSpend, Math.max(1, v));
      range.value = v;
      preview.innerHTML = spendPreviewText(v);
    });
    input.addEventListener('blur', function () { sync(input.value); });
    els.modalBody.querySelectorAll('[data-spend-quick]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var q = btn.dataset.spendQuick;
        sync(q === 'max' ? ui.spend.maxSpend : Number(q));
      });
    });
    sync(Number(input.value));
    confirm.addEventListener('click', function () {
      if (!ui.spend || confirm.disabled) return;
      confirm.disabled = true;
      var sp = ui.spend;
      var v = clampSpend(input.value);
      var ref = { type: sp.type, id: sp.id };
      var res = sp.mode === 'attack' ? G.attack(ref, v) : G.defend(ref, v);
      if (!res.ok) {
        confirm.disabled = false;
        toast('❌ ' + res.message, 'err');
        if (res.error === 'login_required' || res.error === 'school_required' || res.error === 'school_lock_required') { closeModal(); openAuthModal(res.message); }
        return;
      }
      var zoneId = sp.zoneId;
      closeModal();
      renderAll();
      var events = G.drainEvents();
      if (sp.mode === 'defend') {
        var parts = res.blocked.map(function (b) { return G.SCHOOLS[b.schoolId].short + ' −' + b.removed + 'P'; }).join(' · ');
        toast('🛡️ 방어 성공! ' + parts + ' 차단 · 잔액 ' + res.balance.toLocaleString() + 'P' + (res.leftover > 0 ? ' (잔여 ' + res.leftover + 'P)' : ''), 'ok');
      } else if (!res.captured) {
        toast('⚔️ ' + v + 'P 투입! 게이지 ' + res.gauge.toLocaleString() + '/' + res.target.toLocaleString() + ' · 잔액 ' + res.balance.toLocaleString() + 'P', 'info');
      }
      handleGameEvents(events);
      openZonePanel(zoneId, sp.type === 'hq' ? sp.id : ui.focusHq);
    });
  }

  /* =========================================================
     게임 이벤트 → 점령 연출
     ========================================================= */
  function spawnCapturePop(pos, school, text) {
    var d = document.createElement('div');
    d.className = 'capture-pop';
    d.style.left = pctX(pos[0]);
    d.style.top = pctY(pos[1]);
    d.innerHTML = '<div class="cap-badge" style="background:' + school.color + '">' + school.short + '</div>' +
      '<div class="cap-text">' + text + '</div>';
    els.mapFx.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.remove(); }, 2000);
  }

  function handleGameEvents(events) {
    events.forEach(function (ev) {
      if (ev.type === 'capture') {
        var pos, z = G.ZONE_MAP[ev.zoneId];
        if (ev.target === 'land') pos = z.center;
        else pos = G.HQS[ev.hqId].pos || z.center;
        var s = G.SCHOOLS[ev.schoolId];
        var path = pathEls[ev.zoneId];
        if (path) {
          path.classList.remove('flash');
          void path.getBoundingClientRect();
          path.classList.add('flash');
          syncZoneOutlines();
          setTimeout(function () { path.classList.remove('flash'); syncZoneOutlines(); }, 1900);
        }
        var bigText, msg;
        if (ev.target === 'land') {
          bigText = s.short + ' 점령!';
          msg = ev.prevOwner
            ? '💥 ' + s.name + '가 ' + G.SCHOOLS[ev.prevOwner].name + '의 땅을 뺏었다! <b>+' + ev.points + '점</b>'
            : '🎉 ' + s.name + '가 구역을 점령했다! <b>+' + ev.points + '점</b>';
        } else if (ev.recapture) {
          bigText = '재탈환!';
          msg = '🔄 ' + s.name + '가 본진을 재탈환! HP 2,000 회복 <b>+' + ev.points + '점</b>';
        } else {
          bigText = '본진 점령!';
          msg = '🚨 ' + s.name + '가 ' + G.SCHOOLS[ev.originalOwner].name + ' 본진을 점령했다! <b>+' + ev.points + '점</b>';
        }
        spawnCapturePop(pos, s, bigText);
        toast(msg, 'ok');
        if (ev.target === 'hq' && !ev.recapture) {
          els.billboard.classList.remove('shake');
          void els.billboard.offsetWidth;
          els.billboard.classList.add('shake');
        }
      } else if (ev.type === 'dominion') {
        toast('🏁 전 구역 점령 완료! 72시간 뒤 시즌이 리셋됩니다!', 'ok');
      } else if (ev.type === 'newseason') {
        toast('🔁 새 시즌이 시작되었습니다!', 'info');
      }
    });
  }

  /* =========================================================
     문제 풀기 모달
     ========================================================= */
  function openQuizModal() {
    if (!state.user.kakao) {
      openAuthModal('⚔️ 문제 풀기는 <b>카카오 로그인</b> 후 참여할 수 있어요. 카카오로 로그인하고 소속 대학을 확정해 주세요.');
      return;
    }
    if (!state.user.schoolLocked) {
      openAuthModal('🏫 먼저 <b>소속 대학</b>을 선택하고 <b>[이 대학으로 확정]</b>을 눌러 주세요. 대학을 확정해야 문제 풀기와 지도 점령에 참여할 수 있어요.');
      return;
    }
    if (!state.user.kakao && G.roundsLeft() <= 0) {
      openAuthModal('체험 3판을 모두 썼어요! 카카오 로그인하면 방금 딴 <b>' + state.user.pendingPoints + 'P</b>가 지도에 일괄 반영됩니다.');
      return;
    }
    if (state.user.kakao && G.roundsLeft() <= 0) {
      els.modalTitle.textContent = '⏳ 오늘 판 수를 다 썼어요';
      els.modalBody.innerHTML =
        '<div class="result-wrap"><div class="result-msg">오늘의 문제 풀이 판 수(<b>' + G.roundLimit() + '판</b>)를 모두 사용했어요.<br>' +
        (state.user.verified ? '내일 다시 충전됩니다! 🎓' : '학교 메일을 인증하면 하루 5판으로 늘어나요!') + '</div>' +
        '<div class="result-actions"><button type="button" class="pbtn purple" id="quizGoAuth">' + (state.user.verified ? '내 정보 보기' : '🎓 학교 메일 인증하기') + '</button>' +
        '<button type="button" class="pbtn ghost" id="quizGoClose">닫기</button></div></div>';
      els.modal.classList.remove('wide');
      openLayer();
      $('quizGoAuth').addEventListener('click', function () { closeModal(); openAuthModal(); });
      $('quizGoClose').addEventListener('click', closeModal);
      return;
    }
    els.modalTitle.textContent = '⚔️ 문제 풀기 — 문제당 10초 · 3문제';
    els.modalBody.innerHTML = '<div id="quizStage"></div>';
    els.modal.classList.add('wide');
    openLayer();
    window.UnivQuiz.render($('quizStage'), quizOpts());
  }

  function quizOpts() {
    return {
      loggedIn: function () { return !!state.user.kakao; },
      roundsLeft: function () { return G.roundsLeft(); },
      onStartRound: function () { return G.startRound(); },
      getActiveQuiz: function () { return G.loadActiveQuiz(); },
      saveActiveQuiz: function (snap) { G.saveActiveQuiz(snap); },
      clearActiveQuiz: function () { G.clearActiveQuiz(); },
      onQuestionDone: function (qPoints, snap) {
        if (snap && snap.nextQi < 3) G.saveActiveQuiz(snap);
        var r = qPoints > 0 ? G.awardPoints(qPoints) : null;
        if (qPoints > 0) renderAll();
        return r;
      },
      onBlocked: function (reason) {
        if (reason === 'trial_exhausted') {
          closeModal();
          openAuthModal('체험 3판을 모두 썼어요! 카카오 로그인하면 방금 딴 <b>' + state.user.pendingPoints + 'P</b>가 지도에 일괄 반영됩니다.');
        } else {
          els.modalTitle.textContent = '⏳ 오늘 판 수를 다 썼어요';
          els.modalBody.innerHTML =
            '<div class="result-wrap"><div class="result-msg">오늘의 문제 풀이 판 수를 모두 사용했어요.<br>' +
            (state.user.verified ? '내일 다시 충전됩니다! 🎓' : '학교 메일을 인증하면 하루 5판으로 늘어나요!') + '</div>' +
            '<div class="result-actions"><button type="button" class="pbtn purple" id="quizGoAuth2">' + (state.user.verified ? '내 정보 보기' : '학교 메일 인증하기') + '</button>' +
            '<button type="button" class="pbtn ghost" id="quizGoClose2">닫기</button></div></div>';
          $('quizGoAuth2').addEventListener('click', function () { closeModal(); openAuthModal(); });
          $('quizGoClose2').addEventListener('click', closeModal);
        }
      },
      onComplete: function (points, correct, diff, pre) {
        var res = G.completeRound(points, pre);
        if (points > 0) {
          var who = state.user.kakao
            ? (state.user.mySchool ? G.badgeHtml(state.user.mySchool) + G.SCHOOLS[state.user.mySchool].name : '게스트')
            : '게스트';
          G.addFeed(who + ' — ' + diff.icon + ' ' + diff.name + ' 난이도 3문제에서 <b>+' + points + 'P</b>' + (state.user.kakao ? '' : ' (저장됨)'), 'qz');
        }
        renderAll();
        res.loggedIn = !!state.user.kakao;
        return res;
      },
      onRequestLogin: function () {
        closeModal();
        openAuthModal('방금 딴 점수는 카카오 로그인하면 <b>일괄 반영</b>됩니다! 💬');
      },
      onGoAttack: function () {
        closeModal();
        toast('지도를 눌러 공격할 구역을 선택하세요! ⚔️', 'info');
      },
      onClose: function () { closeModal(); }
    };
  }

  /* =========================================================
     전체 렌더 · 이벤트 바인딩
     ========================================================= */
  function renderAll() {
    renderMapState();
    renderHeader();
    renderMe();
    renderFeed();
    if (els.rankPanel.classList.contains('open')) renderRank();
    if (ui.selectedZone) renderZonePanel();
  }

  function bindEvents() {
    els.rankBtn.addEventListener('click', function () {
      if (els.rankPanel.classList.contains('open')) closeRankPanel(); else openRankPanel();
    });
    els.profileBtn.addEventListener('click', function () { openAuthModal(); });
    if (els.helpBtn) els.helpBtn.addEventListener('click', openGuideModal);
    els.quizBtn.addEventListener('click', openQuizModal);
    els.quizBtnMobile.addEventListener('click', openQuizModal);
    els.mobileMe.addEventListener('click', function () { openAuthModal(); });

    els.zonePanelClose.addEventListener('click', function () { closeZonePanel(); });
    els.rankPanelClose.addEventListener('click', function () { closeRankPanel(); });
    els.scrim.addEventListener('click', function () {
      if (els.zonePanel.classList.contains('open')) {
        if (Date.now() - (ui.zonePanelOpenedAt || 0) < 380) return;
        closeZonePanel();
      }
      if (els.rankPanel.classList.contains('open')) closeRankPanel();
      if (!els.zonePanel.classList.contains('open') && !els.rankPanel.classList.contains('open')) els.scrim.classList.remove('show');
    });

    els.modalClose.addEventListener('click', closeModal);
    els.modalBackdrop.addEventListener('click', closeModal);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (els.modalLayer.classList.contains('open')) closeModal();
        else if (els.zonePanel.classList.contains('open')) closeZonePanel();
        else if (els.rankPanel.classList.contains('open')) closeRankPanel();
        else if (ui.focusedGu) exitGuView();
      }
    });

    if (els.uniToggleBtn) {
      els.uniToggleBtn.addEventListener('click', function () {
        setShowUniNames(!ui.showUniNames);
      });
    }

    // 지도 제스처(드래그 팬 · 핀치 줌 · 휠) + 확대 버튼 + 구역/이름표 클릭 위임
    bindMapGestures();

    // 구역 패널 버튼
    els.zonePanelBody.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-act]');
      if (!btn || btn.disabled) return;
      var act = btn.dataset.act;
      if (act === 'gu-zone') { openZonePanel(btn.dataset.zone); return; }
      if (act === 'attack' || act === 'defend') {
        openSpendModal({ mode: act, type: btn.dataset.type, id: btn.dataset.id });
      }
    });

    // 내 상태 카드 버튼
    els.meCard.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-me]');
      if (!btn) return;
      if (btn.dataset.me === 'rank') openRankPanel();
      else openAuthModal();
    });

    window.addEventListener('resize', layoutMap);
    window.addEventListener('orientationchange', function () { setTimeout(layoutMap, 200); });
    // 모바일 Safari / 인앱 브라우저 백그라운드 전환·새로고침 직전 강제 동기 저장
    window.addEventListener('pagehide', function () { G.persist(); if (G.syncStateNow) G.syncStateNow(); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') G.persist();
    });
  }

  /* =========================================================
     타이머 (보호막 · 시즌 카운트다운)
     ========================================================= */
  var lastShieldCheck = Date.now();
  function tick() {
    var now = Date.now();
    document.querySelectorAll('[data-until]').forEach(function (el) {
      var until = Number(el.dataset.until);
      if (!until) return;
      if (el.dataset.kind === 'shield') {
        var left = until - now;
        if (left > 0) el.textContent = '🛡 보호막 ' + G.formatDuring(left);
      } else if (el.dataset.kind === 'season') {
        el.textContent = G.formatDuring(Math.max(0, until - now));
      }
    });
    var changed = false;
    Object.keys(state.zones).forEach(function (zid) {
      var u = state.zones[zid].shieldUntil;
      if (u && u <= now && u > lastShieldCheck) changed = true;
    });
    Object.keys(state.hqs).forEach(function (hid) {
      var u = state.hqs[hid].shieldUntil;
      if (u && u <= now && u > lastShieldCheck) changed = true;
    });
    lastShieldCheck = now;
    if (G.seasonTick()) changed = true;
    if (changed) {
      renderAll();
      handleGameEvents(G.drainEvents());
    }
  }

  /* =========================================================
     서버 세션 복원 (live 모드 전용) — 카카오 콜백 후 /?login=kakao 로 돌아오면 실행
     ========================================================= */
  function restoreServerSession() {
    if (!LIVE_AUTH) return;
    var params = new URLSearchParams(window.location.search);
    var login = params.get('login');
    var reason = params.get('reason');
    if (login === 'kakao' || login === 'error') {
      try {
        params.delete('login'); params.delete('reason');
        var qs = params.toString();
        history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash);
      } catch (e) {}
    }
    AUTH.provider.me().then(function (res) {
      if (!res || res.networkError) return;
      if (res.user) {
        var r = G.applySession(res.user);
        renderAll();
        if (login === 'kakao') {
          toast('💬 카카오 로그인 완료!', 'ok');
          var note;
          if (r.applied > 0) {
            note = '🎉 로그인 완료! 체험 점수 <b>' + r.applied + 'P</b>가 보유 포인트에 일괄 반영됐어요.' + (r.overflow > 0 ? ' (보유 상한 초과 ' + r.overflow + 'P는 제외)' : '');
          } else if (!state.user.schoolLocked) {
            note = '🎉 카카오 로그인 완료! 문제 풀기·지도 점령에 참여하려면 <b>소속 대학을 선택하고 [이 대학으로 확정]</b>을 눌러 주세요. 한 번 확정하면 변경할 수 없습니다.';
          } else if (!state.user.verified) {
            note = '🎉 카카오 로그인 완료! 학교 메일을 인증하면 보유 상한 <b>400P</b>와 <b>기프티콘 응모권</b>이 열려요.';
          } else {
            note = '🎉 카카오 로그인 완료! 내 대학·포인트·인증 상태가 그대로 복원됐어요.';
          }
          openAuthModal(note);
        }
      } else {
        if (state.user.kakao) { G.clearSessionLocal(); renderAll(); }
        if (login === 'error') {
          openAuthModal('카카오 로그인에 실패했어요' + (reason === 'state' ? ' (로그인 요청이 만료됐어요. 다시 시도해 주세요.)' : '') + '. 다시 시도해 주세요.');
        }
      }
    });
  }

  /* =========================================================
     시작
     ========================================================= */
  function init() {
    buildMap();
    buildBadges();
    syncUniToggleBtn();
    bindEvents();
    renderAll();
    layoutMap();
    restoreServerSession();
    if (window.UnivAds && typeof window.UnivAds.mount === 'function') {
      window.UnivAds.mount($('adSlotSidebar'), 'sidebar');
    }
    // 웹폰트 로드 후 레이아웃 미세 보정 (이름표 폭·줄바꿈 재계산)
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(layoutMap);
    setTimeout(layoutMap, 300);
    setInterval(tick, 1000);

    // 외부(테스트/디버그) 접근용
    window.UnivApp = {
      enterGuView: enterGuView,
      exitGuView: exitGuView,
      getFocusedGu: function () { return ui.focusedGu; },
      openZonePanel: openZonePanel,
      openAuthModal: openAuthModal,
      openQuizModal: openQuizModal,
      openRankPanel: openRankPanel,
      openSpendModal: openSpendModal,
      closeModal: closeModal,
      getShowUniNames: function () { return ui.showUniNames; },
      setShowUniNames: setShowUniNames,
      renderAll: renderAll,
      layoutMap: layoutMap,
      zoomBy: zoomBy,
      zoomAt: zoomAt,
      zoomReset: zoomReset,
      getZoom: function () { return { scale: zoom.scale, tx: zoom.tx, ty: zoom.ty }; },
      getLayout: function () { return layout; },
      getGeo: function () { return zoneGeo; },
      getLabels: function () { return []; },
      getGuLabels: function () {
        return Object.keys(guLabelEls).map(function (gu) {
          var r = guLabelEls[gu];
          return {
            gu: gu,
            zoneId: r.el.getAttribute('data-zone'),
            x: Number(r.el.getAttribute('x')), y: Number(r.el.getAttribute('y')),
            fs: Number(r.el.getAttribute('font-size')),
            hidden: r.el.classList.contains('hidden')
          };
        });
      }
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
