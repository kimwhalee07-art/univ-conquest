/* =========================================================
   대학점령 UI — 지도 렌더 · 구역 패널 · 인증 모달 · 문제 풀기 · 랭킹
   ========================================================= */
(function () {
  'use strict';

  var G = window.UnivGame;
  var MAP = window.MAP_DATA;
  var AUTH = window.UnivAuth;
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
    rankBtn: $('rankBtn'), profileBtn: $('profileBtn'),
    mapBox: $('mapBox'), mapFrame: $('mapFrame'), mapZoom: $('mapZoom'), mapCanvas: $('mapCanvas'), mapInner: $('mapInner'),
    seoulMap: $('seoulMap'), mapOverlay: $('mapOverlay'), mapFx: $('mapFx'),
    leaderSvg: $('leaderSvg'), bandN: $('bandN'), bandS: $('bandS'), bandW: $('bandW'), bandE: $('bandE'),
    zoomControls: $('zoomControls'), zoomIn: $('zoomIn'), zoomOut: $('zoomOut'), zoomReset: $('zoomReset'), zoomLevel: $('zoomLevel'),
    quizBtn: $('quizBtn'), quizMeta: $('quizMeta'), quizBtnMobile: $('quizBtnMobile'), mobileMe: $('mobileMe'),
    meCard: $('meCard'), feedList: $('feedList'),
    scrim: $('scrim'), zonePanel: $('zonePanel'), zonePanelTitle: $('zonePanelTitle'), zonePanelBody: $('zonePanelBody'), zonePanelClose: $('zonePanelClose'),
    rankPanel: $('rankPanel'), rankBody: $('rankBody'), rankNote: $('rankNote'), rankPanelClose: $('rankPanelClose'),
    modalLayer: $('modalLayer'), modalBackdrop: $('modalBackdrop'), modal: $('modal'), modalTitle: $('modalTitle'), modalBody: $('modalBody'), modalClose: $('modalClose'),
    toastRoot: $('toastRoot')
  };

  var ui = {
    selectedZone: null, focusHq: null,
    authNotice: null, otpEmail: null, otpMatch: null,
    spend: null
  };
  /* =========================================================
     지도 (SVG) 구성 — 크림 페이퍼 톤 · 바깥 대학 이름표 + 지시선 · 확대/이동
     ========================================================= */
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var EMPTY_FILL = '#FAF5E8';
  var MAP_BBOX = { x0: 32, x1: 968, y0: 32, y1: 800 };
  var ZOOM_MAX = 3.8;
  var ZOOM_STEP = 1.6;
  // 자치구 대표 라벨은 데스크톱·모바일 같은 viewBox 좌표·글자 크기 배치를 그대로 쓴다
  // (모바일은 지도가 작게 그려지므로 256% 확대로 읽고, 100%에서도 25개 구 이름이 모두 보인다)
  var NARROW_K = 1;

  var zoneGeo = {};      // zoneId -> { pts, vc:[x,y], r(내접 반지름) }
  var pathEls = {};
  var labelEls = {};
  var guLabelEls = {};   // gu -> { el, pos:{x,y,fs}, promoted }
  var guGeo = {};        // gu -> { pts, bbox, zones }
  var layer = { guBorders: null, outline: null, labels: null, guLabels: null, dots: null, clusters: null };
  var uniBadges = {};    // schoolId -> button
  var leaderEls = {};    // schoolId -> { halo, line }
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

    layer.labels = svgEl('g', { 'class': 'zone-label-layer' });
    layer.guLabels = svgEl('g', { 'class': 'gu-label-layer' });
    layer.dots = svgEl('g', { 'class': 'hq-dot-layer' });
    layer.clusters = svgEl('g', { 'class': 'cluster-layer' });
    els.seoulMap.appendChild(layer.labels);
    els.seoulMap.appendChild(layer.guLabels);
    els.seoulMap.appendChild(layer.dots);
    els.seoulMap.appendChild(layer.clusters);

    G.ZONES.forEach(function (z) { buildZoneLabel(z); });
    buildGuLabels();
  }

  /* ---------- 구역(자치구·생활권) 이름표 ---------- */
  function zoneShortName(z) {
    if (!z.unis.length) return z.gu;
    var parts = z.name.split('·');
    if (parts.length > 1 && parts[0] === '공릉' && z.id === 'nowon-swu') return parts[1].replace(/권$/, '');
    return parts[0];
  }
  function rectFitsPoly(cx, cy, w, h, poly) {
    // 글자 상자 기준 테두리 안쪽 85% 지점까지 폴리곤 안이면 통과 (모서리 여유)
    var dx = w / 2 * 0.85, dy = h / 2 * 0.85;
    var probes = [[0, 0], [-dx, -dy], [dx, -dy], [-dx, dy], [dx, dy], [0, -dy], [0, dy], [-dx, 0], [dx, 0]];
    for (var i = 0; i < probes.length; i++) {
      if (!pointInPoly(cx + probes[i][0], cy + probes[i][1], poly)) return false;
    }
    return true;
  }
  function clusterRowsFor(z) {
    var attackers = G.gaugeList('land', z.id);
    if (!attackers.length) {
      var best = [];
      z.hqs.forEach(function (hid) {
        var list = G.gaugeList('hq', hid);
        if (list.length && (!best.length || list[0].value > best[0].value)) best = list;
      });
      attackers = best;
    }
    return Math.min(clusterMetrics(zoneGeo[z.id].r).maxRows, attackers.length);
  }
  function buildZoneLabel(z) {
    var geo = zoneGeo[z.id];
    var text = zoneShortName(z);
    var len = Math.max(1, text.length);
    // 대학이 없는 자치구는 구역 이름표 자체가 자치구 대표 라벨(굵은 경계선과 같은 톤)을 겸한다
    var isGuLabel = (z.unis.length === 0 && z.gu === text);
    var bb = z.bbox;
    var fs0 = Math.min(bb[2] * 0.84 / len, bb[3] * 0.34);
    fs0 = Math.max(9, Math.min(fs0, 20));
    if (isGuLabel) fs0 = Math.max(9, Math.min(fs0 * NARROW_K, 20 * NARROW_K));
    var hqPts = z.hqs.map(function (hid) { return G.HQS[hid].pos; });
    var cm = clusterMetrics(geo.r);
    var R = geo.r;

    function valid(x, y, fs, avoidBox) {
      var w = fs * len * 0.95, h = fs * 1.1;
      if (!rectFitsPoly(x, y, w, h, geo.pts)) return false;
      for (var i = 0; i < hqPts.length; i++) {
        if (Math.abs(hqPts[i][0] - x) < w / 2 + 9 && Math.abs(hqPts[i][1] - y) < h / 2 + 9) return false;
      }
      if (avoidBox) {
        if (Math.abs(x - geo.vc[0]) < avoidBox.hw + w / 2 + 2 && Math.abs(y - geo.vc[1]) < avoidBox.hh + h / 2 + 2) return false;
      }
      return true;
    }
    function findPos(fs, avoidBox) {
      var w = fs * len * 0.95, h = fs * 1.1;
      var cands = [];
      if (avoidBox) {
        var dy = Math.max(avoidBox.hh + h / 2 + 3, R * 0.55), dx = Math.max(avoidBox.hw + w / 2 + 3, R * 0.55);
        cands = [
          [0, dy], [0, -dy], [dx, 0], [-dx, 0],
          [0, dy + 5], [0, -dy - 5], [dx + 4, 0], [-dx - 4, 0],
          [dx * 0.8, dy * 0.8], [-dx * 0.8, dy * 0.8], [dx * 0.8, -dy * 0.8], [-dx * 0.8, -dy * 0.8],
          [0, dy + 12], [0, -dy - 12], [dx + 10, 0], [-dx - 10, 0]
        ];
      } else {
        cands = [[0, 0], [0, 0.58 * R], [0, -0.58 * R], [0.58 * R, 0], [-0.58 * R, 0]];
        for (var i = 0; i < hqPts.length; i++) {
          var p = hqPts[i];
          var oy = (p[1] >= geo.vc[1] ? 1 : -1), ox = (p[0] >= geo.vc[0] ? 1 : -1);
          cands.push([p[0] - geo.vc[0], p[1] - geo.vc[1] + oy * (9 + h / 2)]);
          cands.push([p[0] - geo.vc[0], p[1] - geo.vc[1] - oy * (9 + h / 2)]);
          cands.push([p[0] - geo.vc[0] + ox * (9 + w / 2), p[1] - geo.vc[1]]);
          cands.push([p[0] - geo.vc[0] - ox * (9 + w / 2), p[1] - geo.vc[1]]);
        }
        cands.push([0, 0.82 * R], [0, -0.82 * R], [0.85 * R, 0], [-0.85 * R, 0], [0, 0.95 * R], [0, -0.95 * R]);
      }
      for (var k = 0; k < cands.length; k++) {
        var x = geo.vc[0] + cands[k][0], y = geo.vc[1] + cands[k][1];
        if (valid(x, y, fs, avoidBox)) return [x, y];
      }
      return null;
    }
    var calm = null;
    var scales = [1, 0.86, 0.72, 0.6];
    for (var si = 0; si < scales.length && !calm; si++) {
      var fsT = Math.max(8, fs0 * scales[si]);
      var p = findPos(fsT, false);
      if (p) calm = { x: p[0], y: p[1], fs: fsT };
    }
    // 교전 클러스터(실제 게이지 줄 수)를 피한 이름표 위치 — 줄 수별로 미리 계산
    var contestedByRows = {};
    if (R >= 15) {
      var fsC0 = Math.min(fs0, Math.max(9, R * 0.42));
      for (var rc = 1; rc <= cm.maxRows; rc++) {
        var barsH = rc * cm.rowH + (rc - 1) * cm.rowGap;
        var totalH = cm.clashF + (cm.badgeH ? cm.gap + cm.badgeH : 0) + (rc ? cm.gap + barsH : 0);
        var box = { hw: cm.hw, hh: Math.min(totalH / 2, cm.hh) };
        var spot = null;
        var scalesC = [1, 0.85, 0.7, 0.58];
        for (var ci = 0; ci < scalesC.length && !spot; ci++) {
          var fsC = Math.max(8, fsC0 * scalesC[ci]);
          var pc = findPos(fsC, box);
          if (pc) spot = { x: pc[0], y: pc[1], fs: fsC };
        }
        contestedByRows[rc] = spot;
      }
    }
    var el = svgEl('text', { 'class': 'zone-label' + (isGuLabel ? ' gu-label' : ''), 'font-size': fs0 }, text);
    if (isGuLabel) el.setAttribute('data-gu', z.gu);
    layer.labels.appendChild(el);
    labelEls[z.id] = { el: el, calm: calm, contestedByRows: contestedByRows, len: len, text: text, promoted: isGuLabel };
    if (isGuLabel) guLabelEls[z.gu] = { el: el, gu: z.gu, len: len, promoted: true, zoneId: z.id };
  }
  function applyLabelState(z) {
    var L = labelEls[z.id];
    if (!L) return;
    var pos;
    if (G.isContestedZone(z.id)) {
      var rows = Math.max(1, clusterRowsFor(z));
      pos = L.contestedByRows[rows] || null;
    } else {
      pos = L.calm;
    }
    if (!pos) { L.el.classList.add('hidden'); return; }
    if (L.suppressed) { L.el.classList.add('hidden'); return; }
    L.el.classList.remove('hidden');
    L.el.setAttribute('x', pos.x.toFixed(1));
    L.el.setAttribute('y', pos.y.toFixed(1));
    L.el.setAttribute('font-size', pos.fs.toFixed(1));
  }

  /* ---------- 서울 25개 자치구 대표 라벨 (서대문구 · 성북구 · 마포구 · 노원구 …) ---------- */
  // 자치구 대표 라벨 배치표 — [x, y, 글자크기] (viewBox 좌표 · 좁은 화면은 NARROW_K 배율)
  // 대학이 없는 10개 구(강동·강남·영등포·금천·구로·강서·양천·은평·강북·중랑)는 기존 구역 이름표를
  // 자치구 대표 라벨로 승격해 따로 두지 않는다. 아래 15개 구만 새 대표 라벨을 배치한다.
  var GU_LABEL_LAYOUT = {
    '중구': [518.4, 426.8, 20],
    '동대문구': [697.8, 398.4, 15],
    '광진구': [758.7, 463.4, 14],
    '성동구': [658.3, 454.5, 19],
    '용산구': [488.0, 534.0, 20],
    '도봉구': [629.1, 100.0, 20],
    '서대문구': [428.9, 353.0, 16],
    '동작구': [491.0, 601.9, 15],
    '종로구': [493.0, 301.0, 20],
    '관악구': [492.5, 702.5, 20],
    '성북구': [548.5, 326.9, 15],
    '노원구': [718.6, 128.5, 20],
    '마포구': [316.0, 411.5, 20],
    '송파구': [844.3, 621.2, 20],
    '서초구': [684.4, 732.7, 20]
  };
  // 자치구 대표 라벨이 들어가는 자리에 있던 좁은 생활권 이름표는 대표 라벨에 자리를 내준다
  var GU_LABEL_SUPPRESS = { '서대문구': ['seodaemun-chugye'] };
  function rectsOverlap(a, b, pad) {
    pad = pad || 0;
    return a[0] < b[0] + b[2] + pad && b[0] < a[0] + a[2] + pad && a[1] < b[1] + b[3] + pad && b[1] < a[1] + a[3] + pad;
  }
  function rectInsidePolyStrong(cx, cy, w, h, poly) {
    var dx = w / 2 * 0.92, dy = h / 2 * 0.92;
    var probes = [[0, 0], [-dx, -dy], [dx, -dy], [-dx, dy], [dx, dy], [0, -dy], [0, dy], [-dx, 0], [dx, 0]];
    for (var i = 0; i < probes.length; i++) {
      if (!pointInPoly(cx + probes[i][0], cy + probes[i][1], poly)) return false;
    }
    return true;
  }
  function clearOfBorder(cx, cy, poly) {
    var d = Infinity;
    for (var i = 0, n = poly.length; i < n; i++) {
      var a = poly[i], b = poly[(i + 1) % n];
      var dd = distToSeg(cx, cy, a[0], a[1], b[0], b[1]);
      if (dd < d) d = dd;
    }
    return d;
  }
  function currentLabelSpot(z) {
    var L = labelEls[z.id];
    if (!L) return null;
    if (G.isContestedZone(z.id)) {
      var rows = Math.max(1, clusterRowsFor(z));
      return L.contestedByRows[rows] || null;
    }
    return L.calm;
  }
  function buildGuLabels() {
    var gus = (MAP.gu_borders || []).slice();
    gus.forEach(function (gb) {
      guGeo[gb.gu] = { pts: parsePoly(gb.path), bbox: gb.bbox, zones: G.GU_ZONES[gb.gu] || [] };
    });
    // 장애물: 현재 표시되는 구역(생활권) 이름표 · 교전 클러스터 · 본진 도트
    var soft = [], hard = [];
    G.ZONES.forEach(function (z) {
      var L = labelEls[z.id];
      var pos = currentLabelSpot(z);
      if (pos && L) {
        var w = pos.fs * L.len * 0.95, h = pos.fs * 1.1;
        soft.push([pos.x - w / 2, pos.y - h / 2, w, h]);
      }
      var geo = zoneGeo[z.id];
      if (G.isContestedZone(z.id)) {
        var cm = clusterMetrics(geo.r);
        var rows = Math.max(1, clusterRowsFor(z));
        var barsH = rows * cm.rowH + (rows - 1) * cm.rowGap;
        var totalH = cm.clashF + (cm.badgeH ? cm.gap + cm.badgeH : 0) + (rows ? cm.gap + barsH : 0);
        var hh = Math.min(totalH / 2, cm.hh);
        hard.push([geo.vc[0] - cm.hw, geo.vc[1] - hh, cm.hw * 2, hh * 2]);
      }
      z.hqs.forEach(function (hid) {
        var p = G.HQS[hid].pos;
        hard.push([p[0] - 9, p[1] - 9, 18, 18]);
      });
    });
    // 좁은 자치구부터 자리를 잡아 넓은 구가 남는 자리를 쓰게 한다
    Object.keys(GU_LABEL_SUPPRESS).forEach(function (gu) {
      GU_LABEL_SUPPRESS[gu].forEach(function (zid) { if (labelEls[zid]) labelEls[zid].suppressed = true; });
    });
    var pending = gus.filter(function (gb) { return !guLabelEls[gb.gu]; });
    pending.sort(function (a, b) { return (a.bbox[2] * a.bbox[3]) - (b.bbox[2] * b.bbox[3]); });
    var placed = [];
    pending.forEach(function (gb) {
      var p = guGeo[gb.gu], len = gb.gu.length, bb = gb.bbox;
      var fixed = GU_LABEL_LAYOUT[gb.gu];
      if (fixed) {
        var fsF = Math.min(20 * NARROW_K, fixed[2] * NARROW_K);
        var wF = fsF * len * 0.95, hF = fsF * 1.1;
        var resF = { x: fixed[0], y: fixed[1], fs: fsF, box: [fixed[0] - wF / 2, fixed[1] - hF / 2, wF, hF] };
        placed.push(resF.box);
        var elF = svgEl('text', {
          'class': 'gu-label', 'font-size': resF.fs.toFixed(1), 'data-gu': gb.gu,
          x: resF.x.toFixed(1), y: resF.y.toFixed(1)
        }, gb.gu);
        layer.guLabels.appendChild(elF);
        guLabelEls[gb.gu] = { el: elF, gu: gb.gu, len: len, promoted: false, pos: resF };
        return;
      }
      var fsBase = clamp(Math.min(bb[2] * 0.86 / len, bb[3] * 0.30), 11, 20) * NARROW_K;
      var result = null;
      var scales = [1, 0.88, 0.77, 0.66];
      // strict: 생활권 이름표까지 피함 → 자리가 없으면 교전 클러스터·도트만 피하고 이름표와 겹침 허용
      for (var strict = 1; strict >= 0 && !result; strict--) {
        for (var si = 0; si < scales.length && !result; si++) {
          var fs = Math.max(9, fsBase * scales[si]);
          var w = fs * len * 0.95, h = fs * 1.1;
          var best = null;
          var step = 4;
          var x0 = bb[0] + w / 2, x1 = bb[0] + bb[2] - w / 2, y0 = bb[1] + h / 2, y1 = bb[1] + bb[3] - h / 2;
          for (var y = y0; y <= y1; y += step) {
            for (var x = x0; x <= x1; x += step) {
              if (!pointInPoly(x, y, p.pts)) continue;
              if (!rectInsidePolyStrong(x, y, w, h, p.pts)) continue;
              var box = [x - w / 2, y - h / 2, w, h];
              var bad = false, k;
              for (k = 0; k < hard.length; k++) if (rectsOverlap(box, hard[k], 4)) { bad = true; break; }
              if (bad) continue;
              for (k = 0; k < placed.length; k++) if (rectsOverlap(box, placed[k], 5)) { bad = true; break; }
              if (bad) continue;
              if (strict) {
                for (k = 0; k < soft.length; k++) if (rectsOverlap(box, soft[k], 3)) { bad = true; break; }
                if (bad) continue;
              }
              var score = clearOfBorder(x, y, p.pts) - (w + h) * 0.25;
              if (!best || score > best.score) best = { x: x, y: y, fs: fs, score: score, box: box };
            }
          }
          if (best) result = best;
        }
      }
      if (!result) {
        var c = gb.center;
        var fs2 = Math.max(9, fsBase * 0.6), w2 = fs2 * len * 0.95, h2 = fs2 * 1.1;
        result = { x: c[0], y: c[1], fs: fsBase, box: [c[0] - w2 / 2, c[1] - h2 / 2, w2, h2] };
      }
      placed.push(result.box);
      var el = svgEl('text', {
        'class': 'gu-label', 'font-size': result.fs.toFixed(1), 'data-gu': gb.gu,
        x: result.x.toFixed(1), y: result.y.toFixed(1)
      }, gb.gu);
      layer.guLabels.appendChild(el);
      guLabelEls[gb.gu] = { el: el, gu: gb.gu, len: len, promoted: false, pos: result };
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

  /* ---------- 본진 픽셀 도트 핀 ---------- */
  function makeHqDot(hid) {
    var hq = G.HQS[hid];
    var h = state.hqs[hid];
    var owner = G.SCHOOLS[h.owner];
    var stolen = h.owner !== h.originalOwner;
    var g = svgEl('g', {
      'class': 'hq-dot' + (stolen ? ' stolen' : '') + (ui.selectedZone === hq.zoneId ? ' selected' : ''),
      transform: 'translate(' + hq.pos[0] + ',' + hq.pos[1] + ')'
    });
    g.dataset.zone = hq.zoneId; g.dataset.hq = hid; g.dataset.school = hq.schoolId;
    g.appendChild(svgEl('title', null, hq.name + ' · ' + owner.name + (stolen ? '가 점령 중 (원래 주인 ' + G.SCHOOLS[h.originalOwner].name + ')' : '') + ' · 누르면 구역 상세'));
    g.appendChild(svgEl('circle', { 'class': 'dot-hit', r: 15 }));
    g.appendChild(svgEl('rect', { 'class': 'dot-bg', x: -7, y: -7, width: 14, height: 14 }));
    g.appendChild(svgEl('rect', { 'class': 'dot-fill', x: -4, y: -4, width: 8, height: 8, fill: owner.color }));
    g.appendChild(svgEl('rect', { 'class': 'dot-shine', x: -4, y: -4, width: 3, height: 3 }));
    if (stolen) g.appendChild(svgEl('rect', { 'class': 'dot-flag', x: 5, y: -12, width: 5, height: 5 }));
    return g;
  }
  function makeHqPin(hid) {
    // (호환용) HTML 핀 — 현재는 도트 핀(SVG) 사용
    return makeHqDot(hid);
  }

  /* ---------- 교전 클러스터 (SVG · 구역 폴리곤 clipPath 안에만 렌더) ---------- */
  function makeBattleClusterSvg(z) {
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
    var m = clusterMetrics(geo.r);
    var cx = geo.vc[0], cy = geo.vc[1];
    var rows = attackers.slice(0, m.maxRows);

    var g = svgEl('g', {
      'class': 'battle-cluster-svg' + (ui.selectedZone === z.id ? ' selected' : ''),
      'clip-path': 'url(#clip-zone-' + z.id + ')'
    });
    g.dataset.zone = z.id;
    if (focusHq) g.dataset.hq = focusHq;
    g.appendChild(svgEl('title', null, z.name + ' 교전 중! · ' + rows.map(function (a) { return G.SCHOOLS[a.schoolId].short + ' ' + a.pct + '%'; }).join(' / ')));

    var barsH = rows.length ? rows.length * m.rowH + (rows.length - 1) * m.rowGap : 0;
    var totalH = m.clashF + (m.badgeH ? m.gap + m.badgeH : 0) + (rows.length ? m.gap + barsH : 0);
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
      applyLabelState(z);
    });

    var overlay = els.mapOverlay;
    overlay.innerHTML = '';
    layer.dots.innerHTML = '';
    layer.clusters.innerHTML = '';
    G.ZONES.forEach(function (z) {
      var st = state.zones[z.id];
      if (G.isContestedZone(z.id)) {
        layer.clusters.appendChild(makeBattleClusterSvg(z));
      } else {
        z.hqs.forEach(function (hid) { layer.dots.appendChild(makeHqDot(hid)); });
        if (z.hqs.length === 0 && st.owner) overlay.appendChild(makeLandBadge(z, st.owner));
      }
    });
    syncZoneOutlines();
    updateBadgeStates();
  }

  /* =========================================================
     바깥 대학 이름표 · 지시선 · 확대/이동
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

  function highlightLeader(schoolId, on) {
    var e = leaderEls[schoolId];
    if (!e) return;
    e.line.classList.toggle('hl', on);
    e.halo.classList.toggle('hl', on);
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
      b.addEventListener('mouseenter', function () { highlightLeader(u.id, true); });
      b.addEventListener('mouseleave', function () { highlightLeader(u.id, false); });
      b.addEventListener('focus', function () { highlightLeader(u.id, true); });
      b.addEventListener('blur', function () { highlightLeader(u.id, false); });
      uniBadges[u.id] = b;
    });
    G.SCHOOL_LIST.forEach(function (u) {
      var halo = svgEl('line', { 'class': 'leader-halo' });
      var line = svgEl('line', { 'class': 'leader-line' });
      els.leaderSvg.appendChild(halo);
      els.leaderSvg.appendChild(line);
      leaderEls[u.id] = { halo: halo, line: line };
    });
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
      band.style.display = groups[k].length ? 'flex' : 'none';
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

  function updateLeaders() {
    var prev = els.mapZoom.style.transform;
    els.mapZoom.style.transform = 'none';
    var zr = els.mapZoom.getBoundingClientRect();
    G.SCHOOL_LIST.forEach(function (u) {
      var btn = uniBadges[u.id];
      var e = leaderEls[u.id];
      if (!btn || !e) return;
      if (btn.offsetParent === null) { e.line.style.display = 'none'; e.halo.style.display = 'none'; return; }
      e.line.style.display = ''; e.halo.style.display = '';
      var r = btn.getBoundingClientRect();
      var left = r.left - zr.left, top = r.top - zr.top, right = left + r.width, bottom = top + r.height;
      var dx = layout.inner.x + u.pos[0] / MAP.width * layout.inner.w;
      var dy = layout.inner.y + u.pos[1] / MAP.height * layout.inner.h;
      var ax, ay;
      if (dy > bottom) { ay = bottom; ax = clamp(dx, left + 7, right - 7); }
      else if (dy < top) { ay = top; ax = clamp(dx, left + 7, right - 7); }
      else if (dx < left) { ax = left; ay = clamp(dy, top + 5, bottom - 5); }
      else { ax = right; ay = clamp(dy, top + 5, bottom - 5); }
      [e.halo, e.line].forEach(function (ln) {
        ln.setAttribute('x1', ax.toFixed(1)); ln.setAttribute('y1', ay.toFixed(1));
        ln.setAttribute('x2', dx.toFixed(1)); ln.setAttribute('y2', dy.toFixed(1));
      });
    });
    els.mapZoom.style.transform = prev;
  }

  function layoutMap() {
    var narrow = window.innerWidth <= 980;
    var box = els.mapBox.getBoundingClientRect();
    var fwAvail = Math.max(240, Math.floor(box.width));
    var cw, ch, inner, topH = 0, botH = 0, sideW = 0;

    if (narrow) {
      cw = Math.max(200, fwAvail - 6);
      els.mapFrame.style.width = fwAvail + 'px';
      assignBadges(true);
      placeBand(els.bandN, { left: 0, top: 0, width: cw });
      placeBand(els.bandS, { left: 0, bottom: 0, width: cw });
      placeBand(els.bandW, { left: 0, top: 0, width: 1, height: 1 });
      placeBand(els.bandE, { left: 0, top: 0, width: 1, height: 1 });
      topH = els.bandN.offsetHeight;
      botH = els.bandS.offsetHeight;
      var iw = cw, ih = Math.round(iw * MAP.height / MAP.width);
      inner = { x: 0, y: topH, w: iw, h: ih };
      ch = topH + ih + botH;
      els.mapFrame.style.height = (ch + 6) + 'px';
      placeBand(els.bandN, { left: 0, top: 0, width: cw, height: topH });
      placeBand(els.bandS, { left: 0, bottom: 0, width: cw, height: botH });
    } else {
      cw = Math.max(320, fwAvail - 6);
      ch = Math.max(300, Math.floor(box.height) - 6);
      els.mapFrame.style.width = fwAvail + 'px';
      els.mapFrame.style.height = (ch + 6) + 'px';
      assignBadges(false);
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
    }

    els.mapInner.style.left = inner.x + 'px';
    els.mapInner.style.top = inner.y + 'px';
    els.mapInner.style.width = inner.w + 'px';
    els.mapInner.style.height = inner.h + 'px';
    els.leaderSvg.setAttribute('viewBox', '0 0 ' + cw + ' ' + ch);
    els.leaderSvg.setAttribute('width', cw);
    els.leaderSvg.setAttribute('height', ch);
    var zcW = els.zoomControls.offsetWidth || 40;
    els.zoomControls.style.left = Math.max(4, inner.x + inner.w - zcW - 8) + 'px';
    els.zoomControls.style.top = (inner.y + 8) + 'px';

    layout = { narrow: narrow, cw: cw, ch: ch, inner: inner, topH: topH, botH: botH, sideW: sideW };

    updateLeaders();
    clampPan();
    applyTransform();
  }

  function applyTransform() {
    els.mapZoom.style.transform = 'translate(' + zoom.tx.toFixed(1) + 'px,' + zoom.ty.toFixed(1) + 'px) scale(' + zoom.scale.toFixed(3) + ')';
    // 지시선은 확대해도 화면에서 일정한 두께로 얇게 유지
    els.leaderSvg.style.setProperty('--inv', (1 / zoom.scale).toFixed(4));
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
      e.preventDefault();
      var p = localPoint(e);
      var unit = e.deltaMode === 1 ? 32 : 1;
      var factor = Math.exp(-e.deltaY * unit * 0.0016);
      zoomAt(p.x, p.y, zoom.scale * factor);
    }, { passive: false });

    els.zoomIn.addEventListener('click', function () { zoomBy(ZOOM_STEP); });
    els.zoomOut.addEventListener('click', function () { zoomBy(1 / ZOOM_STEP); });
    els.zoomReset.addEventListener('click', zoomReset);

    // 구역·도트·교전 클러스터·바깥 이름표 클릭 → 구역 상세
    els.mapZoom.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('[data-zone]') : null;
      if (!el) return;
      openZonePanel(el.dataset.zone, el.dataset.hq || null);
    });
  }

  /* =========================================================
     헤더 · 사이드바
     ========================================================= */
  function renderHeader() {
    var u = state.user;
    if (u.kakao) {
      var sc = u.mySchool ? G.SCHOOLS[u.mySchool] : null;
      els.profileBtn.innerHTML = '👤 ' + (sc ? sc.short + ' · ' : '') + u.balance + 'P';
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
    var html = '';
    if (!u.kakao) {
      var left = G.roundsLeft();
      html =
        '<div class="panel-title"><span>🎮 내 상태</span><small>비로그인 체험</small></div>' +
        '<div class="me-top"><div class="me-badge empty">?</div>' +
        '<div><div class="me-name">게스트 탐험가</div>' +
        '<div class="me-status">비로그인 체험 <span class="warn">' + left + '/3판</span> 남음 · 점수 저장 X</div></div></div>' +
        '<div class="me-points"><span class="num">' + u.pendingPoints + '</span><span class="unit">P 체험 점수 (미반영)</span></div>' +
        '<div class="me-bars">' +
        '<div class="mini-stat"><div class="k">오늘 체험</div><div class="v">' + (3 - left) + ' / 3판</div></div>' +
        '<div class="mini-stat"><div class="k">로그인하면</div><div class="v">+' + u.pendingPoints + 'P 반영</div></div></div>' +
        '<div class="me-actions"><button type="button" class="pbtn gold" data-me="login">💬 카카오 로그인</button>' +
        '<button type="button" class="pbtn ghost small" data-me="info">혜택 보기</button></div>';
    } else {
      var sc = u.mySchool ? G.SCHOOLS[u.mySchool] : null;
      var left2 = G.roundsLeft();
      var cap = G.dailyCap();
      html =
        '<div class="panel-title"><span>🎮 내 상태</span><small>' + (u.verified ? '학교메일 인증 ✓' : '카카오 로그인') + '</small></div>' +
        '<div class="me-top"><div class="me-badge" style="background:' + (sc ? sc.color : '#8C7F6B') + '">' + (sc ? sc.short : '?') + '</div>' +
        '<div><div class="me-name">' + (sc ? sc.name : u.nickname + ' · 학교 미선택') + '</div>' +
        '<div class="me-status">' + (u.verified
          ? '<span class="ok">🎓 ' + esc(u.verifiedDomain) + ' 인증</span> · 하루 5판 · 🎁 응모권'
          : '<span class="warn">미인증</span> · 하루 3판 · 저축 100P · 🎁 X') + '</div></div></div>' +
        '<div class="me-points"><span class="num">' + u.balance + '</span><span class="unit">P 보유</span>' +
        '<span class="trial">오늘 남은 판 ' + left2 + '/' + G.roundLimit() + '</span></div>' +
        '<div class="me-bars">' +
        '<div class="mini-stat"><div class="k">오늘 저축 (상한 ' + cap + 'P)</div><div class="v">' + u.daily.saved + ' / ' + cap + 'P</div></div>' +
        '<div class="mini-stat"><div class="k">' + (u.verified ? '🎁 기프티콘 응모권' : '🎓 학교 메일 인증') + '</div>' +
        '<div class="v">' + (u.verified ? (u.gifticonTickets > 0 ? '1장 보유' : '오늘 사용 완료 ✓') : '→ 하루 5판·200P') + '</div></div></div>' +
        '<div class="me-actions">' + (u.verified ? '' : '<button type="button" class="pbtn purple small" data-me="info">🎓 학교 메일 인증</button>') +
        '<button type="button" class="pbtn ghost small" data-me="info">내 정보</button>' +
        '<button type="button" class="pbtn ghost small" data-me="rank">🏆 랭킹</button></div>';
    }
    els.meCard.innerHTML = html;

    if (!u.kakao) {
      els.mobileMe.innerHTML = '<b>체험 ' + G.roundsLeft() + '/3판</b>로그인하면 점수 반영';
    } else {
      var sc2 = u.mySchool ? G.SCHOOLS[u.mySchool] : null;
      els.mobileMe.innerHTML = '<b>' + u.balance + 'P' + (sc2 ? ' · ' + sc2.short : '') + '</b>' + (u.verified ? '🎓 인증' : '미인증') + ' · 남은 판 ' + G.roundsLeft() + '/' + G.roundLimit();
    }
    els.quizMeta.textContent = !u.kakao
      ? ('체험 ' + G.roundsLeft() + '/3판 남음 · 로그인하면 지도 반영')
      : ('오늘 남은 판 ' + G.roundsLeft() + '/' + G.roundLimit() + ' · 보유 ' + u.balance + 'P');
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
    els.zonePanelTitle.textContent = z.name + ' · ' + z.gu;

    var html = '';

    // 소유 현황 스트립
    html += '<div class="zone-owner-strip">' +
      (owner ? badgeSpan(st.owner, 'lg') + '<b>' + owner.name + '</b> 점령 중' : '<span class="me-badge empty" style="width:32px;height:32px;font-size:16px">⚪</span><b>빈 땅 (무주지)</b>') +
      shieldChipHtml(st.shieldUntil) +
      '</div>';

    // 같은 자치구에 생활권이 3개 이상이면 대학별 생활권 선택 칩
    var guZones = G.GU_ZONES[z.gu] || [];
    if (guZones.length >= 3) {
      html += '<div class="zb-sub">🏫 ' + z.gu + ' 생활권 선택 (' + guZones.length + '개)</div>' +
        '<div class="gu-chips">' + guZones.map(function (gid) {
          var gz = G.ZONE_MAP[gid];
          return '<button type="button" class="gu-chip' + (gid === zid ? ' active' : '') + '" data-act="gu-zone" data-zone="' + gid + '">' + gz.name + '</button>';
        }).join('') + '</div>';
    }

    /* ---------- 1) 구역 땅 ---------- */
    var landAtt = G.gaugeList('land', zid);
    var landTarget = G.landTarget(zid);
    var landShield = G.isShielded(st.shieldUntil);
    var iOwnLand = !!(my && st.owner === my);
    var landSub = owner
      ? owner.name + ' 소유 땅 · 뺏으면 <b>+' + G.RULES.RANK_OWNED + '점</b> · 공격 목표 <b>' + landTarget + 'P</b>'
      : '누구도 점령하지 않은 빈 땅 · 점령하면 <b>+' + G.RULES.RANK_EMPTY + '점</b> · 공격 목표 <b>' + landTarget + 'P</b>';
    if (landAtt.length) landSub += '<br><span class="alert">⚔️ 교전 중!</span> 1위 ' + G.SCHOOLS[landAtt[0].schoolId].name + ' ' + landAtt[0].value.toLocaleString() + 'P';

    var atkDisabled = iOwnLand || landShield;
    var atkLabel = iOwnLand ? '🛡️ 우리 땅' : (landShield ? '🛡️ 보호막 ' + G.formatDuring(st.shieldUntil - Date.now()) : '⚔️ 공격 포인트 넣기');
    var defDisabled = !iOwnLand || landShield || landAtt.length === 0;

    html += '<div class="zone-block land">' +
      '<div class="zb-head"><div class="zb-title">🏴 구역 땅</div><div class="zb-tag">목표 <b>' + landTarget + 'P</b></div></div>' +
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

    /* ---------- 2) 본진(대학별) ---------- */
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
    els.zonePanel.classList.add('open');
    els.zonePanel.setAttribute('aria-hidden', 'false');
    els.scrim.classList.add('show');
    if (window.innerWidth <= 980) els.zonePanel.scrollTop = 0;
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
     로그인 · 학교 메일 인증 모달
     ========================================================= */
  function tierHtml() {
    var u = state.user;
    return '<div class="tier-grid">' +
      '<div class="tier-box' + (!u.kakao ? ' now' : '') + '"><span class="t-ico">👤</span><b>비로그인</b> 3판 체험<br>점수 저장 X</div>' +
      '<div class="tier-box' + (u.kakao && !u.verified ? ' now' : '') + '"><span class="t-ico">💬</span><b>카카오</b> 하루 3판<br>저축 최대 100P</div>' +
      '<div class="tier-box' + (u.verified ? ' now' : '') + '"><span class="t-ico">🎓</span><b>학교메일 인증</b> 하루 5판<br>저축 200P + 🎁응모권</div>' +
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
        '<p>점수를 저축하고, 내 학교 이름으로 지도에 공격·방어하세요!</p></div>' +
        '<button type="button" class="kakao-btn" id="kakaoTestBtn">💬 카카오로 시작하기 <span style="font-size:11px;font-weight:400">(테스트 원클릭)</span></button>' +
        '<div class="auth-note">MVP 테스트 모드예요. 실제 오픈 시에는 카카오 OAuth(카카오 REST API 키)로 연결됩니다.</div>' +
        tierHtml();
    } else {
      var sc = u.mySchool ? G.SCHOOLS[u.mySchool] : null;
      html += '<div class="profile-card">' +
        '<div class="me-badge" style="background:' + (sc ? sc.color : '#8C7F6B') + '">' + (sc ? sc.short : '?') + '</div>' +
        '<div><div class="pc-name">' + esc(u.nickname || '체험 학우') + '</div>' +
        '<div class="pc-sub">카카오 로그인 · ' + (u.verified ? '학교 메일 인증 완료' : '미인증') + '</div></div>' +
        '<span class="' + (u.verified ? 'chip-ok' : 'chip-warn') + '">' + (u.verified ? '🎓 인증됨' : '미인증') + '</span></div>' +
        tierHtml();

      html += '<div class="auth-section"><h4>🏫 내 학교</h4>' +
        '<select class="school-select" id="schoolSelect">' +
        '<option value=""' + (!u.mySchool ? ' selected' : '') + ' disabled>— 내 학교를 선택하세요 —</option>' +
        G.SCHOOL_LIST.map(function (s) {
          return '<option value="' + s.id + '"' + (s.id === u.mySchool ? ' selected' : '') + '>' + s.name + ' (' + s.short + ')</option>';
        }).join('') + '</select>' +
        '<div class="domain-hint">' + (u.verified
          ? '학교 메일 인증으로 자동 설정됐어요.'
          : '메일 인증 전에도 학교를 고르면 그 학교 이름으로 참전합니다.') + '</div></div>';

      if (!u.verified) {
        html += '<div class="auth-section"><h4>🎓 학교 메일 인증 — 하루 5판 · 저축 200P · 기프티콘 응모권</h4>' +
          '<div class="field-row">' +
          '<input class="pixel-input" id="schoolEmail" type="email" placeholder="학번@yonsei.ac.kr" autocomplete="off" spellcheck="false">' +
          '<button class="pbtn gold" id="sendCodeBtn" type="button">인증코드 받기</button></div>' +
          '<div class="domain-hint" id="domainHint">*.ac.kr · skku.edu · dongguk.edu 등 학교 메일만 인증 가능</div>' +
          '<div id="otpArea"></div>' +
          '<div class="auth-note" style="text-align:left">테스트 모드에서는 실제 메일 대신 아래 화면에 6자리 코드가 표시돼요.</div></div>';
      } else {
        html += '<div class="auth-section"><h4>🎁 기프티콘 응모권</h4>' +
          '<div class="gift-box"><span>' + (u.gifticonTickets > 0 ? '🎟️ 응모권 <b>1장</b> 보유' : '✅ 오늘 응모 완료!') + '</span>' +
          (u.gifticonTickets > 0 ? '<button class="pbtn purple small" id="gifticonBtn" type="button">응모하기</button>' : '') + '</div>' +
          '<div class="domain-hint">인증 메일: ' + esc(u.verifiedEmail) + ' (' + esc(u.verifiedDomain) + ')</div></div>';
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
          if (res && res.ok) {
            var r = G.loginKakao(res.user);
            renderAll();
            ui.authNotice = r.applied > 0
              ? '🎉 로그인 완료! 체험 점수 <b>' + r.applied + 'P</b>가 보유 포인트에 일괄 반영됐어요.' + (r.overflow > 0 ? ' (일일 저축 상한 초과 ' + r.overflow + 'P는 제외)' : '')
              : '🎉 카카오 로그인 완료! 이제 점수가 지도에 반영됩니다. 내 학교를 선택하고 학교 메일을 인증해 보세요.';
            if (r.applied > 0) toast('💬 카카오 로그인 완료 · 체험 점수 ' + r.applied + 'P 반영!', 'ok');
            renderAuthBody();
          }
        } catch (e) {
          toast('로그인 중 문제가 생겼어요. 다시 시도해 주세요.', 'err');
          kakaoBtn.disabled = false;
          kakaoBtn.textContent = '💬 카카오로 시작하기 (테스트 원클릭)';
        }
      });
    }

    var sel = $('schoolSelect');
    if (sel) {
      sel.addEventListener('change', function () {
        if (!sel.value) return;
        G.setSchool(sel.value);
        renderAll();
        toast('🏫 내 학교가 ' + G.SCHOOLS[sel.value].name + '(으)로 설정됐어요!', 'ok');
      });
    }

    var emailInput = $('schoolEmail');
    var hint = $('domainHint');
    if (emailInput && hint) {
      emailInput.addEventListener('input', function () {
        var v = emailInput.value.trim();
        if (!v) {
          hint.className = 'domain-hint';
          hint.textContent = '*.ac.kr · skku.edu · dongguk.edu 등 학교 메일만 인증 가능';
          return;
        }
        var m = AUTH.matchSchool(v);
        if (m.valid) {
          hint.className = 'domain-hint ok';
          hint.textContent = m.schoolId
            ? '✓ ' + G.SCHOOLS[m.schoolId].name + ' 메일로 자동 인식됐어요!'
            : '✓ 학교 메일(' + m.domain + ')로 인식됐어요 — 내 학교를 선택해 주세요.';
        } else {
          hint.className = 'domain-hint no';
          hint.textContent = '✗ ' + (m.reason || '학교 메일이 아니에요.');
        }
      });
    }

    var sendBtn = $('sendCodeBtn');
    if (sendBtn) {
      sendBtn.addEventListener('click', async function () {
        var email = emailInput.value.trim();
        var m = AUTH.matchSchool(email);
        if (!m.valid) {
          hint.className = 'domain-hint no';
          hint.textContent = '✗ ' + (m.reason || '학교 메일을 입력해 주세요.');
          return;
        }
        sendBtn.disabled = true;
        sendBtn.textContent = '발송 중...';
        var res = await G.sendSchoolCode(email);
        sendBtn.disabled = false;
        sendBtn.textContent = '다시 받기';
        if (!res.ok) {
          hint.className = 'domain-hint no';
          hint.textContent = '✗ ' + (res.error || '발송에 실패했어요.');
          return;
        }
        ui.otpEmail = email;
        ui.otpMatch = res.match;
        var otpArea = $('otpArea');
        var codeHtml = res.testCode
          ? '<div class="test-code"><span>📨 (테스트) ' + schoolNameOfMatch(res.match) + ' 메일 도착 — 인증코드</span><b>' + res.testCode + '</b></div>'
          : '<div class="domain-hint ok">📨 메일함으로 6자리 코드를 보냈어요. 5분 안에 입력해 주세요.</div>';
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
            toast('❌ ' + (r.error || '인증에 실패했어요.'), 'err');
            return;
          }
          var schoolTxt = r.match.schoolId ? G.SCHOOLS[r.match.schoolId].name + ' ' : '';
          toast('🎓 ' + schoolTxt + '학교 메일 인증 완료! 하루 5판 · 저축 200P · 🎁 응모권 1장 획득!', 'ok');
          G.addFeed(G.badgeHtml(state.user.mySchool) + '🎓 <b>' + schoolTxt + '학교 메일 인증 완료</b> — 하루 5판 · 저축 200P · 기프티콘 응모권 1장!', 'qz');
          renderAll();
          ui.authNotice = '🎓 학교 메일 인증 완료! 이제 하루 <b>5판</b>, 저축 최대 <b>200P</b>, <b>기프티콘 응모권</b>이 열렸어요.';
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
      openAuthModal('포인트를 넣으려면 <b>카카오 로그인</b>이 필요해요! 로그인하면 방금 딴 점수도 바로 반영됩니다.');
      return;
    }
    if (!u.mySchool) {
      openAuthModal('먼저 <b>내 학교</b>를 선택해야 우리 학교 이름으로 공격·방어할 수 있어요.');
      return;
    }
    if (u.balance <= 0) {
      toast('보유 포인트가 없어요! 10초 3문제를 풀고 오세요 ⚔️', 'info');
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
      if (!ui.spend) return;
      var sp = ui.spend;
      var v = clampSpend(input.value);
      var ref = { type: sp.type, id: sp.id };
      var res = sp.mode === 'attack' ? G.attack(ref, v) : G.defend(ref, v);
      if (!res.ok) {
        toast('❌ ' + res.message, 'err');
        if (res.error === 'login_required' || res.error === 'school_required') { closeModal(); openAuthModal(res.message); }
        return;
      }
      var zoneId = sp.zoneId;
      closeModal();
      renderAll();
      var events = G.drainEvents();
      if (sp.mode === 'defend') {
        var parts = res.blocked.map(function (b) { return G.SCHOOLS[b.schoolId].short + ' −' + b.removed + 'P'; }).join(' · ');
        toast('🛡️ 방어 성공! ' + parts + ' 차단' + (res.leftover > 0 ? ' (잔여 ' + res.leftover + 'P)' : ''), 'ok');
      } else if (!res.captured) {
        toast('⚔️ ' + v + 'P 투입! 내 게이지 ' + res.gauge.toLocaleString() + ' / ' + res.target.toLocaleString(), 'info');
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
    els.modalTitle.textContent = '⚔️ 문제 풀기 — 10초 3문제';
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
      onComplete: function (points, correct, diff) {
        var res = G.completeRound(points);
        if (points > 0) {
          var who = state.user.kakao
            ? (state.user.mySchool ? G.badgeHtml(state.user.mySchool) + G.SCHOOLS[state.user.mySchool].name : '게스트')
            : '게스트';
          G.addFeed(who + ' — ' + diff.icon + ' ' + diff.name + ' 난이도 3문제에서 <b>+' + points + 'P</b>' + (state.user.kakao ? '' : ' (미반영)'), 'qz');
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
    els.quizBtn.addEventListener('click', openQuizModal);
    els.quizBtnMobile.addEventListener('click', openQuizModal);
    els.mobileMe.addEventListener('click', function () { openAuthModal(); });

    els.zonePanelClose.addEventListener('click', function () { closeZonePanel(); });
    els.rankPanelClose.addEventListener('click', function () { closeRankPanel(); });
    els.scrim.addEventListener('click', function () {
      if (els.zonePanel.classList.contains('open')) closeZonePanel();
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
      }
    });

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
     시작
     ========================================================= */
  function init() {
    buildMap();
    buildBadges();
    bindEvents();
    renderAll();
    layoutMap();
    // 웹폰트 로드 후 레이아웃 미세 보정 (이름표 폭·줄바꿈 재계산)
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(layoutMap);
    setTimeout(layoutMap, 300);
    setInterval(tick, 1000);

    // 외부(테스트/디버그) 접근용
    window.UnivApp = {
      openZonePanel: openZonePanel,
      openAuthModal: openAuthModal,
      openQuizModal: openQuizModal,
      openRankPanel: openRankPanel,
      openSpendModal: openSpendModal,
      closeModal: closeModal,
      renderAll: renderAll,
      layoutMap: layoutMap,
      zoomBy: zoomBy,
      zoomAt: zoomAt,
      zoomReset: zoomReset,
      getZoom: function () { return { scale: zoom.scale, tx: zoom.tx, ty: zoom.ty }; },
      getLayout: function () { return layout; },
      getGeo: function () { return zoneGeo; },
      getLabels: function () { return Object.keys(labelEls).map(function (id) { var L = labelEls[id]; return { id: id, text: L.el.textContent, calm: !!L.calm, contested: Object.keys(L.contestedByRows || {}).filter(function (k) { return !!L.contestedByRows[k]; }), hidden: L.el.classList.contains('hidden') }; }); },
      getGuLabels: function () {
        return Object.keys(guLabelEls).map(function (gu) {
          var r = guLabelEls[gu];
          return {
            gu: gu, promoted: !!r.promoted,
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
