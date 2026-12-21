/* =========================================================
   대학점령 게임 엔진 — 상태 · 규칙 · 점령/방어 · 랭킹 · 시즌
   (MVP: 브라우저 localStorage 저장. 서버 동기화 포인트는 docs/Backend_연동.md 참고)
   ========================================================= */
window.UnivGame = (function () {
  'use strict';

  var STORAGE_KEY = 'univ_conquest_state_v6';
  var STATE_VERSION = 6;

  var RULES = {
    EMPTY_TARGET: 100,
    OWNED_TARGET: 200,
    HQ_TARGET: 2000,
    HQ_HP: 2000,
    RECAPTURE_TARGET: 300,
    SHIELD_MS: 2 * 60 * 60 * 1000,          // 점령 후 2시간 보호막 쿨타임
    SEASON_AFTER_DOMINION_MS: 72 * 60 * 60 * 1000, // 전 구역 점령 후 72시간
    RANK_EMPTY: 1,                           // 빈 일반 땅 점령 +1
    RANK_OWNED: 3,                           // 소유된 일반 땅 뺏기 +3
    RANK_HQ_STEAL: 10,                       // 남의 본진 뺏기 +10 (+전광판)
    RANK_HQ_RECAPTURE: 5,                    // 뺏긴 본진 재탈환 +5 (MVP 보너스)
    ROUND_LIMIT_ENABLED: false,              // false: 무제한 테스트 / true: 기존 3·3·5판 제한 복원
    TRIAL_ROUNDS: 3,                         // 비로그인 체험 3판 (제한 활성 시)
    DAILY_ROUNDS_UNVERIFIED: 3,              // 카카오 미인증 하루 3판 (제한 활성 시)
    DAILY_ROUNDS_VERIFIED: 5,                // 학교메일 인증 하루 5판 (제한 활성 시)
    DAILY_CAP_UNVERIFIED: 300,               // 미인증 동시 보유(지갑) 상한 300P
    DAILY_CAP_VERIFIED: 400                  // 인증 동시 보유(지갑) 상한 400P
  };

  var MAP = window.MAP_DATA;
  var SCHOOLS = {};
  var SCHOOL_LIST = [];
  MAP.universities.forEach(function (u) {
    SCHOOLS[u.id] = u;
    SCHOOL_LIST.push(u);
  });
  var ZONES = MAP.zones.map(function (z) { return Object.assign({}, z); });
  var ZONE_MAP = {};
  ZONES.forEach(function (z) { ZONE_MAP[z.id] = z; });

  // 대학별 본진(HQ) — 자기 학교 생활권 구역 안에 배치
  var HQS = {};
  var HQ_LIST = [];
  SCHOOL_LIST.forEach(function (u) {
    var zone = ZONES.find(function (z) { return z.unis.indexOf(u.id) >= 0; });
    var hq = {
      id: u.hqId, schoolId: u.id, zoneId: zone ? zone.id : null,
      name: u.name + ' 본진', short: u.short, pos: u.pos
    };
    HQS[hq.id] = hq;
    HQ_LIST.push(hq);
  });
  // 구역별 본진 목록 & 같은 자치구 생활권 목록
  ZONES.forEach(function (z) {
    z.hqs = HQ_LIST.filter(function (h) { return h.zoneId === z.id; }).map(function (h) { return h.id; });
  });
  var GU_ZONES = {};
  ZONES.forEach(function (z) {
    if (!GU_ZONES[z.gu]) GU_ZONES[z.gu] = [];
    GU_ZONES[z.gu].push(z.id);
  });

  var pendingEvents = [];
  var state = null;

  /* ---------------- 유틸 ---------------- */
  function kstDate(ts) {
    var d = new Date((ts || Date.now()) + 9 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function formatDuring(ms) {
    if (ms < 0) ms = 0;
    var s = Math.floor(ms / 1000);
    var h = Math.floor(s / 3600); s -= h * 3600;
    var m = Math.floor(s / 60); s -= m * 60;
    return pad2(h) + ':' + pad2(m) + ':' + pad2(s);
  }
  function relativeTime(ts) {
    var diff = Date.now() - ts;
    if (diff < 60000) return '방금 전';
    if (diff < 3600000) return Math.floor(diff / 60000) + '분 전';
    if (diff < 86400000) return Math.floor(diff / 3600000) + '시간 전';
    return Math.floor(diff / 86400000) + '일 전';
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isLightHex(hex) {
    if (!hex || hex.charAt(0) !== '#') return false;
    var h = hex.slice(1);
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    var r = parseInt(h.slice(0, 2), 16) / 255, g = parseInt(h.slice(2, 4), 16) / 255, b = parseInt(h.slice(4, 6), 16) / 255;
    function lin(c) { return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) > 0.26;
  }
  function badgeHtml(sid) {
    var s = SCHOOLS[sid];
    if (!s) return '';
    return '<span class="fbadge' + (isLightHex(s.color) ? ' lite' : '') + '" style="background:' + s.color + '">' + s.short + '</span>';
  }

  /* ---------------- 초기 시드 ---------------- */
  function defaultUser() {
    return {
      anonTrialUsed: 0,
      pendingPoints: 0,
      kakao: false,
      nickname: null,
      mySchool: null,
      schoolLocked: false,       // 소속 대학 1회 확정 여부 (확정 후 변경 불가)
      verified: false,
      verifiedEmail: null,
      verifiedDomain: null,
      verifiedSchool: null,
      gifticonTickets: 0,
      gifticonEntered: false,
      ticketClaimed: false,
      totalContributed: 0,       // 지도 공격·방어에 투입한 누적 포인트
      quizCount: 0,              // 완료한 문제 풀이 판 수
      daily: { date: kstDate(), roundsUsed: 0, saved: 0 },
      balance: 0
    };
  }

  function seedState() {
    var now = Date.now();
    var s = {
      v: STATE_VERSION,
      season: { id: 1, startedAt: now - 6 * 24 * 3600 * 1000, dominionAt: null, endsAt: null },
      zones: {},
      hqs: {},
      schools: {},
      billboard: [],
      feed: [],
      user: defaultUser()
    };

    ZONES.forEach(function (z) {
      s.zones[z.id] = { owner: null, shieldUntil: null, gauges: {}, target: RULES.EMPTY_TARGET, captures: 0 };
    });
    HQ_LIST.forEach(function (h) {
      s.hqs[h.id] = { owner: h.schoolId, originalOwner: h.schoolId, shieldUntil: null, gauges: {} };
    });
    SCHOOL_LIST.forEach(function (u) { s.schools[u.id] = { rankPoints: 0, hqStolen: 0 }; });

    // ---- 시즌 누적 랭킹 점수(데모용 시드) ----
    var rp = {
      korea: 23, yonsei: 17, snu: 15, skku: 12, cau: 10, sogang: 9, konkuk: 8, ewha: 7,
      soongsil: 6, sejong: 5, hanyang: 4, kyunghee: 4, hufs: 3, uos: 3, sungshin: 2,
      kookmin: 2, hongik: 2, dongguk: 2, seoultech: 2, kwangwoon: 1, myongji: 1,
      sangmyung: 1, swu: 1, sookmyung: 1, duksung: 1, dongduk: 1, sahmyook: 1,
      seokyeong: 1, hansung: 1, catholic: 1, snue: 1, knsu: 0, chugye: 0, chongshin: 0, puts: 0
    };
    Object.keys(rp).forEach(function (k) { if (s.schools[k]) s.schools[k].rankPoints = rp[k]; });
    s.schools.korea.hqStolen = 1; // 성신여대 본진 점령(시드)

    // ---- 8개 구역: 이미 점령·교전 중인 샘플 상태 ----
    function setZone(id, owner, shieldMin, gauges, target, captures) {
      s.zones[id] = {
        owner: owner,
        shieldUntil: shieldMin ? now + shieldMin * 60000 : null,
        gauges: gauges || {},
        target: target || (owner ? RULES.OWNED_TARGET : RULES.EMPTY_TARGET),
        captures: captures != null ? captures : (owner ? 1 : 0)
      };
    }
    function setHq(id, owner, shieldMin, gauges) {
      var h = s.hqs[id];
      h.owner = owner;
      h.shieldUntil = shieldMin ? now + shieldMin * 60000 : null;
      h.gauges = gauges || {};
    }

    // 1) 신촌·연세권: 연세대 땅, 고려대·서강대 교전 중 ⚔️
    setZone('seodaemun-yonsei', 'yonsei', 0, { korea: 140, sogang: 60 });
    // 2) 안암·고려권: 고려대 땅 + 고려대 본진에 연세대·서울대 침공 ⚔️
    setZone('seongbuk-korea', 'korea', 0, { yonsei: 110 });
    setHq('hq-korea', 'korea', 0, { yonsei: 620, snu: 180 });
    // 3) 관악·서울대권: 서울대 땅, 중앙대·숭실대 교전 ⚔️
    setZone('gwanak', 'snu', 0, { cau: 150, soongsil: 90 });
    setHq('hq-snu', 'snu', 0, { cau: 340 });
    // 4) 혜화·성균관권: 성균관대 땅 + 본진 교전 ⚔️
    setZone('jongno-skku', 'skku', 0, { korea: 175 });
    setHq('hq-skku', 'skku', 0, { korea: 400 });
    // 5) 신수·서강권: 서강대 땅 + 2시간 보호막 데모(1시간 24분 남음) 🛡️
    setZone('mapo-sogang', 'sogang', 84, { ewha: 120 });
    // 6) 화양·건국권: 건국대 땅, 세종대 교전 ⚔️
    setZone('gwangjin-konkuk', 'konkuk', 0, { sejong: 160 });
    setHq('hq-konkuk', 'konkuk', 0, { sejong: 150 });
    // 7) 흑석·중앙권: 중앙대 땅 + 본진 교전 ⚔️
    setZone('dongjak-cau', 'cau', 0, { soongsil: 130 });
    setHq('hq-cau', 'cau', 0, { soongsil: 220 });
    // 8) 돈암·성신권: 고려대가 성신여대 본진을 뺏은 상태 → 성신여대 재탈환 300P 도전 중
    setZone('seongbuk-sungshin', 'korea', 0, { sungshin: 80 });
    setHq('hq-sungshin', 'korea', 0, { sungshin: 120 });

    // ---- 전광판 / 피드 시드 ----
    s.billboard = [
      { text: '🚨 속보! 고려대가 성신여대 본진을 점령했습니다! (+10점)', cls: 'bb-alert', at: now - 8 * 60000 },
      { text: '⚔️ 연세대, 안암·고려권 본진에 620P 대형 공세!', cls: '', at: now - 12 * 60000 },
      { text: '🎓 문제당 10초 · 3문제로 점수를 따서 우리 학교 깃발을 꽂아라!', cls: '', at: now - 60 * 60000 }
    ];
    s.feed = [
      { html: badgeHtml('korea') + '고려대가 성신여대 본진을 점령했다! <b>+10점</b>', cls: 'cap', at: now - 8 * 60000 },
      { html: badgeHtml('yonsei') + '연세대가 고려대 본진에 <b>620P</b>를 쏟아붓는 중 (목표 2,000)', cls: '', at: now - 12 * 60000 },
      { html: badgeHtml('sungshin') + '성신여대, 본진 재탈환에 <b>120P</b> 투입 (원래 주인 목표 300P)', cls: '', at: now - 16 * 60000 },
      { html: badgeHtml('cau') + '중앙대가 관악·서울대권 땅에 <b>150P</b> 공격 중 (목표 200)', cls: '', at: now - 19 * 60000 },
      { html: badgeHtml('sogang') + '서강대가 신수·서강권에 <b>2시간 보호막</b>을 켰다 🛡️', cls: '', at: now - 23 * 60000 },
      { html: badgeHtml('yonsei') + '신촌·연세권 방어선 — 고려대 140P · 서강대 60P 교전 중', cls: 'def', at: now - 31 * 60000 }
    ];
    return s;
  }

  /* ---------------- 저장/불러오기 (v4·v5·v6 무손실 마이그레이션 + 모바일 Safari/인앱 백업) ---------------- */
  var LEGACY_KEYS = ['univ_conquest_state_v6', 'univ_conquest_state_v5', 'univ_conquest_state_v4'];
  var ACTIVE_QUIZ_KEY = 'univ_conquest_active_quiz_v1';
  var WIN_NAME_PREFIX = 'UNIV_CONQUEST_BAK:';

  function persist() {
    var json;
    try { json = JSON.stringify(state); } catch (e) { return; }
    try { localStorage.setItem(STORAGE_KEY, json); } catch (e) { /* ignore */ }
    try { sessionStorage.setItem(STORAGE_KEY, json); } catch (e) { /* ignore */ }
    try {
      if (typeof window !== 'undefined' && json.length < 200000) {
        window.name = WIN_NAME_PREFIX + json;
      }
    } catch (e) { /* ignore */ }
  }

  function saveActiveQuiz(snap) {
    if (!snap) { clearActiveQuiz(); return; }
    var json;
    try { json = JSON.stringify(snap); } catch (e) { return; }
    try { localStorage.setItem(ACTIVE_QUIZ_KEY, json); } catch (e) { /* ignore */ }
    try { sessionStorage.setItem(ACTIVE_QUIZ_KEY, json); } catch (e) { /* ignore */ }
  }

  function loadActiveQuiz() {
    var raw = null;
    try { raw = localStorage.getItem(ACTIVE_QUIZ_KEY); } catch (e) {}
    if (!raw) { try { raw = sessionStorage.getItem(ACTIVE_QUIZ_KEY); } catch (e) {} }
    if (!raw) return null;
    try {
      var snap = JSON.parse(raw);
      if (snap && snap.round && Array.isArray(snap.round.questions) && snap.round.questions.length === 3) {
        return snap;
      }
    } catch (e) {}
    return null;
  }

  function clearActiveQuiz() {
    try { localStorage.removeItem(ACTIVE_QUIZ_KEY); } catch (e) {}
    try { sessionStorage.removeItem(ACTIVE_QUIZ_KEY); } catch (e) {}
  }

  function migrateParsed(parsed) {
    var base = seedState();
    base.v = STATE_VERSION;
    if (parsed.season && typeof parsed.season === 'object') {
      base.season = Object.assign(base.season, parsed.season);
    }
    if (parsed.user && typeof parsed.user === 'object') {
      base.user = Object.assign(defaultUser(), parsed.user);
      base.user.daily = Object.assign({ date: kstDate(), roundsUsed: 0, saved: 0 }, parsed.user.daily || {});
    }
    if (parsed.schools && typeof parsed.schools === 'object') {
      Object.keys(base.schools).forEach(function (sid) {
        if (parsed.schools[sid]) base.schools[sid] = Object.assign(base.schools[sid], parsed.schools[sid]);
      });
    }
    if (parsed.hqs && typeof parsed.hqs === 'object') {
      HQ_LIST.forEach(function (h) {
        var oldH = parsed.hqs[h.id];
        if (oldH && typeof oldH === 'object') {
          base.hqs[h.id] = {
            owner: SCHOOLS[oldH.owner] ? oldH.owner : h.schoolId,
            originalOwner: h.schoolId,
            shieldUntil: oldH.shieldUntil || null,
            gauges: (oldH.gauges && typeof oldH.gauges === 'object') ? oldH.gauges : {}
          };
        }
      });
    }
    if (parsed.zones && typeof parsed.zones === 'object') {
      ZONES.forEach(function (z) {
        var oldZ = parsed.zones[z.id];
        if (!oldZ && z.id.indexOf('-') > 0) {
          // v5(25개 구 단위 저장본) → 45구역 마이그레이션: 구 slug로 이전 점령 상태 승계
          var guSlug = z.id.split('-')[0];
          if (parsed.zones[guSlug]) oldZ = parsed.zones[guSlug];
        }
        if (oldZ && typeof oldZ === 'object') {
          var owner = (oldZ.owner && SCHOOLS[oldZ.owner]) ? oldZ.owner : null;
          base.zones[z.id] = {
            owner: owner,
            shieldUntil: oldZ.shieldUntil || null,
            gauges: (oldZ.gauges && typeof oldZ.gauges === 'object') ? oldZ.gauges : {},
            target: oldZ.target || (owner ? RULES.OWNED_TARGET : RULES.EMPTY_TARGET),
            captures: oldZ.captures != null ? oldZ.captures : (owner ? 1 : 0)
          };
        }
      });
    }
    if (Array.isArray(parsed.feed) && parsed.feed.length) base.feed = parsed.feed.slice(0, 40);
    if (Array.isArray(parsed.billboard) && parsed.billboard.length) base.billboard = parsed.billboard.slice(0, 10);
    return base;
  }

  function readRawCandidate() {
    for (var i = 0; i < LEGACY_KEYS.length; i++) {
      var key = LEGACY_KEYS[i];
      var raw = null;
      try { raw = localStorage.getItem(key); } catch (e) {}
      if (raw) return { key: key, raw: raw };
    }
    try {
      var sraw = sessionStorage.getItem(STORAGE_KEY);
      if (sraw) return { key: STORAGE_KEY, raw: sraw };
    } catch (e) {}
    try {
      if (typeof window !== 'undefined' && typeof window.name === 'string' && window.name.indexOf(WIN_NAME_PREFIX) === 0) {
        return { key: STORAGE_KEY, raw: window.name.slice(WIN_NAME_PREFIX.length) };
      }
    } catch (e) {}
    return null;
  }

  function load() {
    try {
      var cand = readRawCandidate();
      if (cand) {
        var parsed = JSON.parse(cand.raw);
        if (parsed && typeof parsed === 'object') {
          if (cand.key === STORAGE_KEY && parsed.v === STATE_VERSION) {
            state = parsed;
            state.user = Object.assign(defaultUser(), state.user || {});
            state.user.daily = Object.assign({ date: kstDate(), roundsUsed: 0, saved: 0 }, state.user.daily || {});
            ZONES.forEach(function (z) {
              var zs = state.zones[z.id];
              if (!zs) {
                state.zones[z.id] = { owner: null, shieldUntil: null, gauges: {}, target: RULES.EMPTY_TARGET, captures: 0 };
              } else {
                if (!zs.target) zs.target = zs.owner ? RULES.OWNED_TARGET : RULES.EMPTY_TARGET;
                if (zs.captures == null) zs.captures = zs.owner ? 1 : 0;
              }
            });
            ensureDaily();
            persist();
            return state;
          }
          // v4/v5 등 이전 버전 데이터 → 무손실 마이그레이션 후 v6에 저장
          state = migrateParsed(parsed);
          ensureDaily();
          persist();
          return state;
        }
      }
    } catch (e) { /* fall through to seed */ }
    state = seedState();
    persist();
    return state;
  }
  function ensureDaily() {
    var today = kstDate();
    if (!state.user.daily || state.user.daily.date !== today) {
      state.user.daily = { date: today, roundsUsed: 0, saved: 0 };
      persist();
      return true;
    }
    return false;
  }
  function resetDemo() {
    var fresh = seedState();
    if (state && typeof state === 'object') {
      Object.keys(state).forEach(function (k) { delete state[k]; });
      Object.assign(state, fresh);
    } else {
      state = fresh;
    }
    pendingEvents = [];
    clearActiveQuiz();
    persist();
    return state;
  }

  /* ---------------- 조회 헬퍼 ---------------- */
  function getState() { return state; }
  function getSchool(id) { return SCHOOLS[id] || null; }
  function getZone(id) { return ZONE_MAP[id] || null; }
  function isShielded(until) { return !!until && until > Date.now(); }
  function zoneShieldLeft(zoneId) { var z = state.zones[zoneId]; return z && isShielded(z.shieldUntil) ? z.shieldUntil - Date.now() : 0; }
  function hqShieldLeft(hqId) { var h = state.hqs[hqId]; return h && isShielded(h.shieldUntil) ? h.shieldUntil - Date.now() : 0; }
  function nextLandTarget(curTarget, wasOwned) {
    if (!wasOwned) return RULES.OWNED_TARGET;
    return Math.floor((curTarget * 1.5) / 10) * 10;
  }
  function landTarget(zoneId) {
    var z = state.zones[zoneId];
    if (!z) return RULES.EMPTY_TARGET;
    return z.target || (z.owner ? RULES.OWNED_TARGET : RULES.EMPTY_TARGET);
  }
  function hqTargetFor(hq, schoolId) {
    if (hq.owner !== hq.originalOwner && schoolId === hq.originalOwner) return RULES.RECAPTURE_TARGET;
    return RULES.HQ_TARGET;
  }
  // 본진 체력: 원래 주인 소유일 때 2,000 − 최상위 공격자 게이지
  function hqHp(hq) {
    if (hq.owner !== hq.originalOwner) return 0;
    var max = 0;
    Object.keys(hq.gauges).forEach(function (sid) { if (sid !== hq.owner && hq.gauges[sid] > max) max = hq.gauges[sid]; });
    return Math.max(0, RULES.HQ_HP - max);
  }
  // 공격 게이지 목록(현재 주인 제외, 내림차순)
  function gaugeList(type, id) {
    var obj = type === 'land' ? state.zones[id] : state.hqs[id];
    if (!obj) return [];
    var owner = obj.owner;
    var out = [];
    Object.keys(obj.gauges || {}).forEach(function (sid) {
      if (sid === owner) return;
      var v = obj.gauges[sid] || 0;
      if (v <= 0) return;
      var target = type === 'land' ? landTarget(id) : hqTargetFor(obj, sid);
      out.push({ schoolId: sid, value: v, target: target, pct: Math.min(100, Math.round(v / target * 100)) });
    });
    out.sort(function (a, b) { return b.value - a.value; });
    return out;
  }
  function isContestedZone(zoneId) {
    var z = state.zones[zoneId];
    if (!z) return false;
    if (gaugeList('land', zoneId).length > 0) return true;
    var hqs = ZONE_MAP[zoneId].hqs;
    for (var i = 0; i < hqs.length; i++) if (gaugeList('hq', hqs[i]).length > 0) return true;
    return false;
  }
  function ownedZoneCount(sid) {
    var n = 0;
    Object.keys(state.zones).forEach(function (zid) { if (state.zones[zid].owner === sid) n++; });
    return n;
  }
  function hqStolenCount(sid) {
    var n = 0;
    Object.keys(state.hqs).forEach(function (hid) { var h = state.hqs[hid]; if (h.owner === sid && h.originalOwner !== sid) n++; });
    return n;
  }
  function allCapturedCount() {
    var n = 0;
    Object.keys(state.zones).forEach(function (zid) { if (state.zones[zid].owner) n++; });
    return n;
  }
  function ranking() {
    return SCHOOL_LIST.map(function (u) {
      return {
        schoolId: u.id, name: u.name, short: u.short, color: u.color,
        rankPoints: state.schools[u.id] ? state.schools[u.id].rankPoints : 0,
        ownedZones: ownedZoneCount(u.id),
        hqStolen: hqStolenCount(u.id)
      };
    }).sort(function (a, b) {
      if (b.rankPoints !== a.rankPoints) return b.rankPoints - a.rankPoints;
      if (b.ownedZones !== a.ownedZones) return b.ownedZones - a.ownedZones;
      return a.name.localeCompare(b.name);
    });
  }

  /* ---------------- 사용자/인증 ---------------- */
  function isRoundLimited() { return !!RULES.ROUND_LIMIT_ENABLED; }
  function roundLimit() { return state.user.verified ? RULES.DAILY_ROUNDS_VERIFIED : RULES.DAILY_ROUNDS_UNVERIFIED; }
  // 보유(지갑) 상한: 하루 누적 한도가 아니라 '지금 가진 포인트(balance)'의 상한.
  // 써서 잔액이 상한 아래로 내려가면 그만큼 다시 받을 수 있다.
  function dailyCap() { return state.user.verified ? RULES.DAILY_CAP_VERIFIED : RULES.DAILY_CAP_UNVERIFIED; }
  function roundsLeft() {
    ensureDaily();
    if (!RULES.ROUND_LIMIT_ENABLED) return Infinity;
    if (!state.user.kakao) return Math.max(0, RULES.TRIAL_ROUNDS - state.user.anonTrialUsed);
    return Math.max(0, roundLimit() - state.user.daily.roundsUsed);
  }
  function isLoggedIn() { return !!state.user.kakao; }

  function startRound() {
    ensureDaily();
    var u = state.user;
    if (!u.kakao) {
      if (RULES.ROUND_LIMIT_ENABLED && u.anonTrialUsed >= RULES.TRIAL_ROUNDS) return { ok: false, reason: 'trial_exhausted' };
      u.anonTrialUsed += 1;
    } else {
      if (RULES.ROUND_LIMIT_ENABLED && u.daily.roundsUsed >= roundLimit()) return { ok: false, reason: 'daily_exhausted' };
      u.daily.roundsUsed += 1;
    }
    persist();
    return { ok: true, left: roundsLeft() };
  }

  function awardPoints(points) {
    ensureDaily();
    var u = state.user;
    if (!u.kakao) {
      if (points > 0) u.pendingPoints += points;
      persist();
      return { applied: 0, pending: u.pendingPoints, overflow: 0, capped: false };
    }
    var cap = dailyCap();
    var room = Math.max(0, cap - u.balance);   // 보유 상한 기준: 잔액이 상한 미만이면 쓴 만큼 다시 채울 수 있다
    var applied = points > 0 ? Math.min(points, room) : 0;
    u.balance += applied;
    u.daily.saved += applied;                  // 통계용 누적(상한 판정에는 사용하지 않음)
    persist();
    scheduleSync();
    return { applied: applied, pending: 0, overflow: Math.max(0, points - applied), capped: true, cap: cap, balance: u.balance, saved: u.daily.saved };
  }

  function completeRound(points, pre) {
    // pre: 문제별 중간 저장(awardPoints)으로 이미 반영된 누적치 { alreadyCredited, applied, overflow }
    if (pre && pre.alreadyCredited != null) {
      var rem = Math.max(0, points - pre.alreadyCredited);
      var extra = rem > 0 ? awardPoints(rem) : null;
      var u = state.user;
      if (!u.kakao) {
        persist();
        return { applied: 0, pending: u.pendingPoints, overflow: 0, capped: false };
      }
      u.quizCount = (u.quizCount || 0) + 1;
      persist();
      scheduleSync();
      return {
        applied: (pre.applied || 0) + (extra ? extra.applied : 0),
        pending: 0,
        overflow: (pre.overflow || 0) + (extra ? extra.overflow : 0),
        capped: true,
        cap: dailyCap(),
        balance: u.balance,
        saved: u.daily.saved
      };
    }
    var res = awardPoints(points);
    if (state.user.kakao) {
      state.user.quizCount = (state.user.quizCount || 0) + 1;
      persist();
      scheduleSync();
    }
    return res;
  }

  function loginKakao(profile) {
    ensureDaily();
    var u = state.user;
    u.kakao = true;
    u.nickname = (profile && profile.nickname) || '체험 학우';
    var applied = 0, overflow = 0;
    if (u.pendingPoints > 0) {
      var cap = dailyCap();
      var room = Math.max(0, cap - u.balance);  // 보유 상한 기준
      applied = Math.min(u.pendingPoints, room);
      overflow = u.pendingPoints - applied;
      u.balance += applied;
      u.daily.saved += applied;
      u.pendingPoints = 0;
    }
    persist();
    return { ok: true, applied: applied, overflow: overflow, cap: dailyCap(), balance: u.balance };
  }

  function setSchool(sid) {
    if (!SCHOOLS[sid]) return { ok: false, error: 'INVALID_SCHOOL' };
    var u = state.user;
    if (u.schoolLocked) return { ok: false, error: 'SCHOOL_LOCKED', message: '내 소속 대학은 ' + SCHOOLS[u.mySchool].name + '(으)로 고정되어 있어요.' };
    u.mySchool = sid;
    u.schoolLocked = true;
    persist();
    scheduleSync(100);
    return { ok: true };
  }

  /* 소속 대학 1회 확정 — 서버(uc_users.school_locked)에 영구 저장 */
  async function confirmSchool(sid) {
    if (!SCHOOLS[sid]) return { ok: false, error: 'INVALID_SCHOOL', message: '목록에 있는 대학을 선택해 주세요.' };
    var u = state.user;
    if (!u.kakao) return { ok: false, error: 'LOGIN_REQUIRED', message: '카카오 로그인 후 소속 대학을 확정할 수 있어요.' };
    if (u.schoolLocked) return { ok: false, error: 'SCHOOL_LOCKED', message: '내 소속 대학은 ' + SCHOOLS[u.mySchool].name + '(으)로 고정되어 있어요. 한 번 확정한 대학은 변경할 수 없어요.' };
    var res;
    try { res = await window.UnivAuth.provider.saveSchool(sid); } catch (e) { res = { ok: false, error: 'NETWORK_ERROR' }; }
    if (!res || !res.ok) {
      if (res && res.error === 'SCHOOL_LOCKED' && res.user) { applyServerUser(res.user); persist(); }
      return {
        ok: false,
        error: (res && res.error) || 'SERVER_ERROR',
        message: (res && res.message) || '대학 확정 저장에 실패했어요. 잠시 후 다시 시도해 주세요.',
        schoolId: res && res.schoolId
      };
    }
    if (res.user) {
      u.mySchool = (res.user.schoolId && SCHOOLS[res.user.schoolId]) ? res.user.schoolId : sid;
      u.schoolLocked = true;
      if (res.user.verified) {
        u.verified = true;
        u.verifiedEmail = res.user.verifiedEmail || u.verifiedEmail;
        u.verifiedDomain = res.user.verifiedDomain || u.verifiedDomain;
        u.verifiedSchool = u.mySchool;
        if (!u.ticketClaimed) u.gifticonTickets = Math.max(u.gifticonTickets, 1);
      }
    } else {
      u.mySchool = sid;
      u.schoolLocked = true;
    }
    persist();
    return { ok: true };
  }

  /* 서버가 내려준 uc_users 상태를 로컬 state.user 에 반영 */
  function applyServerUser(profile) {
    if (!profile) return;
    var u = state.user;
    u.mySchool = (profile.schoolId && SCHOOLS[profile.schoolId]) ? profile.schoolId : null;
    u.schoolLocked = !!profile.schoolLocked && !!u.mySchool;
    u.verified = !!profile.verified;
    u.verifiedEmail = profile.verifiedEmail || null;
    u.verifiedDomain = profile.verifiedDomain || null;
    u.verifiedSchool = u.verified ? ((profile.verifiedSchool && SCHOOLS[profile.verifiedSchool]) ? profile.verifiedSchool : (u.mySchool || null)) : null;
    if (profile.points != null) u.balance = Math.max(0, Number(profile.points) || 0);
    if (profile.totalContributed != null) u.totalContributed = Math.max(0, Number(profile.totalContributed) || 0);
    if (profile.quizCount != null) u.quizCount = Math.max(0, Number(profile.quizCount) || 0);
    if (profile.ticketClaimed != null) u.ticketClaimed = !!profile.ticketClaimed;
    u.gifticonTickets = (u.verified && !u.ticketClaimed) ? 1 : 0;
    u.gifticonEntered = u.ticketClaimed;
  }

  /* 서버 세션(카카오 로그인 + uc_users 영구 저장)을 로컬 상태에 반영 — live 모드 */
  function applySession(profile) {
    if (!profile) return { applied: 0, overflow: 0 };
    var u = state.user;
    var pending = u.pendingPoints || 0;
    u.kakao = true;
    u.nickname = profile.nickname || '카카오 학우';
    if (profile.db) {
      applyServerUser(profile);
    } else {
      // DB 없는 폴백 세션(서버 DB 일시 오류) — 세션 쿠키 정보만 반영
      u.mySchool = (profile.schoolId && SCHOOLS[profile.schoolId]) ? profile.schoolId : u.mySchool;
      u.schoolLocked = !!profile.schoolLocked && !!u.mySchool;
      u.verified = !!profile.verified;
      u.verifiedEmail = profile.verifiedEmail || null;
      u.verifiedDomain = profile.verifiedDomain || null;
      u.verifiedSchool = profile.verifiedSchool || (u.verified ? u.mySchool : null);
      u.gifticonTickets = (u.verified && !u.ticketClaimed) ? (u.gifticonTickets > 0 ? u.gifticonTickets : 1) : 0;
      if (!u.verified) u.gifticonEntered = false;
    }
    // 비로그인 기간에 모은 점수 합산(상한 내)
    var applied = 0, overflow = 0;
    if (pending > 0) {
      var cap = dailyCap();
      var room = Math.max(0, cap - u.balance);
      applied = Math.min(pending, room);
      overflow = pending - applied;
      u.balance += applied;
      u.daily.saved += applied;
      u.pendingPoints = 0;
    }
    persist();
    if (applied > 0) scheduleSync(100);
    return { applied: applied, overflow: overflow, cap: dailyCap(), balance: u.balance };
  }

  /* 서버 세션이 없을 때(로그아웃·만료) 로컬 로그인 상태만 비우기 */
  function clearSessionLocal() {
    var u = state.user;
    u.kakao = false;
    u.nickname = null;
    u.mySchool = null;
    u.schoolLocked = false;
    u.verified = false;
    u.verifiedEmail = null;
    u.verifiedDomain = null;
    u.verifiedSchool = null;
    u.gifticonTickets = 0;
    u.gifticonEntered = false;
    u.ticketClaimed = false;
    u.balance = 0;
    u.totalContributed = 0;
    u.quizCount = 0;
    persist();
  }

  async function sendSchoolCode(email) {
    return window.UnivAuth.provider.sendSchoolCode(email);
  }
  async function verifySchoolCode(email, code) {
    var res = await window.UnivAuth.provider.verifySchoolCode(email, code);
    if (!res.ok) return res;
    var u = state.user;
    u.verified = true;
    u.verifiedEmail = window.UnivAuth.normalizeEmail(email);
    u.verifiedDomain = res.match.domain;
    if (res.match.schoolId) {
      u.verifiedSchool = res.match.schoolId;
      if (!u.schoolLocked) { u.mySchool = res.match.schoolId; u.schoolLocked = true; }
    } else if (!u.verifiedSchool && u.mySchool) {
      u.verifiedSchool = u.mySchool;
    }
    u.ticketClaimed = false;
    if (!u.gifticonEntered) u.gifticonTickets = Math.max(u.gifticonTickets, 1);
    persist();
    scheduleSync(100);
    return { ok: true, match: res.match };
  }
  function enterGifticon() {
    var u = state.user;
    if (!u.verified) return { ok: false, error: '학교 메일 인증이 필요해요.' };
    if (u.gifticonTickets <= 0) return { ok: false, error: '오늘 응모권을 이미 사용했어요.' };
    u.gifticonTickets -= 1;
    u.gifticonEntered = true;
    u.ticketClaimed = true;
    persist();
    scheduleSync();
    return { ok: true };
  }

  /* ---------------- 서버 상태 동기화 (live 모드) ---------------- */
  var syncTimer = null;
  var syncing = false;
  var syncDirty = false;

  function isLiveAuth() {
    return !!(window.UnivAuth && window.UnivAuth.provider && window.UnivAuth.provider.mode === 'live');
  }
  function canParticipate() {
    var u = state.user;
    return !!(u.kakao && u.mySchool && u.schoolLocked);
  }
  function syncStateNow() {
    if (!isLiveAuth() || !state.user.kakao) return Promise.resolve({ ok: true, skipped: true });
    if (syncing) { syncDirty = true; return Promise.resolve({ ok: true, queued: true }); }
    syncing = true;
    var u = state.user;
    var payload = {
      points: u.balance,
      total_contributed: u.totalContributed || 0,
      quiz_count: u.quizCount || 0,
      ticket_claimed: !!u.ticketClaimed
    };
    return Promise.resolve(window.UnivAuth.provider.syncState(payload)).catch(function () { return { ok: false }; }).then(function (res) {
      syncing = false;
      if (syncDirty) { syncDirty = false; scheduleSync(300); }
      return res || { ok: false };
    });
  }
  function scheduleSync(delay) {
    if (!isLiveAuth() || !state.user.kakao) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { syncTimer = null; syncStateNow(); }, delay == null ? 350 : delay);
  }

  /* ---------------- 피드/전광판 ---------------- */
  function pushFeed(html, cls) {
    state.feed.unshift({ html: html, cls: cls || '', at: Date.now() });
    if (state.feed.length > 40) state.feed.length = 40;
  }
  function addFeed(html, cls) {
    pushFeed(html, cls);
    persist();
  }
  function pushBillboard(text, cls) {
    state.billboard.unshift({ text: text, cls: cls || '', at: Date.now() });
    if (state.billboard.length > 10) state.billboard.length = 10;
  }

  /* ---------------- 점령 처리 ---------------- */
  function checkDominion() {
    if (state.season.dominionAt) return false;
    if (allCapturedCount() < ZONES.length) return false;
    var now = Date.now();
    state.season.dominionAt = now;
    state.season.endsAt = now + RULES.SEASON_AFTER_DOMINION_MS;
    pushBillboard('🏁 전 구역 점령 완료! 72시간 뒤 시즌이 리셋됩니다!', 'bb-alert');
    pushFeed('🏁 <b>전 구역 점령 완료!</b> 시즌 종료까지 72:00:00 카운트다운 시작', 'cap');
    pendingEvents.push({ type: 'dominion', at: now });
    return true;
  }

  function captureLand(zoneId, sid) {
    var z = state.zones[zoneId];
    var prev = z.owner;
    var curTarget = landTarget(zoneId);
    var now = Date.now();
    z.owner = sid;
    z.shieldUntil = now + RULES.SHIELD_MS;
    z.gauges = {};
    z.captures = (z.captures || 0) + 1;
    z.target = nextLandTarget(curTarget, !!prev);
    var pts = prev ? RULES.RANK_OWNED : RULES.RANK_EMPTY;
    state.schools[sid].rankPoints += pts;
    var zoneName = ZONE_MAP[zoneId].name;
    var msg = prev
      ? badgeHtml(sid) + SCHOOLS[sid].name + '가 ' + SCHOOLS[prev].name + '의 <b>' + zoneName + '</b>을(를) 뺏었다! <b>+' + pts + '점</b> (다음 목표 ' + z.target.toLocaleString() + 'P)'
      : badgeHtml(sid) + SCHOOLS[sid].name + '가 <b>' + zoneName + '</b>을(를) 점령했다! <b>+' + pts + '점</b> (다음 목표 ' + z.target.toLocaleString() + 'P)';
    pushFeed(msg, 'cap');
    pendingEvents.push({ type: 'capture', target: 'land', zoneId: zoneId, schoolId: sid, prevOwner: prev, points: pts, nextTarget: z.target, at: now });
    checkDominion();
    persist();
    return { points: pts, prevOwner: prev, nextTarget: z.target };
  }

  function captureHq(hqId, sid) {
    var h = state.hqs[hqId];
    var orig = h.originalOwner;
    var prev = h.owner;
    var now = Date.now();
    var recapture = (sid === orig && prev !== orig);
    h.owner = sid;
    h.shieldUntil = now + RULES.SHIELD_MS;
    h.gauges = {};
    var pts = recapture ? RULES.RANK_HQ_RECAPTURE : RULES.RANK_HQ_STEAL;
    state.schools[sid].rankPoints += pts;
    if (recapture) {
      pushFeed(badgeHtml(sid) + SCHOOLS[sid].name + '가 <b>본진을 재탈환</b>했다! HP 2,000 회복 <b>+' + pts + '점</b>', 'cap');
      pushBillboard('🔄 ' + SCHOOLS[sid].name + '가 ' + SCHOOLS[orig].short + ' 본진을 재탈환했습니다!', 'bb-alert');
    } else {
      pushFeed(badgeHtml(sid) + SCHOOLS[sid].name + '가 <b>' + SCHOOLS[orig].name + ' 본진을 점령</b>했다! <b>+' + pts + '점</b>', 'cap');
      pushBillboard('🚨 속보! ' + SCHOOLS[sid].name + '가 ' + SCHOOLS[orig].name + ' 본진을 점령했습니다! (+' + pts + '점)', 'bb-alert');
    }
    pendingEvents.push({
      type: 'capture', target: 'hq', hqId: hqId, zoneId: HQS[hqId].zoneId,
      schoolId: sid, prevOwner: prev, originalOwner: orig, recapture: recapture, points: pts, at: now
    });
    checkDominion();
    persist();
    return { points: pts, prevOwner: prev, recapture: recapture };
  }

  /* ---------------- 공격 / 방어 ---------------- */
  function validateRef(ref) {
    if (!ref) return { ok: false, error: '대상을 찾을 수 없어요.' };
    if (ref.type === 'land') {
      var z = state.zones[ref.id];
      if (!z) return { ok: false, error: '구역을 찾을 수 없어요.' };
      return { ok: true, obj: z, owner: z.owner, zoneId: ref.id };
    }
    var h = state.hqs[ref.id];
    if (!h) return { ok: false, error: '본진을 찾을 수 없어요.' };
    return { ok: true, obj: h, owner: h.owner, hqId: ref.id, zoneId: HQS[ref.id].zoneId };
  }

  function attack(ref, amount) {
    var u = state.user;
    if (!u.kakao) return { ok: false, error: 'login_required', message: '카카오 로그인 후 포인트를 넣을 수 있어요.' };
    if (!u.mySchool) return { ok: false, error: 'school_required', message: '먼저 내 학교를 선택해 주세요.' };
    if (!u.schoolLocked) return { ok: false, error: 'school_lock_required', message: '먼저 소속 대학을 선택하고 [이 대학으로 확정]을 눌러 주세요. 대학을 확정해야 지도 점령에 참여할 수 있어요.' };
    amount = Math.floor(Number(amount));
    if (!amount || amount <= 0) return { ok: false, message: '1P 이상 넣어 주세요.' };
    if (amount > u.balance) return { ok: false, message: '보유 포인트가 부족해요. (보유 ' + u.balance + 'P)' };
    var v = validateRef(ref);
    if (!v.ok) return v;
    var mySchool = u.mySchool;
    if (v.owner === mySchool) return { ok: false, message: '이미 우리 학교 땅이에요. 방어 포인트를 넣어 지키세요!' };
    if (isShielded(v.obj.shieldUntil)) return { ok: false, message: '🛡️ 보호막이 켜져 있어요. ' + formatDuring(v.obj.shieldUntil - Date.now()) + ' 뒤에 공격할 수 있어요.' };

    var target = ref.type === 'land' ? landTarget(ref.id) : hqTargetFor(v.obj, mySchool);
    u.balance = Math.max(0, u.balance - amount);
    u.totalContributed = (u.totalContributed || 0) + amount;
    v.obj.gauges[mySchool] = (v.obj.gauges[mySchool] || 0) + amount;
    var gauge = v.obj.gauges[mySchool];
    var result = { ok: true, captured: false, amount: amount, gauge: gauge, target: target, balance: u.balance };

    if (gauge >= target) {
      if (ref.type === 'land') {
        var c = captureLand(ref.id, mySchool);
        result.captured = true;
        result.capture = c;
      } else {
        var ch = captureHq(ref.id, mySchool);
        result.captured = true;
        result.capture = ch;
      }
    } else {
      var zoneName = ZONE_MAP[v.zoneId].name;
      var what = ref.type === 'land' ? zoneName + ' 땅' : HQS[ref.id].name;
      if (!result.captured) pushFeed(badgeHtml(mySchool) + SCHOOLS[mySchool].name + '가 <b>' + what + '</b>에 ' + amount + 'P 투입 (' + gauge.toLocaleString() + '/' + target.toLocaleString() + ')', '');
      persist();
    }
    scheduleSync();
    return result;
  }

  function defend(ref, amount) {
    var u = state.user;
    if (!u.kakao) return { ok: false, error: 'login_required', message: '카카오 로그인 후 방어할 수 있어요.' };
    if (!u.mySchool) return { ok: false, error: 'school_required', message: '먼저 내 학교를 선택해 주세요.' };
    if (!u.schoolLocked) return { ok: false, error: 'school_lock_required', message: '먼저 소속 대학을 선택하고 [이 대학으로 확정]을 눌러 주세요. 대학을 확정해야 지도 점령에 참여할 수 있어요.' };
    amount = Math.floor(Number(amount));
    if (!amount || amount <= 0) return { ok: false, message: '1P 이상 넣어 주세요.' };
    if (amount > u.balance) return { ok: false, message: '보유 포인트가 부족해요. (보유 ' + u.balance + 'P)' };
    var v = validateRef(ref);
    if (!v.ok) return v;
    var mySchool = u.mySchool;
    if (v.owner !== mySchool) return { ok: false, message: '방어는 이 땅의 주인 학교만 넣을 수 있어요.' };
    if (isShielded(v.obj.shieldUntil)) return { ok: false, message: '🛡️ 이미 보호막이 켜져 있어요. (' + formatDuring(v.obj.shieldUntil - Date.now()) + ' 남음)' };

    var attackers = gaugeList(ref.type, ref.id);
    if (!attackers.length) return { ok: false, message: '지금 공격 중인 학교가 없어요. 방어할 게 없습니다.' };

    u.balance = Math.max(0, u.balance - amount);
    u.totalContributed = (u.totalContributed || 0) + amount;
    var left = amount;
    var blocked = [];
    for (var i = 0; i < attackers.length && left > 0; i++) {
      var a = attackers[i];
      var cur = v.obj.gauges[a.schoolId] || 0;
      var cut = Math.min(cur, left);
      if (cut <= 0) continue;
      cur -= cut;
      left -= cut;
      if (cur <= 0) delete v.obj.gauges[a.schoolId]; else v.obj.gauges[a.schoolId] = cur;
      blocked.push({ schoolId: a.schoolId, removed: cut });
    }
    var zoneName = ZONE_MAP[v.zoneId].name;
    var what = ref.type === 'land' ? zoneName + ' 땅' : HQS[ref.id].name;
    var txt = blocked.map(function (b) { return SCHOOLS[b.schoolId].short + ' −' + b.removed; }).join(', ');
    pushFeed(badgeHtml(mySchool) + SCHOOLS[mySchool].name + '가 <b>' + what + '</b>을(를) 방어! ' + txt + 'P 차단' + (left > 0 ? ' (잔여 ' + left + 'P는 증발)' : ''), 'def');
    persist();
    scheduleSync();
    return { ok: true, blocked: blocked, leftover: left, amount: amount, balance: u.balance };
  }

  /* ---------------- 시즌 ---------------- */
  function seasonTick() {
    if (state.season.endsAt && Date.now() >= state.season.endsAt) {
      var n = state.season.id + 1;
      var now = Date.now();
      state.season = { id: n, startedAt: now, dominionAt: null, endsAt: null };
      Object.keys(state.zones).forEach(function (zid) { state.zones[zid] = { owner: null, shieldUntil: null, gauges: {}, target: RULES.EMPTY_TARGET, captures: 0 }; });
      Object.keys(state.hqs).forEach(function (hid) { state.hqs[hid] = { owner: state.hqs[hid].originalOwner, originalOwner: state.hqs[hid].originalOwner, shieldUntil: null, gauges: {} }; });
      Object.keys(state.schools).forEach(function (sid) { state.schools[sid] = { rankPoints: 0, hqStolen: 0 }; });
      pushBillboard('🔁 시즌 ' + n + ' 시작! 모든 땅이 초기화되었습니다!', 'bb-alert');
      pushFeed('🔁 <b>시즌 ' + n + ' 시작!</b> 서울 지도가 초기화되었다', 'cap');
      pendingEvents.push({ type: 'newseason', at: now });
      persist();
      return true;
    }
    return false;
  }

  function drainEvents() {
    var e = pendingEvents.slice();
    pendingEvents = [];
    return e;
  }

  return {
    RULES: RULES,
    SCHOOLS: SCHOOLS,
    SCHOOL_LIST: SCHOOL_LIST,
    ZONES: ZONES,
    ZONE_MAP: ZONE_MAP,
    HQS: HQS,
    HQ_LIST: HQ_LIST,
    GU_ZONES: GU_ZONES,
    load: load,
    resetDemo: resetDemo,
    getState: getState,
    getSchool: getSchool,
    getZone: getZone,
    kstDate: kstDate,
    formatDuring: formatDuring,
    relativeTime: relativeTime,
    badgeHtml: badgeHtml,
    // 조회
    isShielded: isShielded,
    zoneShieldLeft: zoneShieldLeft,
    hqShieldLeft: hqShieldLeft,
    landTarget: landTarget,
    nextLandTarget: nextLandTarget,
    hqTargetFor: hqTargetFor,
    hqHp: hqHp,
    gaugeList: gaugeList,
    isContestedZone: isContestedZone,
    ownedZoneCount: ownedZoneCount,
    hqStolenCount: hqStolenCount,
    allCapturedCount: allCapturedCount,
    ranking: ranking,
    // 사용자
    isRoundLimited: isRoundLimited,
    roundLimit: roundLimit,
    dailyCap: dailyCap,
    roundsLeft: roundsLeft,
    isLoggedIn: isLoggedIn,
    startRound: startRound,
    awardPoints: awardPoints,
    completeRound: completeRound,
    saveActiveQuiz: saveActiveQuiz,
    loadActiveQuiz: loadActiveQuiz,
    clearActiveQuiz: clearActiveQuiz,
    loginKakao: loginKakao,
    applySession: applySession,
    applyServerUser: applyServerUser,
    clearSessionLocal: clearSessionLocal,
    setSchool: setSchool,
    confirmSchool: confirmSchool,
    canParticipate: canParticipate,
    syncStateNow: syncStateNow,
    scheduleSync: scheduleSync,
    sendSchoolCode: sendSchoolCode,
    verifySchoolCode: verifySchoolCode,
    enterGifticon: enterGifticon,
    // 액션
    attack: attack,
    defend: defend,
    seasonTick: seasonTick,
    drainEvents: drainEvents,
    addFeed: addFeed,
    persist: persist
  };
})();
