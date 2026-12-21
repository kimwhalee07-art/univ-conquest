/* =========================================================
   대학점령 문제 은행 — 문제당 10초 · 3문제, 4개 장르 혼합, 전 문항 4지선다
   - 명확한 난이도 계단: 하(10P 입문) < 중(20P 집중) < 상(30P 변별력 고난도)
   - 각 단계별(하·중·상) 2,000개 이상 고유 개별 문제 생성 가능
     (사칙연산·비율/퍼센트·시간/속력/거리·날짜/요일·도형/넓이/각도·경우의 수/확률·
      수열/규칙/문자추론·논리 함정·어문 규정/외래어/사자성어·경제/역사/과학/지리/IT/시사)
   ========================================================= */
window.QuizBank = (function () {
  'use strict';

  var DIFF = {
    hard: { key: 'hard', name: '상', icon: '🔥', points: 30 },
    mid: { key: 'mid', name: '중', icon: '⚡', points: 20 },
    easy: { key: 'easy', name: '하', icon: '🌱', points: 10 }
  };

  var RECENT_KEY = 'univ_conquest_recent_q_v1';   // 레거시 호환: 마지막 60개 문제 텍스트
  var RECENT_MAX = 60;
  var STATE_KEY = 'univ_conquest_qdedupe_v2';     // 유저별 출제 이력(정적 덱 + 동적 최근키)
  var GLOBAL_RECENT_MAX = 500;                    // 최근 출제 정규화 키 전역 기억(≥300)
  var DYN_BUCKET_MAX = 800;                       // 동적 장르·난이도별 최근 키 기억(≥300)
  var STATIC_COOL = 12;                           // 정적 덱 한 바퀴 소진 후 리셋 시 직전 마지막 N개
  var DYN_RETRY = 90;                             // 동적 중복 회피 최대 재시도
  var DYN_FALLBACK_KEEP = 300;                    // 동적 버킷 폴백 리셋 시 보존할 최근 키

  var recentPrompts = [];       // 레거시 recent (prompt text, 60개)
  var lastGenre = null;
  var lastSubType = null;
  var qstate = { v: 2, decks: {}, dyn: {}, recent: [] };
  var legacyRecentSeed = [];    // v2 최초 마이그레이션용: 기존 recent 60개
  var memStore = null;
  var lastStateSaveAt = 0;
  var stats = { staticResets: 0, dynResets: 0, dynFallbacks: 0 };

  function storageGet(k) {
    try { if (typeof localStorage !== 'undefined' && localStorage) return localStorage.getItem(k); } catch (e) { /* ignore */ }
    return memStore && memStore[k] != null ? memStore[k] : null;
  }
  function storageSet(k, v) {
    try { if (typeof localStorage !== 'undefined' && localStorage) { localStorage.setItem(k, v); return; } } catch (e) { /* ignore */ }
    if (!memStore) memStore = {};
    memStore[k] = v;
  }
  function normText(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function sigHash(str) {
    // 2×32bit (FNV-1a + djb2) → base36 ~13자. 정규화 키 충돌 최소화.
    var h1 = 2166136261, h2 = 5381;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      h1 ^= c; h1 = Math.imul(h1, 16777619);
      h2 = (Math.imul(h2, 33) + c) | 0;
    }
    return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
  }
  function promptKey(p) { return sigHash('p|' + normText(p)); }
  function dynKeyFor(genre, diff, q) {
    var ansTxt = q && q.options && q.answer != null ? normText(q.options[q.answer]) : '';
    return sigHash('d|' + genre + '|' + diff + '|' + normText(q ? q.prompt : '') + '|' + ansTxt);
  }

  function defaultState() { return { v: 2, decks: {}, dyn: {}, recent: [] }; }
  function sanitizeState(s) {
    if (!s || typeof s !== 'object' || s.v !== 2) return null;
    return {
      v: 2,
      decks: (s.decks && typeof s.decks === 'object') ? s.decks : {},
      dyn: (s.dyn && typeof s.dyn === 'object') ? s.dyn : {},
      recent: Array.isArray(s.recent) ? s.recent.slice(-GLOBAL_RECENT_MAX) : []
    };
  }
  function saveState() {
    try { storageSet(STATE_KEY, JSON.stringify(qstate)); } catch (e) { /* ignore */ }
  }
  function persistState(force) {
    var now = Date.now ? Date.now() : 0;
    if (force || now - lastStateSaveAt > 250) {
      lastStateSaveAt = now;
      saveState();
    }
  }
  function saveRecent() {
    try { storageSet(RECENT_KEY, JSON.stringify(recentPrompts.slice(-RECENT_MAX))); } catch (e) { /* ignore */ }
  }

  function pushRecentKey(k) {
    if (!k) return;
    var i = qstate.recent.indexOf(k);
    if (i >= 0) qstate.recent.splice(i, 1);
    qstate.recent.push(k);
    if (qstate.recent.length > GLOBAL_RECENT_MAX) qstate.recent = qstate.recent.slice(-GLOBAL_RECENT_MAX);
  }
  function recordPrompt(p) {
    if (!p) return;
    var idx = recentPrompts.indexOf(p);
    if (idx >= 0) recentPrompts.splice(idx, 1);
    recentPrompts.push(p);
    if (recentPrompts.length > RECENT_MAX) recentPrompts = recentPrompts.slice(-RECENT_MAX);
    saveRecent();
    pushRecentKey(promptKey(p));
  }

  function loadState() {
    qstate = defaultState();
    var loaded = null;
    var raw = storageGet(STATE_KEY);
    if (raw) {
      try { loaded = sanitizeState(JSON.parse(raw)); } catch (e) { loaded = null; }
    }
    if (loaded) qstate = loaded;
    var lraw = storageGet(RECENT_KEY);
    recentPrompts = [];
    legacyRecentSeed = [];
    if (lraw) {
      try {
        var arr = JSON.parse(lraw);
        if (Array.isArray(arr)) {
          recentPrompts = arr.slice(-RECENT_MAX);
          legacyRecentSeed = recentPrompts.slice();
        }
      } catch (e) { /* ignore */ }
    }
    if (!loaded && recentPrompts.length) {
      // 기존(v1) 최근 이력을 새 전역 최근 키에 시드 → 이미 본 문제 바로 재출제 방지
      for (var i = 0; i < recentPrompts.length; i++) pushRecentKey(promptKey(recentPrompts[i]));
      saveState();
    }
  }
  loadState();
  function legacySeedMap() {
    var m = {};
    for (var i = 0; i < legacyRecentSeed.length; i++) m[normText(legacyRecentSeed[i])] = 1;
    return m;
  }

  /* ---------- 정적 문제 덱 (한 바퀴 다 돌기 전까지 재출제 0) ---------- */
  function newDeck(bucket, prompts) {
    var seed = legacyRecentSeed.length ? legacySeedMap() : null;
    var fresh = [], cool = [];
    for (var i = 0; i < prompts.length; i++) {
      if (seed && seed[normText(prompts[i])]) cool.push(i); else fresh.push(i);
    }
    var d = { order: shuffle(fresh).concat(shuffle(cool)), pos: 0, cycle: 1, last: [] };
    qstate.decks[bucket] = d;
    return d;
  }
  function resetDeck(bucket, prompts, prev) {
    var n = prompts.length;
    var coolN = Math.min(STATIC_COOL, Math.floor(n / 4));
    var prevLast = (prev && Array.isArray(prev.last)) ? prev.last.slice(-coolN) : [];
    var coolMap = {};
    for (var c = 0; c < prevLast.length; c++) coolMap[prevLast[c]] = 1;
    var rest = [];
    for (var i = 0; i < n; i++) if (!coolMap[i]) rest.push(i);
    // 직전 마지막 N개는 새 덱의 맨 뒤로 배치 → 최대 간격 확보
    var d = { order: shuffle(rest).concat(shuffle(prevLast)), pos: 0, cycle: (prev && prev.cycle ? prev.cycle + 1 : 1), last: [] };
    qstate.decks[bucket] = d;
    stats.staticResets++;
    return d;
  }
  function drawStaticIdx(bucket, prompts, usedMap) {
    var d = qstate.decks[bucket];
    if (!d || !Array.isArray(d.order) || d.order.length !== prompts.length || typeof d.pos !== 'number') {
      d = newDeck(bucket, prompts);
    }
    for (var guard = 0; guard < prompts.length + 2; guard++) {
      if (d.pos >= d.order.length) d = resetDeck(bucket, prompts, d);
      var idx = d.order[d.pos++];
      if (!Array.isArray(d.last)) d.last = [];
      d.last.push(idx);
      if (d.last.length > 64) d.last = d.last.slice(-64);
      if (usedMap && usedMap[normText(prompts[idx])]) continue; // 같은 판 내 중복 차단
      return idx;
    }
    return d.order[Math.max(0, d.pos - 1)];
  }

  function staticPool(genre, diff) {
    var arr = genre === 'spelling' ? (SPELLING[diff] || SPELLING.mid)
      : (genre === 'trivia' ? (TRIVIA[diff] || TRIVIA.mid) : (LOGIC[diff] || LOGIC.mid));
    return arr.map(function (it) { return it.q; });
  }
  function staticRemaining(genre, diff) {
    var bucket = genre + ':' + diff;
    var d = qstate.decks[bucket];
    var pool = staticPool(genre, diff);
    if (!d || !Array.isArray(d.order) || d.order.length !== pool.length) return pool.length;
    return Math.max(0, d.order.length - d.pos);
  }
  function allStaticExhausted(diff) {
    return staticRemaining('spelling', diff) === 0 && staticRemaining('trivia', diff) === 0 && staticRemaining('logic', diff) === 0;
  }
  function resetTierStaticDecks(diff) {
    ['spelling', 'trivia', 'logic'].forEach(function (g) {
      var bucket = g + ':' + diff;
      var pool = staticPool(g, diff);
      var prev = qstate.decks[bucket];
      if (prev && Array.isArray(prev.order) && prev.order.length === pool.length) resetDeck(bucket, pool, prev);
      else newDeck(bucket, pool);
    });
  }

  /* ---------- 동적 문제 최근 키 ---------- */
  function dynArr(bucket) {
    if (!Array.isArray(qstate.dyn[bucket])) qstate.dyn[bucket] = [];
    return qstate.dyn[bucket];
  }
  function dynHas(bucket, key) {
    var arr = qstate.dyn[bucket];
    return !!arr && arr.indexOf(key) >= 0;
  }
  function dynPush(bucket, key) {
    var arr = dynArr(bucket);
    var i = arr.indexOf(key);
    if (i >= 0) arr.splice(i, 1);
    arr.push(key);
    if (arr.length > DYN_BUCKET_MAX) arr.splice(0, arr.length - DYN_BUCKET_MAX);
  }
  function dynFallbackReset(bucket) {
    var arr = dynArr(bucket);
    if (arr.length > DYN_FALLBACK_KEEP) arr.splice(0, arr.length - DYN_FALLBACK_KEEP);
    stats.dynResets++;
    stats.dynFallbacks++;
  }

  function cryptoRand() {
    try {
      if (typeof window !== 'undefined' && window.crypto && window.crypto.getRandomValues) {
        var buf = new Uint32Array(1);
        window.crypto.getRandomValues(buf);
        return buf[0] / 4294967296;
      }
    } catch (e) { /* fallback */ }
    return Math.random();
  }
  function rint(a, b) { return Math.floor(cryptoRand() * (b - a + 1)) + a; }
  function pick(arr) { return arr[Math.floor(cryptoRand() * arr.length)]; }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(cryptoRand() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  function makeNumOptions(ans, traps, suffix) {
    suffix = suffix || '';
    var set = [ans];
    var cand = (traps || []).slice();
    if (Math.abs(ans) >= 10000) {
      cand.push(ans + 2000, ans - 2000, ans + 5000, ans - 5000, ans + 4000, ans - 4000, ans + 1000, ans - 1000);
    } else if (Math.abs(ans) >= 1000) {
      cand.push(ans + 100, ans - 100, ans + 200, ans - 200, ans + 10, ans - 10, ans + 20, ans - 20);
    } else {
      cand.push(ans + 10, ans - 10, ans + 20, ans - 20, ans + 2, ans - 2, ans + 4, ans - 4, ans + 1, ans - 1, ans + 5, ans - 5, ans + 12, ans - 12);
    }
    cand = shuffle(cand);
    for (var i = 0; i < cand.length && set.length < 4; i++) {
      var v = Math.round(cand[i]);
      if (!isFinite(v) || v < 0 || set.indexOf(v) >= 0) continue;
      set.push(v);
    }
    var step = Math.abs(ans) >= 10000 ? 3000 : (Math.abs(ans) >= 1000 ? 100 : 3);
    var k = 1;
    while (set.length < 4) {
      var nv = ans + k * step;
      if (set.indexOf(nv) < 0) set.push(nv);
      k++;
    }
    var opts = shuffle(set);
    return {
      options: opts.map(function (v) { return fmt(v) + suffix; }),
      answer: opts.indexOf(ans),
      answerNum: ans
    };
  }

  /* =========================================================
     1. 계산 · 수리 (arith) — 하 < 중 < 상, 단계별 수천 개 고유 문제
     ========================================================= */
  function makeArith(diff) {
    var a, b, c, d, ans, prompt, traps = [], suffix = '', sub = '10초 안에 정확히 계산하라!';
    if (diff === 'easy') {
      // 하(10P): 입문 — 10초 안에 부담 없이 풀리는 기본 사칙연산 · 퍼센트 · 거리 · 넓이
      var t = rint(1, 7);
      if (t === 1) {
        a = rint(12, 89); b = rint(11, 89);
        ans = a + b; prompt = a + ' + ' + b + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, ans + 1, ans - 1];
      } else if (t === 2) {
        a = rint(41, 99); b = rint(11, Math.min(49, a - 10));
        ans = a - b; prompt = a + ' − ' + b + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, ans + 1, ans - 1];
      } else if (t === 3) {
        a = rint(11, 29); b = rint(3, 9);
        ans = a * b; prompt = a + ' × ' + b + ' = ?';
        traps = [ans + b, ans - b, ans + 10, ans - 10, ans + 2];
      } else if (t === 4) {
        d = rint(3, 9); b = rint(6, 24); a = d * b;
        ans = b; prompt = a + ' ÷ ' + d + ' = ?';
        traps = [ans + 1, ans - 1, ans + 2, ans - 2, ans + 3, ans + 10];
      } else if (t === 5) {
        var p = pick([5, 10, 15, 20, 25, 30, 40, 50, 60, 75]);
        var base = rint(2, 40) * 20;
        ans = Math.round(base * p / 100);
        prompt = fmt(base) + '의 ' + p + '% = ?';
        traps = [ans + 10, ans - 10, ans + 5, ans - 5, ans * 2];
      } else if (t === 6) {
        a = pick([24, 30, 32, 36, 40, 45, 48, 50, 54, 60, 64, 70, 72, 75, 80, 90, 96, 100, 108, 110, 120]);
        b = rint(2, 9);
        ans = a * b; suffix = 'km';
        prompt = '시속 ' + a + 'km로 ' + b + '시간 이동한 거리는?';
        traps = [ans + a, ans - a, ans + 20, ans - 20, ans + 10];
      } else {
        a = rint(4, 24); b = rint(3, 20);
        if (cryptoRand() < 0.5) {
          ans = a * b;
          prompt = '가로 ' + a + ', 세로 ' + b + '인 직사각형의 넓이는?';
          traps = [(a + b) * 2, ans + a, ans - b, ans + 4, ans - 4];
        } else {
          ans = (a + b) * 2;
          prompt = '가로 ' + a + ', 세로 ' + b + '인 직사각형의 둘레는?';
          traps = [a + b, a * b, ans + 2, ans - 2, ans + 4];
        }
      }
      return { genre: 'arith', genreLabel: '🧮 수리·암산', type: 'choice', prompt: prompt, sub: sub, options: null, answer: 0, tip: '', _ans: ans, _traps: traps, _suffix: suffix, _subType: 'arith-easy-k' + t };
    } else if (diff === 'mid') {
      // 중(20P): 집중해야 풀리는 2단계 복합 연산 · 두 자리 곱셈 · 나눗셈 결합 · 할인 역산 · 도형
      var t2 = rint(1, 8);
      if (t2 === 1) {
        a = rint(11, 29); b = rint(4, 9); c = rint(12, 60);
        ans = a * b + c; prompt = '(' + a + ' × ' + b + ') + ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, a * b - c];
      } else if (t2 === 2) {
        a = rint(13, 32); b = rint(5, 9); c = rint(14, 56);
        while (a * b - c < 20) a += 2;
        ans = a * b - c; prompt = '(' + a + ' × ' + b + ') − ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, ans + 20];
      } else if (t2 === 3) {
        a = rint(12, 29); b = rint(11, 19);
        ans = a * b; prompt = a + ' × ' + b + ' = ?';
        traps = [ans + 10, ans - 10, ans + a, ans - b, ans + 20];
      } else if (t2 === 4) {
        d = rint(6, 13); b = rint(12, 29); c = rint(11, 48); a = d * b;
        ans = b + c; prompt = fmt(a) + ' ÷ ' + d + ' + ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, ans + 4];
      } else if (t2 === 5) {
        var p2 = pick([15, 25, 30, 35, 40, 45, 55, 65, 70, 80]);
        var base2 = rint(6, 30) * 20;
        ans = Math.round(base2 * p2 / 100);
        prompt = fmt(base2) + '의 ' + p2 + '% = ?';
        traps = [ans + 10, ans - 10, ans + 5, ans - 5, Math.round(base2 * (p2 + 5) / 100)];
      } else if (t2 === 6) {
        var disc = pick([10, 15, 20, 25, 30, 40, 50]);
        var orig = rint(4, 60) * 2000;
        var sale = Math.round(orig * (100 - disc) / 100);
        ans = orig; suffix = '원';
        prompt = disc + '% 할인 후 ' + fmt(sale) + '원일 때 원가는?';
        traps = [Math.round(sale * (100 + disc) / 100), orig + 4000, orig - 4000, orig + 5000, orig - 5000];
      } else if (t2 === 7) {
        a = rint(6, 24) * 2; b = rint(5, 21);
        ans = Math.round(a * b / 2);
        prompt = '밑변 ' + a + ', 높이 ' + b + '인 삼각형의 넓이는?';
        traps = [a * b, ans + a, ans - b, ans + 4, ans - 4];
      } else {
        var spd = pick([30, 40, 45, 50, 60, 70, 80, 90, 100, 110, 120]);
        var mins = pick([20, 30, 40, 45, 60, 75, 90, 120, 150, 180, 240]);
        var tries = 0;
        while ((spd * mins) % 60 !== 0 && tries++ < 30) mins = pick([30, 60, 90, 120, 150, 180, 240]);
        var dist = (spd * mins) / 60;
        ans = dist; suffix = 'km';
        prompt = '시속 ' + spd + 'km로 ' + mins + '분 이동한 거리는?';
        traps = [ans + 10, ans - 10, ans + 15, ans - 15, ans + 20];
      }
      return { genre: 'arith', genreLabel: '🧮 수리·암산', type: 'choice', prompt: prompt, sub: sub, options: null, answer: 0, tip: '', _ans: ans, _traps: traps, _suffix: suffix, _subType: 'arith-mid-k' + t2 };
    } else {
      // 상(30P): 10초 변별력 고난도 — 복합 사칙 · 두 자리 나눗셈 · 역산 · 제곱차 · 중복 할인 · 조합
      var t3 = rint(1, 7);
      if (t3 === 1) {
        a = rint(17, 39); b = rint(12, 19); c = rint(55, 185);
        while (a * b - c < 50) a += 4;
        ans = a * b - c; prompt = '(' + a + ' × ' + b + ') − ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 20, ans - 20, ans + 4, ans - 4];
      } else if (t3 === 2) {
        a = rint(240, 560); b = rint(11, 19); c = rint(8, 14);
        while (a - b * c < 30) a += 60;
        ans = a - b * c; prompt = a + ' − ' + b + ' × ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 20, ans - 20, ans + 4, ans - 4];
      } else if (t3 === 3) {
        d = rint(11, 18); b = rint(18, 42); c = rint(17, 58); a = d * b;
        var minus = cryptoRand() < 0.35 && b > c + 8;
        ans = minus ? (b - c) : (b + c);
        prompt = fmt(a) + ' ÷ ' + d + (minus ? ' − ' : ' + ') + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, ans + 4, ans - 4];
      } else if (t3 === 4) {
        var inc = cryptoRand() < 0.35;
        if (inc) {
          var pInc = pick([10, 20, 25, 50]);
          var origI = rint(20, 150) * 1000;
          var afterI = Math.round(origI * (100 + pInc) / 100);
          ans = origI; suffix = '원';
          prompt = pInc + '% 인상 후 ' + fmt(afterI) + '원일 때 원가는?';
          traps = [Math.round(afterI * (100 - pInc) / 100), origI + 4000, origI - 4000, origI + 6000];
        } else {
          var pDec = pick([15, 20, 25, 30, 40, 50]);
          var origD = rint(20, 150) * 1000;
          var saleD = Math.round(origD * (100 - pDec) / 100);
          ans = origD; suffix = '원';
          prompt = pDec + '% 할인 후 ' + fmt(saleD) + '원일 때 원가는?';
          traps = [Math.round(saleD * (100 + pDec) / 100), origD + 4000, origD - 4000, origD + 5000, origD - 5000];
        }
      } else if (t3 === 5) {
        b = rint(11, 45); var gap = rint(2, 20); a = b + gap;
        ans = a * a - b * b; prompt = a + '² − ' + b + '² = ?';
        traps = [gap * gap, ans + 10, ans - 10, ans + 20, ans - 20];
      } else if (t3 === 6) {
        var midN = rint(15, 400);
        var sum3 = midN * 3;
        ans = midN + 1;
        prompt = '연속한 세 자연수의 합이 ' + sum3 + '일 때 가장 큰 수는?';
        traps = [midN, midN + 2, midN - 1, midN + 3];
      } else {
        if (cryptoRand() < 0.5) {
          var n = rint(6, 60);
          ans = Math.round(n * (n - 1) / 2); suffix = '가지';
          prompt = n + '명 중 대표 2명을 뽑는 경우의 수는?';
          traps = [n * (n - 1), ans + n, ans - 2, ans + 3, n * 2];
        } else {
          var hn = rint(5, 40);
          ans = hn * (hn - 1) / 2; suffix = '번';
          prompt = hn + '명이 서로 한 번씩 악수하면 총 몇 번일까?';
          traps = [hn * (hn - 1), ans + hn, ans - 2, ans + 3, hn * 2];
        }
      }
      return { genre: 'arith', genreLabel: '🧮 수리·암산', type: 'choice', prompt: prompt, sub: sub, options: null, answer: 0, tip: '', _ans: ans, _traps: traps, _suffix: suffix, _subType: 'arith-hard-k' + t3 };
    }
  }
  function finalizeNum(q) {
    var o = makeNumOptions(q._ans, q._traps, q._suffix);
    return {
      genre: q.genre, genreLabel: q.genreLabel, type: q.type, subType: q._subType,
      prompt: q.prompt, sub: q.sub, options: o.options, answer: o.answer,
      tip: '정답은 ' + fmt(q._ans) + (q._suffix || '')
    };
  }

  /* =========================================================
     2. 수열 · 논리 · 추론 (puzzle) — 하 < 중 < 상, 단계별 수백~수천 개
     ========================================================= */
  var DAYS = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일'];
  var ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  var LOGIC = {
    easy: [
      { q: '달리기에서 2등을 추월하면 나는 몇 등일까?', opts: ['2등', '1등', '3등', '4등'], tip: '2등 자리를 차지하므로 2등' },
      { q: '100m 직선 길 한쪽에 10m 간격으로(양 끝 포함) 나무를 심으면?', opts: ['11그루', '10그루', '9그루', '12그루'], tip: '100÷10+1 = 11그루' },
      { q: '연못 수련이 매일 2배로 커져 20일째 가득 찬다면, 절반을 덮는 날은?', opts: ['19일째', '10일째', '15일째', '18일째'], tip: '하루 전인 19일째에 절반' },
      { q: '기계 5대가 5분에 물건 5개를 만들면, 100대가 100개를 만드는 시간은?', opts: ['5분', '100분', '20분', '1분'], tip: '기계 1대당 5분에 1개 → 5분' },
      { q: '양초 10개가 켜져 있는데 3개를 껐다. 마지막에 남는 양초는 몇 개?', opts: ['3개', '7개', '10개', '0개'], tip: '켜진 7개는 다 녹고 끈 3개만 남는다' },
      { q: '1년 12개월 중 28일이 들어 있는 달은 모두 몇 달일까?', opts: ['12달', '1달', '2달', '11달'], tip: '모든 달에 28일이 들어 있다' },
      { q: '주사위 하나를 던져 짝수 눈이 나올 확률은?', opts: ['1/2', '1/3', '1/6', '2/3'], tip: '2, 4, 6 → 3/6 = 1/2' },
      { q: '동전 2개를 동시에 던져 모두 앞면이 나올 확률은?', opts: ['1/4', '1/2', '1/3', '3/4'], tip: '1/2 × 1/2 = 1/4' },
      { q: '정사각형의 한 변을 2배로 늘리면 넓이는 몇 배가 될까?', opts: ['4배', '2배', '6배', '8배'], tip: '2² = 4배' },
      { q: '30을 1/2로 나누고 10을 더하면?', opts: ['70', '25', '40', '65'], tip: '30÷0.5+10 = 70' },
      { q: '사과 5개 중 3개를 내가 집어 갔다면 내가 가진 사과는 몇 개?', opts: ['3개', '2개', '5개', '0개'], tip: '내가 집어 간 3개' },
      { q: '시계 바늘이 3시 정각을 가리킬 때 시침과 분침이 이루는 각도는?', opts: ['90도', '60도', '120도', '45도'], tip: '1시간=30도 → 3×30=90도' },
      { q: '삼각형의 세 내각의 합은 몇 도일까?', opts: ['180도', '360도', '90도', '270도'], tip: '삼각형 내각의 합 = 180도' },
      { q: '사각형의 네 내각의 합은 몇 도일까?', opts: ['360도', '180도', '540도', '270도'], tip: '사각형 내각의 합 = 360도' },
      { q: '정오각형의 다섯 내각의 합은 몇 도일까?', opts: ['540도', '360도', '720도', '450도'], tip: '(5−2)×180 = 540도' },
      { q: '1시간 45분은 모두 몇 분일까?', opts: ['105분', '95분', '115분', '145분'], tip: '60+45 = 105분' },
      { q: '2.5km는 모두 몇 미터(m)일까?', opts: ['2,500m', '250m', '25,000m', '2,050m'], tip: '1km = 1,000m' },
      { q: '1부터 10까지 자연수를 모두 더하면?', opts: ['55', '45', '50', '65'], tip: '10×11÷2 = 55' },
      { q: '10 이하의 자연수 중 소수(prime number)는 모두 몇 개?', opts: ['4개', '3개', '5개', '6개'], tip: '2, 3, 5, 7 → 4개' },
      { q: '짝수와 홀수를 더한 결과는 항상 무엇일까?', opts: ['홀수', '짝수', '소수', '0'], tip: '짝수+홀수 = 항상 홀수' },
      { q: '홀수와 홀수를 곱한 결과는 항상 무엇일까?', opts: ['홀수', '짝수', '합성수', '음수'], tip: '홀수×홀수 = 항상 홀수' },
      { q: '1부터 20까지의 자연수 중 3의 배수는 모두 몇 개?', opts: ['6개', '5개', '7개', '8개'], tip: '3, 6, 9, 12, 15, 18 → 6개' },
      { q: '정삼각형의 한 내각의 크기는 몇 도일까?', opts: ['60도', '45도', '90도', '120도'], tip: '180÷3 = 60도' },
      { q: '정육각형의 한 내각의 크기는 몇 도일까?', opts: ['120도', '108도', '90도', '135도'], tip: '720÷6 = 120도' },
      { q: '한 변이 5cm인 정사각형의 둘레는?', opts: ['20cm', '25cm', '15cm', '10cm'], tip: '5×4 = 20cm' },
      { q: '반지름이 7cm인 원의 지름은?', opts: ['14cm', '7cm', '21cm', '49cm'], tip: '지름 = 반지름×2 = 14cm' },
      { q: '하루 24시간은 모두 몇 분일까?', opts: ['1,440분', '1,200분', '1,640분', '864분'], tip: '24×60 = 1,440분' },
      { q: '주사위 하나를 던져 5 이상이 나올 확률은?', opts: ['1/3', '1/2', '1/6', '2/3'], tip: '5, 6 → 2/6 = 1/3' },
      { q: '500원짜리 동전 7개와 100원짜리 동전 4개를 합치면 얼마?', opts: ['3,900원', '3,500원', '4,100원', '3,400원'], tip: '3500+400 = 3,900원' }
    ],
    mid: [
      { q: '방망이와 공 합쳐 11,000원, 방망이가 공보다 10,000원 비싸면 공은?', opts: ['500원', '1,000원', '1,500원', '2,000원'], tip: '500원 + 10,500원 = 11,000원' },
      { q: '시속 60km로 갔다가 시속 40km로 돌아올 때 왕복 평균 속력은?', opts: ['시속 48km', '시속 50km', '시속 45km', '시속 52km'], tip: '조화평균 2×60×40/(60+40)=48' },
      { q: '정가에서 20% 올린 뒤 다시 20% 내리면 원래 정가 대비 변화는?', opts: ['4% 하락', '변동 없음', '2% 하락', '4% 상승'], tip: '1.2×0.8=0.96 → 4% 하락' },
      { q: '두 주사위를 동시에 던져 눈의 합이 7이 될 확률은?', opts: ['1/6', '1/7', '1/12', '5/36'], tip: '6/36 = 1/6' },
      { q: 'A는 6시간, B는 3시간 걸리는 일을 함께 하면 몇 시간?', opts: ['2시간', '4.5시간', '1.5시간', '2.5시간'], tip: '1/(1/6+1/3) = 2시간' },
      { q: '연속한 세 자연수의 합이 111일 때 가장 큰 수는?', opts: ['38', '37', '39', '41'], tip: '36+37+38=111 → 38' },
      { q: '정육면체 한 모서리를 2배로 늘리면 부피는 몇 배가 될까?', opts: ['8배', '4배', '6배', '16배'], tip: '2³ = 8배' },
      { q: '1부터 100까지 자연수 중 숫자 9는 총 몇 번 쓰일까?', opts: ['20번', '19번', '10번', '18번'], tip: '일의 자리 10번 + 십의 자리 10번 = 20번' },
      { q: '‘모든 A는 B이다’가 참일 때 반드시 참인 명제는?', opts: ['B가 아니면 A가 아니다', '모든 B는 A이다', 'A가 아니면 B가 아니다', '어떤 B도 A가 아니다'], tip: '원명제와 대우(¬B→¬A)는 동치' },
      { q: '서로 다른 동전 3개를 던져 앞면이 정확히 2개 나올 확률은?', opts: ['3/8', '1/4', '1/2', '1/8'], tip: '₃C₂ / 8 = 3/8' },
      { q: '정가에서 10% 올린 뒤 다시 10% 내리면 원래 정가 대비 변화는?', opts: ['1% 하락', '변동 없음', '2% 하락', '1% 상승'], tip: '1.1×0.9=0.99 → 1% 하락' },
      { q: '두 주사위를 동시에 던져 같은 눈(더블)이 나올 확률은?', opts: ['1/6', '1/12', '1/36', '1/3'], tip: '6/36 = 1/6' },
      { q: '1부터 100까지 자연수를 모두 더하면 얼마일까?', opts: ['5,050', '5,000', '4,950', '5,500'], tip: '100×101÷2 = 5,050' },
      { q: '시계가 4시 30분을 가리킬 때 시침과 분침이 이루는 작은 각도는?', opts: ['45도', '60도', '30도', '50도'], tip: '시침 135도, 분침 180도 → 45도' },
      { q: '4명이 서로 한 번씩 악수하면 총 몇 번의 악수가 일어날까?', opts: ['6번', '8번', '12번', '4번'], tip: '₄C₂ = 6번' },
      { q: '6명이 서로 한 번씩 악수하면 총 몇 번의 악수가 일어날까?', opts: ['15번', '12번', '18번', '30번'], tip: '₆C₂ = 15번' },
      { q: '12와 18의 최소공배수는 얼마일까?', opts: ['36', '6', '54', '72'], tip: 'LCM(12, 18) = 36' },
      { q: '24와 36의 최대공약수는 얼마일까?', opts: ['12', '6', '18', '8'], tip: 'GCD(24, 36) = 12' },
      { q: '20 이하의 자연수 중 소수는 모두 몇 개일까?', opts: ['8개', '7개', '9개', '6개'], tip: '2,3,5,7,11,13,17,19 → 8개' },
      { q: '시속 72km는 초속 몇 미터(m/s)일까?', opts: ['20m/s', '18m/s', '24m/s', '15m/s'], tip: '72,000÷3,600 = 20m/s' },
      { q: '시속 36km는 초속 몇 미터(m/s)일까?', opts: ['10m/s', '12m/s', '8m/s', '15m/s'], tip: '36,000÷3,600 = 10m/s' },
      { q: '원의 반지름을 3배로 늘리면 원의 넓이는 몇 배가 될까?', opts: ['9배', '3배', '6배', '27배'], tip: '3² = 9배' },
      { q: '3명(A, B, C)을 한 줄로 세우는 경우의 수는?', opts: ['6가지', '3가지', '9가지', '12가지'], tip: '3! = 6가지' },
      { q: '4명을 한 줄로 세우는 경우의 수는?', opts: ['24가지', '12가지', '16가지', '36가지'], tip: '4! = 24가지' },
      { q: '직각삼각형의 빗변이 아닌 두 변이 3과 4일 때 빗변의 길이는?', opts: ['5', '6', '7', '5.5'], tip: '√(3²+4²) = 5' },
      { q: '직각삼각형의 빗변이 아닌 두 변이 5와 12일 때 빗변의 길이는?', opts: ['13', '14', '15', '17'], tip: '√(5²+12²) = 13' },
      { q: '동전 3개를 동시에 던져 적어도 하나는 앞면이 나올 확률은?', opts: ['7/8', '3/4', '1/2', '5/8'], tip: '1 − (1/2)³ = 7/8' },
      { q: '연속한 다섯 자연수의 합이 100일 때 가장 작은 수는?', opts: ['18', '19', '20', '17'], tip: '18+19+20+21+22 = 100' },
      { q: 'A는 10시간, B는 15시간 걸리는 일을 함께 하면 몇 시간?', opts: ['6시간', '12.5시간', '5시간', '7.5시간'], tip: '1/(1/10+1/15) = 6시간' },
      { q: '50 이하 자연수 중 7의 배수는 모두 몇 개일까?', opts: ['7개', '6개', '8개', '9개'], tip: '7×7=49 → 7개' }
    ],
    hard: [
      { q: '10% 소금물 200g에 물 50g을 더 넣으면 농도는 몇 %?', opts: ['8%', '7.5%', '8.5%', '6%'], tip: '소금 20g ÷ 250g = 8%' },
      { q: '3명이 가위바위보를 한 번 해 비길 확률은?', opts: ['1/3', '1/9', '2/9', '1/2'], tip: '(모두 같음 3 + 모두 다름 6)/27 = 1/3' },
      { q: '2¹⁰에서 2⁹을 빼면 얼마일까?', opts: ['512', '2', '256', '1,022'], tip: '1024−512 = 512 (=2⁹)' },
      { q: '1~20 정수 중 2의 배수도 3의 배수도 아닌 수의 개수는?', opts: ['7개', '6개', '8개', '9개'], tip: '1,5,7,11,13,17,19 → 7개' },
      { q: '시속 3km로 등산하고 같은 길을 시속 6km로 하산할 때 평균 속력은?', opts: ['시속 4km', '시속 4.5km', '시속 5km', '시속 3.5km'], tip: '2×3×6/(3+6) = 4km/h' },
      { q: '원가에 25% 이익을 붙여 정가를 매긴 뒤 20% 할인해 팔면 손익은?', opts: ['본전(0%)', '5% 이익', '5% 손해', '4% 손해'], tip: '1.25×0.8 = 1.00 (본전)' },
      { q: '빨간 공 3개, 파란 공 2개 중 2개를 뽑을 때 모두 빨간 공일 확률은?', opts: ['3/10', '9/25', '2/5', '1/5'], tip: '(3×2)/(5×4) = 6/20 = 3/10' },
      { q: 'A는 12시간, B는 4시간 걸리는 일을 함께 하면 몇 시간?', opts: ['3시간', '8시간', '2.5시간', '3.5시간'], tip: '1/(1/12+1/4) = 3시간' },
      { q: '‘비가 오면 소풍을 취소한다’의 대우 명제는?', opts: ['소풍을 취소하지 않으면 비가 오지 않았다', '비가 오지 않으면 소풍을 간다', '소풍을 취소하면 비가 온다', '비가 와도 소풍을 간다'], tip: 'P→Q의 대우는 ¬Q→¬P' },
      { q: '5명이 원탁에 둘러앉는 경우의 수는? (회전 일치)', opts: ['24가지', '120가지', '60가지', '12가지'], tip: '원순열 (5−1)! = 24' },
      { q: '6명이 원탁에 둘러앉는 경우의 수는? (회전 일치)', opts: ['120가지', '720가지', '60가지', '24가지'], tip: '원순열 (6−1)! = 120' },
      { q: '20% 소금물 300g에 물 100g을 더 넣으면 농도는 몇 %?', opts: ['15%', '12%', '16%', '14%'], tip: '소금 60g ÷ 400g = 15%' },
      { q: '10% 소금물 100g과 20% 소금물 100g을 섞으면 농도는?', opts: ['15%', '14%', '16%', '30%'], tip: '소금 30g ÷ 200g = 15%' },
      { q: '원가에 50% 이익을 붙여 정가를 매긴 뒤 20% 할인해 팔면 이익률은?', opts: ['20% 이익', '30% 이익', '25% 이익', '15% 이익'], tip: '1.5×0.8 = 1.20 → 20% 이익' },
      { q: '30% 할인 후 다시 20% 추가 할인하면 총 할인율은?', opts: ['44%', '50%', '46%', '40%'], tip: '1 − 0.7×0.8 = 0.44 → 44%' },
      { q: '두 주사위를 동시에 던져 눈의 합이 9 이상일 확률은?', opts: ['5/18', '1/3', '1/4', '7/36'], tip: '합 9(4)+10(3)+11(2)+12(1) = 10/36 = 5/18' },
      { q: '두 주사위를 동시에 던져 눈의 합이 4 이하일 확률은?', opts: ['1/6', '1/9', '5/36', '1/4'], tip: '합 2(1)+3(2)+4(3) = 6/36 = 1/6' },
      { q: '서로 다른 동전 4개를 던져 앞면이 정확히 2개 나올 확률은?', opts: ['3/8', '1/4', '1/2', '5/16'], tip: '₄C₂ / 16 = 6/16 = 3/8' },
      { q: '12의 양의 약수는 모두 몇 개일까?', opts: ['6개', '4개', '5개', '8개'], tip: '1,2,3,4,6,12 → 6개' },
      { q: '36의 양의 약수는 모두 몇 개일까?', opts: ['9개', '8개', '10개', '12개'], tip: '2²×3² → (2+1)(2+1) = 9개' },
      { q: '72의 양의 약수는 모두 몇 개일까?', opts: ['12개', '10개', '14개', '16개'], tip: '2³×3² → (3+1)(2+1) = 12개' },
      { q: '시계가 2시 20분을 가리킬 때 시침과 분침이 이루는 작은 각도는?', opts: ['50도', '60도', '40도', '55도'], tip: '분침 120도, 시침 70도 → 50도' },
      { q: '10진수 25를 2진수로 나타내면?', opts: ['11001', '10101', '11011', '10011'], tip: '16+8+1 = 11001₂' },
      { q: '2진수 10110을 10진수로 나타내면?', opts: ['22', '20', '24', '18'], tip: '16+4+2 = 22' },
      { q: '시속 90km로 달리는 기차가 길이 150m인 기차로 350m 터널을 완전히 통과하는 시간은?', opts: ['20초', '14초', '16초', '25초'], tip: '총 500m ÷ 25m/s = 20초' },
      { q: 'A는 15시간, B는 10시간 걸리는 일을 함께 하면 몇 시간?', opts: ['6시간', '12.5시간', '5시간', '8시간'], tip: '1/(1/15+1/10) = 6시간' },
      { q: '흰 공 4개, 검은 공 2개 중 2개를 뽑을 때 서로 다른 색일 확률은?', opts: ['8/15', '4/15', '2/5', '7/15'], tip: '(4×2)/₁₅ = 8/15' },
      { q: '5명 중 반장 1명과 부반장 1명을 뽑는 경우의 수는?', opts: ['20가지', '10가지', '25가지', '15가지'], tip: '₅P₂ = 5×4 = 20가지' },
      { q: '정팔각형의 대각선은 모두 몇 개일까?', opts: ['20개', '16개', '24개', '28개'], tip: '8×(8−3)÷2 = 20개' },
      { q: '1~30 정수 중 3의 배수도 5의 배수도 아닌 수의 개수는?', opts: ['16개', '14개', '15개', '18개'], tip: '30 − (10+6−2) = 16개' }
    ]
  };

  function tagSub(q, st) { q.subType = st; return q; }

  // 동적 생성 수열·추론 (논리 정적 문항 LOGIC 은 덱에서 별도 출제)
  function makePuzzleDynamic(diff) {
    if (diff === 'easy') {
      var k = rint(1, 4);
      if (k === 1) {
        // 등차수열
        var s0 = rint(2, 60), d0 = rint(2, 20), seq = [];
        for (var i = 0; i < 5; i++) seq.push(s0 + i * d0);
        var ans = s0 + 5 * d0;
        var o = makeNumOptions(ans, [ans + d0, ans - d0, ans + 2, ans - 2]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·추론', type: 'choice', prompt: seq.join(', ') + ', ?', sub: '규칙을 찾아 빈칸의 수를 골라라!', options: o.options, answer: o.answer, tip: '+' + d0 + '씩 증가 → ' + ans }, 'puzzle-easy-k1');
      } else if (k === 2) {
        // 요일 추론
        var dIdx = rint(0, 6), add = rint(8, 60);
        var ansDay = DAYS[(dIdx + add) % 7];
        var pool = shuffle(DAYS.filter(function (x) { return x !== ansDay; })).slice(0, 3);
        var opts = shuffle([ansDay].concat(pool));
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·추론', type: 'choice', prompt: '오늘이 ' + DAYS[dIdx] + '이면 ' + add + '일 뒤는 무슨 요일?', sub: '7로 나눈 나머지를 활용하라!', options: opts, answer: opts.indexOf(ansDay), tip: add + ' = 7×' + Math.floor(add / 7) + '+' + (add % 7) + ' → ' + ansDay }, 'puzzle-easy-k2');
      } else if (k === 3) {
        // 알파벳 규칙 (오름/내림 × 간격 1~4)
        var step = rint(1, 4), dir = cryptoRand() < 0.5 ? 1 : -1;
        var span = 5 * step;
        var minSt = dir === 1 ? 0 : span;
        var maxSt = dir === 1 ? 25 - span : 25;
        var st = rint(minSt, maxSt), arr = [];
        for (var j = 0; j < 5; j++) arr.push(ALPHA[st + j * step * dir]);
        var ansCh = ALPHA[st + 5 * step * dir];
        var cands = [];
        [st + 6 * step * dir, st + 4 * step * dir, st + 5 * step * dir + dir, st + 5 * step * dir - dir].forEach(function (ix) {
          if (ix >= 0 && ix < 26 && ALPHA[ix] !== ansCh && cands.indexOf(ALPHA[ix]) < 0) cands.push(ALPHA[ix]);
        });
        while (cands.length < 3) { var rc = ALPHA[rint(0, 25)]; if (rc !== ansCh && cands.indexOf(rc) < 0) cands.push(rc); }
        var optsA = shuffle([ansCh].concat(cands.slice(0, 3)));
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·추론', type: 'choice', prompt: arr.join(', ') + ', ?', sub: '다음에 올 알파벳은?', options: optsA, answer: optsA.indexOf(ansCh), tip: (dir > 0 ? '+' : '−') + step + '칸씩 이동 → ' + ansCh }, 'puzzle-easy-k3');
      } else {
        // 시간 더하기
        var hh = rint(1, 11), mm = rint(1, 11) * 5, plus = pick([25, 30, 35, 40, 45, 50, 55, 65, 75, 80, 95, 105, 115, 135, 150, 165]);
        var tot = hh * 60 + mm + plus;
        var nh = Math.floor(tot / 60), nm = tot % 60;
        var fmtT = function (H, M) { return H + '시 ' + (M === 0 ? '정각' : M + '분'); };
        var ansT = fmtT(nh, nm);
        var setT = [ansT];
        [[nh, (nm + 10) % 60], [nh, (nm + 50) % 60], [nh + 1, nm], [Math.max(1, nh - 1), nm]].forEach(function (pair) {
          var s = fmtT(pair[0], pair[1]);
          if (setT.indexOf(s) < 0 && setT.length < 4) setT.push(s);
        });
        var optsT = shuffle(setT);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·추론', type: 'choice', prompt: hh + '시 ' + mm + '분에서 ' + plus + '분 뒤 시각은?', sub: '정확한 시각을 골라라!', options: optsT, answer: optsT.indexOf(ansT), tip: '정답은 ' + ansT }, 'puzzle-easy-k4');
      }
    } else if (diff === 'mid') {
      var k2 = rint(1, 4);
      if (k2 === 1) {
        // 계차수열
        var a0 = rint(2, 20), d1 = rint(2, 8), dd = rint(1, 5), seq2 = [], cur = a0;
        for (var i2 = 0; i2 < 5; i2++) { seq2.push(cur); cur += d1 + i2 * dd; }
        var o2 = makeNumOptions(cur, [cur - dd, cur + dd, cur + 2, cur - 2]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: seq2.join(', ') + ', ?', sub: '계차 규칙을 찾아라!', options: o2.options, answer: o2.answer, tip: '계차 +' + d1 + ', +' + (d1 + dd) + '… → ' + cur }, 'puzzle-mid-k1');
      } else if (k2 === 2) {
        // 교대 수열
        var x0 = rint(2, 16), dx = rint(2, 8), y0 = rint(18, 48), dy = rint(2, 7);
        var seq3 = [x0, y0, x0 + dx, y0 - dy, x0 + 2 * dx, y0 - 2 * dy];
        var ans3 = x0 + 3 * dx;
        var o3 = makeNumOptions(ans3, [y0 - 3 * dy, ans3 + dx, ans3 - dx, ans3 + 2]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: seq3.join(', ') + ', ?', sub: '홀수·짝수 번째를 나눠 보라!', options: o3.options, answer: o3.answer, tip: '홀수항 +' + dx + ' → ' + ans3 }, 'puzzle-mid-k2');
      } else if (k2 === 3) {
        // 시침·분침 각도 (H시 M분, M은 10·20·30·40·50분 → 정수 각도 보장)
        var hr = rint(1, 12), mn = pick([10, 20, 30, 40, 50]);
        var hAng = hr * 30 + mn * 0.5, mAng = mn * 6;
        var diffA = Math.abs(hAng - mAng);
        var ansA = Math.min(diffA, 360 - diffA);
        var oA = makeNumOptions(ansA, [ansA + 15, Math.max(5, ansA - 15), ansA + 10, Math.max(5, ansA - 10)], '도');
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: hr + '시 ' + mn + '분일 때 시침과 분침이 이루는 작은 각도는?', sub: '시침도 분만큼 움직인다!', options: oA.options, answer: oA.answer, tip: '|' + hAng + '°−' + mAng + '°| → ' + ansA + '도' }, 'puzzle-mid-k3');
      } else {
        // n² ± k 수열
        var n0 = rint(2, 12), off = pick([-4, -3, -2, -1, 1, 2, 3, 4, 5, 6]), seq4 = [];
        if (n0 * n0 + off < 0) off = Math.abs(off);
        for (var i4 = 0; i4 < 5; i4++) seq4.push((n0 + i4) * (n0 + i4) + off);
        var ans4 = (n0 + 5) * (n0 + 5) + off;
        var o4 = makeNumOptions(ans4, [ans4 - off, ans4 + 2, ans4 - 2, ans4 + 4]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: seq4.join(', ') + ', ?', sub: '제곱수 규칙을 찾아라!', options: o4.options, answer: o4.answer, tip: 'n²' + (off >= 0 ? '+' + off : off) + ' → ' + ans4 }, 'puzzle-mid-k4');
      }
    } else {
      var k3 = rint(1, 4);
      if (k3 === 1) {
        // 피보나치 변형
        var f1 = rint(2, 20), f2 = rint(3, 24), fk = pick([-3, -2, -1, 0, 1, 2, 3, 4]);
        var sq = [f1, f2];
        for (var j2 = 2; j2 < 6; j2++) sq.push(sq[j2 - 1] + sq[j2 - 2] + fk);
        var ansF = sq[5] + sq[4] + fk;
        var oF = makeNumOptions(ansF, [ansF + 1, ansF - 1, ansF + 2, ansF - 2, ansF + 4]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: sq.join(', ') + ', ?', sub: '앞 두 항의 관계를 파악하라!', options: oF.options, answer: oF.answer, tip: '앞 두 수 합' + (fk === 0 ? '' : (fk > 0 ? '+' + fk : fk)) + ' → ' + ansF }, 'puzzle-hard-k1');
      } else if (k3 === 2) {
        // 교대 연산: ×2, +k 반복
        var v3 = rint(2, 30), addK = rint(2, 20), sq2 = [v3];
        for (var m = 0; m < 5; m++) {
          v3 = (m % 2 === 0) ? (v3 * 2) : (v3 + addK);
          sq2.push(v3);
        }
        var ansC = v3 + addK;
        var oC = makeNumOptions(ansC, [v3 * 2, ansC + addK, Math.max(1, ansC - addK), ansC + 2, Math.max(1, ansC - 2)]);
        return tagSub({ genre: 'puzzle', subType: 'puzzle-hard-alt', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: sq2.join(', ') + ', ?', sub: '×2와 덧셈 교대 규칙을 찾아라!', options: oC.options, answer: oC.answer, tip: '×2, +' + addK + ' 교대 (다음은 +' + addK + ') → ' + ansC }, 'puzzle-hard-alt');
      } else if (k3 === 3) {
        // 계차가 등비 (×2씩 커지는 차)
        var u0 = rint(2, 60), g0 = rint(2, 12), sq3 = [], cur3 = u0;
        for (var m3 = 0; m3 < 5; m3++) { sq3.push(cur3); cur3 += g0 * Math.pow(2, m3); }
        var oA3 = makeNumOptions(cur3, [cur3 - g0, cur3 + g0, cur3 - 4, cur3 + 8]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: sq3.join(', ') + ', ?', sub: '계차가 2배씩 커지는 수열!', options: oA3.options, answer: oA3.answer, tip: '계차 2배 증가 → ' + cur3 }, 'puzzle-hard-k3');
      } else {
        // 배수 포함·배제 개수 (1~N 중 p 또는 q의 배수 개수)
        var N = rint(25, 250);
        var pM = pick([2, 3, 4]), qM = pM === 2 ? pick([3, 5, 7]) : (pM === 3 ? pick([4, 5, 7]) : pick([5, 7]));
        var lcm = pM * qM;
        var cnt = Math.floor(N / pM) + Math.floor(N / qM) - Math.floor(N / lcm);
        var oM = makeNumOptions(cnt, [cnt + 1, cnt - 1, cnt + Math.floor(N / lcm), cnt + 2]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: '1부터 ' + N + '까지 자연수 중 ' + pM + ' 또는 ' + qM + '의 배수는 몇 개?', sub: '공배수 중복을 빼라!', options: oM.options, answer: oM.answer, tip: '포함·배제 원리 → ' + cnt + '개' }, 'puzzle-hard-k4');
      }
    }
  }

  /* =========================================================
     3. 어문 규정 · 어휘 · 사자성어 (spelling) — 하 < 중 < 상
     ========================================================= */
  var SPELLING = {
    easy: [
      { q: '‘이제 집에 가도 ___?’ 빈칸에 바른 표기는?', opts: ['돼요', '되요', '됄요', '돼여'], tip: "'되어요'의 준말은 '돼요'" },
      { q: '‘그러면 절대 안 ___.’ 빈칸에 바른 표기는?', opts: ['돼', '되', '됀', '됏'], tip: "'안 되어'의 준말은 '안 돼'" },
      { q: '‘내가 꼭 ___ .’ 빈칸에 바른 표기는?', opts: ['도와줄게', '도와줄께', '도와줄깨', '도와줄게여'], tip: "어미 '-ㄹ게'가 바른 표기" },
      { q: '‘시험까지 ___ 남았어.’ 빈칸에 바른 표기는?', opts: ['며칠', '몇 일', '몇칠', '며찔'], tip: "'며칠'만 표준 표기" },
      { q: '‘___ 만나서 반가워.’ 빈칸에 바른 표기는?', opts: ['오랜만에', '오랫만에', '오랜먄에', '오랫먄에'], tip: "'오래간만에'의 준말은 '오랜만에'" },
      { q: '‘밥 먹고 ___를 했다.’ 빈칸에 바른 표기는?', opts: ['설거지', '설겆이', '설것이', '설거치'], tip: "'설거지'가 바른 표기" },
      { q: '‘난 ___ .’ 빈칸에 바른 표기는?', opts: ['괜찮아', '괜찬아', '갠찮아', '괜찮하'], tip: "'괜찮아'가 바른 표기" },
      { q: '‘감기가 다 ___ .’ 빈칸에 바른 표기는?', opts: ['나았다', '낳았다', '낮았다', '나앗다'], tip: "병이 고쳐지면 '나았다'" },
      { q: '‘신발 끈을 단단히 ___ .’ 빈칸에 바른 표기는?', opts: ['매다', '메다', '매어다', '메어다'], tip: "끈을 묶는 것은 '매다'" },
      { q: '‘그건 네 ___야.’ 빈칸에 바른 표기는?', opts: ['핑계', '핑게', '핑걔', '핑개'], tip: "'핑계'가 바른 표기" },
      { q: '‘내 ___은 조장이다.’ 빈칸에 바른 표기는?', opts: ['역할', '역활', '역알', '여칼'], tip: "한자어 역할(役割)" },
      { q: '‘손가락으로 ___ .’ 빈칸에 바른 표기는?', opts: ['가리키다', '가르키다', '가리치다', '가르치다'], tip: "방향을 짚는 것은 '가리키다'" },
      { q: '‘방이 ___ 정리됐다.’ 빈칸에 바른 표기는?', opts: ['깨끗이', '깨끗히', '깨긑이', '깨끝이'], tip: "'깨끗이'가 바른 표기" },
      { q: '‘하나하나 ___ 확인했다.’ 빈칸에 바른 표기는?', opts: ['일일이', '일일히', '일일니', '일일끼'], tip: "'일일이'가 바른 표기" },
      { q: '‘소식을 듣고 ___ 놀랐다.’ 빈칸에 바른 표기는?', opts: ['금세', '금새', '금쇠', '금쇄'], tip: "'금시에'가 줄어 '금세'" },
      { q: '‘___ 참아 줘.’ 빈칸에 바른 표기는?', opts: ['웬만하면', '왠만하면', '왬만하면', '웬만하먄'], tip: "'웬만하면'이 바른 표기" },
      { q: '‘___ 오늘 기분이 좋다.’ 빈칸에 바른 표기는?', opts: ['왠지', '웬지', '왠쥐', '웬쥐'], tip: "'왜인지'의 준말은 '왠지'" },
      { q: '‘한 번의 행동으로 두 가지 이익을 얻음’을 뜻하는 사자성어는?', opts: ['일석이조', '동문서답', '설상가상', '역지사지'], tip: '一石二鳥: 돌 하나로 새 두 마리' },
      { q: '‘입장을 바꾸어 생각해 봄’을 뜻하는 사자성어는?', opts: ['역지사지', '동병상련', '자업자득', '우유부단'], tip: '易地思之: 처지를 바꾸어 생각함' },
      { q: '‘눈 위에 서리가 덮이듯 어려운 일이 겹침’을 뜻하는 사자성어는?', opts: ['설상가상', '금상첨화', '전화위복', '새옹지마'], tip: '雪上加霜' },
      { q: '‘비단 위에 꽃을 더하듯 좋은 일에 좋은 일이 겹침’을 뜻하는 사자성어는?', opts: ['금상첨화', '설상가상', '자승자박', '오월동주'], tip: '錦上添花' },
      { q: '‘화가 바뀌어 오히려 복이 됨’을 뜻하는 사자성어는?', opts: ['전화위복', '새옹지마', '사면초가', '고진감래'], tip: '轉禍爲福' },
      { q: '‘쓴 것이 다하면 단 것이 온다’를 뜻하는 사자성어는?', opts: ['고진감래', '흥진비래', '동고동락', '유비무환'], tip: '苦盡甘來' },
      { q: '‘미리 준비가 되어 있으면 근심이 없다’를 뜻하는 사자성어는?', opts: ['유비무환', '사후약방문', '망양보뢰', '우후죽순'], tip: '有備無患' },
      { q: '‘같은 처지의 사람끼리 서로 가엾게 여김’을 뜻하는 사자성어는?', opts: ['동병상련', '역지사지', '동문서답', '아전인수'], tip: '同病相憐' },
      { q: '‘동쪽을 묻는데 서쪽을 대답함’을 뜻하는 사자성어는?', opts: ['동문서답', '동상이몽', '이심전심', '구사일생'], tip: '東問西答' },
      { q: '‘같은 침상에서 서로 다른 꿈을 꾼다’를 뜻하는 사자성어는?', opts: ['동상이몽', '동고동락', '오월동주', '백중지세'], tip: '同床異夢' },
      { q: '‘자기가 저지른 일의 결과를 스스로 받음’을 뜻하는 사자성어는?', opts: ['자업자득', '인과응보', '권선징악', '사필귀정'], tip: '自業自得' },
      { q: '‘마음에서 마음으로 뜻이 통함’을 뜻하는 사자성어는?', opts: ['이심전심', '일심동체', '전전긍긍', '심심상인'], tip: '以心傳心' },
      { q: '‘아홉 번 죽을 뻔하다 한 번 살아남’을 뜻하는 사자성어는?', opts: ['구사일생', '기사회생', '사면초가', '절체절명'], tip: '九死一生' },
      { q: '‘사방이 모두 적에게 둘러싸인 고립 상태’를 뜻하는 사자성어는?', opts: ['사면초가', '고립무원', '진퇴양난', '풍전등화'], tip: '四面楚歌' },
      { q: '‘나아갈 수도 물러설 수도 없는 곤란한 처지’를 뜻하는 사자성어는?', opts: ['진퇴양난', '동분서주', '우왕좌왕', '좌충우돌'], tip: '進退兩難' },
      { q: '‘바람 앞의 등불처럼 매우 위태로운 처지’를 뜻하는 사자성어는?', opts: ['풍전등화', '누란지위', '명재경각', '일촉즉발'], tip: '風前燈火' },
      { q: '‘내 논에만 물을 대듯 자기 이익만 꾀함’을 뜻하는 사자성어는?', opts: ['아전인수', '적반하장', '견물생심', '어부지리'], tip: '我田引水' },
      { q: '‘도둑이 도리어 매를 든다’를 뜻하는 사자성어는?', opts: ['적반하장', '아전인수', '후안무치', '언어도단'], tip: '賊反荷杖' },
      { q: '‘두 사람이 다투는 사이 제3자가 이익을 얻음’을 뜻하는 사자성어는?', opts: ['어부지리', '일석이조', '견토지쟁', '조삼모사'], tip: '漁夫之利' },
      { q: '‘눈앞의 작은 차이에 속아 넘어감’을 뜻하는 사자성어는?', opts: ['조삼모사', '어부지리', '우이독경', '교각살우'], tip: '朝三暮四' },
      { q: '‘소 귀에 경 읽기’처럼 아무리 일러도 못 알아들음을 뜻하는 사자성어는?', opts: ['우이독경', '마이동풍', '청천벽력', '수수방관'], tip: '牛耳讀經' },
      { q: '‘맑은 하늘에 날벼락’을 뜻하는 사자성어는?', opts: ['청천벽력', '천재일우', '천우신조', '일취월장'], tip: '靑天霹靂' },
      { q: '‘날로 달로 발전하여 나아감’을 뜻하는 사자성어는?', opts: ['일취월장', '괄목상대', '대기만성', '청출어람'], tip: '日就月將' },
      { q: '‘제자가 스승보다 더 나음’을 뜻하는 사자성어는?', opts: ['청출어람', '온고지신', '교학상장', '형설지공'], tip: '靑出於藍' },
      { q: '‘옛것을 익히고 그것을 미루어 새것을 앎’을 뜻하는 사자성어는?', opts: ['온고지신', '법고창신', '박학다식', '주마간산'], tip: '溫故知新' },
      { q: '‘말을 타고 달리며 산을 보듯 대충 훑어봄’을 뜻하는 사자성어는?', opts: ['주마간산', '수박겉핥기', '금시초문', '백문불여일견'], tip: '走馬看山' },
      { q: '‘백 번 듣는 것이 한 번 보는 것만 못함’을 뜻하는 사자성어는?', opts: ['백문불여일견', '백발백중', '백전백승', '백년하청'], tip: '百聞不如一見' },
      { q: '‘결심이 사흘을 가지 못하고 금방 흐지부지됨’을 뜻하는 사자성어는?', opts: ['작심삼일', '우유부단', '용두사미', '유야무야'], tip: '作心三日' },
      { q: '‘시작은 거창하나 끝이 보잘것없음’을 뜻하는 사자성어는?', opts: ['용두사미', '작심삼일', '유종지미', '화룡점정'], tip: '龍頭蛇尾' },
      { q: '‘가장 중요한 부분을 마무리하여 일을 완성함’을 뜻하는 사자성어는?', opts: ['화룡점정', '금상첨화', '용두사미', '일사천리'], tip: '畫龍點睛' },
      { q: '‘큰 그릇은 늦게 이루어진다’를 뜻하는 사자성어는?', opts: ['대기만성', '일취월장', '고진감래', '형설지공'], tip: '大器晩成' },
      { q: '‘오늘 날씨 정말 ___ .’ 빈칸에 바른 표기는?', opts: ['추워요', '추어요', '츕워요', '추워여'], tip: "'춥다'의 ㅂ 불규칙 활용: 추워요" },
      { q: '‘문을 살짝 ___ .’ 빈칸에 바른 표기는?', opts: ['닫아라', '달아라', '닷아라', '닫어라'], tip: "'닫다'의 명령형은 '닫아라'" },
      { q: '‘편지를 ___ 읽었다.’ 빈칸에 바른 표기는?', opts: ['소리 내어', '소리 네어', '소리 내여', '소리 내오'], tip: "'내다' + '-어' → '내어'" },
      { q: '‘가방을 어깨에 ___ .’ 빈칸에 바른 표기는?', opts: ['메다', '매다', '메어다', '매어다'], tip: "어깨에 걸치는 것은 '메다'" },
      { q: '‘아이에게 글씨를 ___ .’ 빈칸에 바른 표기는?', opts: ['가르치다', '가리키다', '가르키다', '가리치다'], tip: "지식을 전하는 것은 '가르치다'" },
      { q: '‘아기를 건강하게 ___ .’ 빈칸에 바른 표기는?', opts: ['낳았다', '나았다', '낮았다', '낳앗다'], tip: "출산은 '낳았다'" },
      { q: '‘길이가 ___ 달라졌다.’ 빈칸에 바른 표기는?', opts: ['확실히', '확실이', '확실니', '확실리'], tip: "'확실하다' → '확실히'" },
      { q: '‘조용히 ___ 기다렸다.’ 빈칸에 바른 표기는?', opts: ['가만히', '가만이', '가만니', '가만리'], tip: "'가만히'가 바른 표기" },
      { q: '‘___ 말이지만 사실이야.’ 빈칸에 바른 표기는?', opts: ['어처구니없는', '어쳐구니없는', '어처구니없눈', '어처구니업는'], tip: "'어처구니없다'가 바른 표기" },
      { q: '‘비가 ___ 내린다.’(끊이지 않고 계속) 바른 표기는?', opts: ['하염없이', '하염업시', '하염옶이', '하염없이이'], tip: "'하염없이'가 바른 표기" },
      { q: '‘모두가 ___ 박수를 쳤다.’ 빈칸에 바른 표기는?', opts: ['한꺼번에', '한꺼번애', '한거번에', '한꺼뻔에'], tip: "'한꺼번에'가 바른 표기" },
      { q: '‘갑자기 ___ 생각이 났다.’ 빈칸에 바른 표기는?', opts: ['문득', '문뜩', '문득이', '문뜻'], tip: "'문득'이 바른 표기" },
      { q: '‘그 일은 ___ 잊어버렸다.’ 빈칸에 바른 표기는?', opts: ['까맣게', '까막게', '까맞게', '까맣께'], tip: "'까맣다' → '까맣게'" },
      { q: '‘친구가 ___ 도착했다.’ 빈칸에 바른 표기는?', opts: ['일찍이', '일찍히', '일찌기', '일찍니'], tip: "'일찍이'가 바른 표기" },
      { q: '‘옷이 ___ 젖었다.’ 빈칸에 바른 표기는?', opts: ['흠뻑', '흠벅', '훔뻑', '흠뻒'], tip: "'흠뻑'이 바른 표기" },
      { q: '‘마음이 ___ 놓였다.’ 빈칸에 바른 표기는?', opts: ['한결', '한켤', '한껄', '한걸'], tip: "'한결'이 바른 표기" }
    ],
    mid: [
      { q: '잠재된 슬기나 재능을 일깨워 줄 때 쓰는 말은?', opts: ['계발', '개발', '개괄', '계도'], tip: '자기 계발(啓發), 토지 개발(開發)' },
      { q: '안건을 검토해 최종 승인하는 것을 뜻하는 말은?', opts: ['결재', '결제', '결산', '결의'], tip: '서류 승인=결재(決裁), 대금 지급=결제(決濟)' },
      { q: '더 높은 단계로 오르기 위해 어떤 행동을 피함은?', opts: ['지양', '지향', '배양', '소양'], tip: '피함=지양(止揚), 향함=지향(志向)' },
      { q: "'어떤 자격이나 지위'를 나타내는 조사는?", opts: ['으로서', '으로써', '으로써서', '으로서의'], tip: '자격=-(으)로서, 수단=-(으)로써' },
      { q: "'과녁에 화살을 적중시키다'의 바른 표기는?", opts: ['맞히다', '맞추다', '마추다', '마치다'], tip: '정답·과녁 적중=맞히다' },
      { q: "'우편물을 보내다'의 바른 표기는?", opts: ['부치다', '붙이다', '부티다', '붙히다'], tip: '편지 발송=부치다' },
      { q: '‘사과 ___가 몇 개니?’ 빈칸에 바른 표기는?', opts: ['개수', '갯수', '개쑤', '갯쑤'], tip: '한자어 사이는 사이시옷 없이 개수' },
      { q: '‘___ 약속을 지켜야 한다.’(꼭) 바른 표기는?', opts: ['반드시', '반듯이', '반듯히', '반드이'], tip: '꼭=반드시, 바르게=반듯이' },
      { q: '‘라면 ___로 주세요.’ 빈칸에 바른 표기는?', opts: ['곱빼기', '곱배기', '곱백이', '곱빼키'], tip: "'곱빼기'가 바른 표기" },
      { q: '조리기구(frying pan)의 바른 외래어 표기는?', opts: ['프라이팬', '후라이팬', '프라이펜', '후라이펜'], tip: '외래어 표기법: 프라이팬' },
      { q: '과자(chocolate)의 바른 외래어 표기는?', opts: ['초콜릿', '초콜렛', '쵸콜릿', '초코렛'], tip: '외래어 표기법: 초콜릿' },
      { q: '장신구(accessory)의 바른 외래어 표기는?', opts: ['액세서리', '악세사리', '악세서리', '액세사리'], tip: '외래어 표기법: 액세서리' },
      { q: '전달하는 말(message)의 바른 외래어 표기는?', opts: ['메시지', '메세지', '매시지', '매세지'], tip: '외래어 표기법: 메시지' },
      { q: '공동 연수회(workshop)의 바른 외래어 표기는?', opts: ['워크숍', '워크샵', '워크샾', '워커숍'], tip: '외래어 표기법: 워크숍' },
      { q: '지도력(leadership)의 바른 외래어 표기는?', opts: ['리더십', '리더쉽', '리더씹', '리터십'], tip: '외래어 표기법: 리더십' },
      { q: '야외 숯불구이(barbecue)의 바른 외래어 표기는?', opts: ['바비큐', '바베큐', '바비큐어', '바베큐어'], tip: '외래어 표기법: 바비큐' },
      { q: '‘마음이 들떠서 두근거림’의 바른 명사형 표기는?', opts: ['설렘', '설레임', '설램', '설래임'], tip: "기본형 '설레다' → 명사형 '설렘'" },
      { q: '‘너무 엄청나서 기가 막히다’의 바른 표기는?', opts: ['어이없다', '어의없다', '어히없다', '어외없다'], tip: "'어이없다'만 표준어" },
      { q: '‘시험을 ___’ 빈칸에 들어갈 동사의 바른 기본형은?', opts: ['치르다', '치루다', '치르르다', '치루우다'], tip: "'치르다(치러/치렀다)'" },
      { q: '‘위험을 ___’ 빈칸에 바른 표기는?', opts: ['무릅쓰다', '무릎쓰다', '무릅스다', '무릎스다'], tip: "'무릅쓰다'가 바른 표기" },
      { q: '물건 값을 치르는 것을 뜻하는 한자어는?', opts: ['결제', '결재', '결산', '결의'], tip: '대금 지급=결제(決濟), 서류 승인=결재(決裁)' },
      { q: '어떤 목표를 향해 뜻이 쏠림을 뜻하는 한자어는?', opts: ['지향', '지양', '지탱', '지속'], tip: '향함=지향(志向), 피함=지양(止揚)' },
      { q: '‘도구·수단·재료’를 나타내는 조사는?', opts: ['으로써', '으로서', '으로의', '으로서의'], tip: '수단=-(으)로써, 자격=-(으)로서' },
      { q: '‘서로 어긋나지 않게 조화시키다’의 바른 표기는?', opts: ['맞추다', '맞히다', '마추다', '마치다'], tip: '비교·조율=맞추다, 적중=맞히다' },
      { q: '‘벽에 포스터를 ___’ 빈칸에 바른 표기는?', opts: ['붙이다', '부치다', '붙히다', '부티다'], tip: '접착=붙이다, 발송=부치다' },
      { q: '‘고개를 ___ 들었다.’(기울어지지 않고 바르게) 바른 표기는?', opts: ['반듯이', '반드시', '반듯히', '반드이'], tip: '바르게=반듯이, 꼭=반드시' },
      { q: '‘불을 ___’ 빈칸에 들어갈 동사(꺼뜨리다/끄다) 중 바른 표기는?', opts: ['꺼뜨리다', '꺼트리다', '끄뜨리다', '꺼뜰이다'], tip: "'꺼뜨리다/꺼트리다' 중 표준어는 '꺼뜨리다'('꺼트리다'도 복수표준어, 여기서는 기본형)" },
      { q: '‘문을 ___ 열었다.’(세게 밀쳐) 바른 표기는?', opts: ['젖히다', '제치다', '젖치다', '제히다'], tip: '뒤로 기울임=젖히다, 경쟁자를 앞섬=제치다' },
      { q: '‘경쟁자를 ___ 우승했다.’ 빈칸에 바른 표기는?', opts: ['제치고', '젖히고', '제끼고', '젖치고'], tip: '앞지름=제치다' },
      { q: '‘사건의 전말을 ___’ 빈칸에 바른 표기는?', opts: ['드러내다', '들어내다', '드러네다', '들어네다'], tip: '알려지게 함=드러내다, 물건을 옮김=들어내다' },
      { q: '‘책상을 방 밖으로 ___’ 빈칸에 바른 표기는?', opts: ['들어내다', '드러내다', '들여내다', '드려내다'], tip: '물건을 들어 옮김=들어내다' },
      { q: '‘오랜 세월을 ___’ 빈칸에 바른 표기는?', opts: ['거치다', '걷히다', '거티다', '걷치다'], tip: '통과=거치다, 안개가 사라짐=걷히다' },
      { q: '‘안개가 서서히 ___’ 빈칸에 바른 표기는?', opts: ['걷히다', '거치다', '걷치다', '거티다'], tip: '안개·구름이 사라짐=걷히다' },
      { q: '‘종이를 반으로 ___’ 빈칸에 바른 표기는?', opts: ['접다', '졉다', '접따', '젖다'], tip: "'접다'가 바른 표기" },
      { q: '‘그 의견에 ___’ 빈칸에 들어갈 ‘동의함’의 바른 표기는?', opts: ['부합하다', '부압하다', '부합되다', '부핱하다'], tip: "부합(符合)하다" },
      { q: '커피 음료(cafe latte)의 바른 외래어 표기는?', opts: ['카페라테', '카페라떼', '까페라테', '까페라떼'], tip: '외래어 표기법: 카페라테' },
      { q: '디저트(cake)의 바른 외래어 표기는?', opts: ['케이크', '케익', '케잌', '캐이크'], tip: '외래어 표기법: 케이크' },
      { q: '컴퓨터 입력장치(keyboard)의 바른 외래어 표기는?', opts: ['키보드', '키보오드', '키보트', '기보드'], tip: '외래어 표기법: 키보드' },
      { q: '기계 장치(robot)의 바른 외래어 표기는?', opts: ['로봇', '로보트', '로봍', '로볻'], tip: '외래어 표기법: 로봇' },
      { q: '운동화·의류(jacket)의 바른 외래어 표기는?', opts: ['재킷', '자켓', '쟈켓', '재켓'], tip: '외래어 표기법: 재킷' },
      { q: '빵(croissant)의 바른 외래어 표기는?', opts: ['크루아상', '크로와상', '크로아상', '크루와상'], tip: '외래어 표기법: 크루아상' },
      { q: '식당 메뉴(steak)의 바른 외래어 표기는?', opts: ['스테이크', '스테익', '스태이크', '스테잌'], tip: '외래어 표기법: 스테이크' },
      { q: '우유 발효 식품(yogurt)의 바른 외래어 표기는?', opts: ['요구르트', '요거트', '요구르뜨', '요거뜨'], tip: '외래어 표기법 표준: 요구르트' },
      { q: '방송 내용(contents)의 바른 외래어 표기는?', opts: ['콘텐츠', '컨텐츠', '콘탠츠', '컨탠츠'], tip: '외래어 표기법: 콘텐츠' },
      { q: '개념·방향(concept)의 바른 외래어 표기는?', opts: ['콘셉트', '컨셉', '컨셉트', '콘셉'], tip: '외래어 표기법: 콘셉트' },
      { q: '일정표(schedule)의 바른 외래어 표기는?', opts: ['스케줄', '스케쥴', '스캐줄', '스캐쥴'], tip: '외래어 표기법: 스케줄' },
      { q: '디지털 화면(digital)의 바른 외래어 표기는?', opts: ['디지털', '디지탈', '디지틀', '티지털'], tip: '외래어 표기법: 디지털' },
      { q: '문서 파일(file)의 바른 외래어 표기는?', opts: ['파일', '화일', '파알', '화알'], tip: '외래어 표기법: 파일' },
      { q: '전자우편(e-mail)의 바른 외래어 표기는?', opts: ['이메일', '이매알', '이매일', '에메일'], tip: '외래어 표기법: 이메일' },
      { q: '스포츠 심판(referee)의 바른 외래어 표기는?', opts: ['레퍼리', '레프리', '래퍼리', '리퍼리'], tip: '외래어 표기법: 레퍼리' },
      { q: '‘할 수 있는 데까지 힘을 다하다’의 바른 표기는?', opts: ['안간힘', '안간임', '안깐힘', '안간힘을'], tip: "'안간힘'이 바른 표기" },
      { q: '‘어떤 일이 있더라도’를 강조하는 부사의 바른 표기는?', opts: ['기필코', '기필고', '기필꼬', '기필호'], tip: "'기필코'가 바른 표기" },
      { q: '‘생각이나 기억이 잘 떠오르지 않다’의 바른 표기는?', opts: ['가물가물', '까물까물', '가물거물', '가믈가믈'], tip: "'가물가물'이 바른 표기" },
      { q: '‘물건의 값을 깎아 주다’의 바른 표기는?', opts: ['에누리', '애누리', '에노리', '애노리'], tip: "'에누리'가 바른 표기" },
      { q: '‘몹시 바쁘게 이리저리 뛰어다님’을 뜻하는 사자성어는?', opts: ['동분서주', '우왕좌왕', '좌충우돌', '사방팔방'], tip: '東奔西走' },
      { q: '‘이쪽저쪽으로 갈피를 못 잡고 헤맴’을 뜻하는 사자성어는?', opts: ['우왕좌왕', '동분서주', '진퇴양난', '갈팡질팡'], tip: '右往左往' },
      { q: '‘겉으로는 같아 보이나 속으로는 다름’을 뜻하는 사자성어는?', opts: ['표리부동', '동상이몽', '구밀복검', '면종복배'], tip: '表裏不同' },
      { q: '‘입에는 꿀을 바르고 뱃속에는 칼을 품음’을 뜻하는 사자성어는?', opts: ['구밀복검', '표리부동', '양두구육', '교언영색'], tip: '口蜜腹劍' },
      { q: '‘양의 머리를 걸어 놓고 개고기를 팜’을 뜻하는 사자성어는?', opts: ['양두구육', '구밀복검', '표리부동', '감언이설'], tip: '羊頭狗肉' },
      { q: '‘기회를 놓치지 않고 재빨리 행동함’을 뜻하는 사자성어는?', opts: ['기회포착', '전광석화', '일사천리', '속전속결'], tip: '기회포착(機會捕捉)' },
      { q: '‘번갯불이나 부싯돌의 불처럼 매우 빠름’을 뜻하는 사자성어는?', opts: ['전광석화', '일사천리', '파죽지세', '질풍노도'], tip: '電光石火' },
      { q: '‘대나무를 쪼개는 듯 거침없는 기세’를 뜻하는 사자성어는?', opts: ['파죽지세', '전광석화', '기세등등', '일망타진'], tip: '破竹之勢' },
      { q: '‘그물을 한 번 쳐서 물고기를 모조리 잡음’을 뜻하는 사자성어는?', opts: ['일망타진', '일거양득', '일석이조', '일사불란'], tip: '一網打盡' },
      { q: '‘질서가 정연하여 조금도 어지럽지 않음’을 뜻하는 사자성어는?', opts: ['일사불란', '일사천리', '일목요연', '일편단심'], tip: '一絲不亂' },
      { q: '‘한눈에 보아도 분명하게 알 수 있음’을 뜻하는 사자성어는?', opts: ['일목요연', '일사불란', '일목십행', '명약관화'], tip: '一目瞭然' }
    ],
    hard: [
      { q: '안내 소책자(pamphlet)의 바른 외래어 표기는?', opts: ['팸플릿', '팜플렛', '팸플렛', '팜플릿'], tip: '외래어 표기법: 팸플릿(pamphlet)' },
      { q: '설문조사(enquête)의 바른 외래어 표기는?', opts: ['앙케트', '앙케이트', '앙퀘트', '앙퀘이트'], tip: '외래어 표기법: 앙케트(enquête)' },
      { q: '터무니없는 말(nonsense)의 바른 외래어 표기는?', opts: ['난센스', '넌센스', '넌쎈스', '난쎈스'], tip: '외래어 표기법: 난센스(nonsense)' },
      { q: '연주·공연 목록(repertory)의 바른 외래어 표기는?', opts: ['레퍼토리', '레파토리', '레퍼터리', '레파터리'], tip: '외래어 표기법: 레퍼토리(repertory)' },
      { q: '여러 음식을 덜어 먹는 식당(buffet)의 바른 표기는?', opts: ['뷔페', '부페', '뷔폐', '부폐'], tip: '외래어 표기법: 뷔페(buffet)' },
      { q: '수학에서 ‘가장 큰 값’의 바른 한글 맞춤법은?', opts: ['최댓값', '최대값', '최댁값', '최댇값'], tip: '한자어+고유어 합성어: 최댓값' },
      { q: '다음 중 사이시옷을 적는 한자어(예외 6어 중 하나)는?', opts: ['횟수', '개수', '대가', '초점'], tip: '한자어 사이시옷 6어: 곳간·셋방·숫자·찻간·툇간·횟수' },
      { q: '다음 중 사이시옷을 적지 않는 말은?', opts: ['초점', '촛불', '찻잔', '예삿일'], tip: '초점(焦點)은 한자어라 사이시옷 X' },
      { q: '‘다른 것으로 대신함’을 뜻하는 바른 표기는?', opts: ['갈음', '가름', '가늠', '거름'], tip: '대신함=갈음, 나눔=가름' },
      { q: '‘보통 있는 흔한 일’의 바른 표기는?', opts: ['예삿일', '예사일', '옛삿일', '예삿닐'], tip: "한자어+고유어 합성어: '예삿일'" },
      { q: '‘생각을 깊이 하다’를 뜻하는 부사의 바른 표기는?', opts: ['곰곰이', '곰곰히', '곰곰니', '곰곰리'], tip: "'곰곰이'가 바른 표기" },
      { q: '‘남보다 뒤에 떨어지다’의 바른 표기는?', opts: ['뒤처지다', '뒤쳐지다', '뒤처치다', '뒤쳐치다'], tip: "'뒤처지다'가 바른 표기" },
      { q: '‘어떤 일이 이루어지기를 원하다’의 바른 기본형은?', opts: ['바라다', '바래다', '바래요', '바르다'], tip: "'바라다(바라/바란다)'" },
      { q: '‘어떻게 되었든 간에’의 바른 표기는?', opts: ['어쨌든', '어쨋든', '어쨌던', '어쨋던'], tip: "'어쨌든'이 바른 표기" },
      { q: '다음 중 ‘율/률’ 표기가 틀린 것은?', opts: ['합격율', '성공률', '백분율', '실패율'], tip: '받침(ㄴ 제외) 뒤는 률 → 합격률' },
      { q: '봄철 해산물(문어과 연체동물)의 바른 표준어 표기는?', opts: ['주꾸미', '쭈꾸미', '주꼬미', '쭈꼬미'], tip: "표준어는 '주꾸미'" },
      { q: '‘행사의 시작을 알리는 ___’ 빈칸에 바른 표기는?', opts: ['인사말', '인삿말', '인사먈', '인산말'], tip: "'인사말·머리말'은 사이시옷 X" },
      { q: '‘고통이나 슬픔이 뼈에 ___’ 빈칸에 바른 표기는?', opts: ['사무치다', '사뭇치다', '사무티다', '사뭇히다'], tip: "'사무치다'가 바른 표기" },
      { q: '‘매우 드물고 신기하다’의 바른 표기는?', opts: ['희한하다', '희안하다', '히한하다', '히안하다'], tip: "한자어 稀罕 → '희한하다'" },
      { q: '‘쇠고기를 넣고 얼큰하게 끓인 국’의 바른 표기는?', opts: ['육개장', '육계장', '육게장', '륙개장'], tip: "'육개장'이 바른 표기" },
      { q: '수학에서 ‘가장 작은 값’의 바른 한글 맞춤법은?', opts: ['최솟값', '최소값', '최속값', '최솓값'], tip: '한자어+고유어 합성어: 최솟값' },
      { q: '수학에서 ‘대략적인 값’의 바른 한글 맞춤법은?', opts: ['근삿값', '근사값', '근삭값', '근삳값'], tip: '한자어+고유어 합성어: 근삿값' },
      { q: '다음 중 한자어 사이시옷 예외 6어에 포함되지 않는 것은?', opts: ['대가', '곳간', '셋방', '찻간'], tip: '예외 6어: 곳간·셋방·숫자·찻간·툇간·횟수' },
      { q: '다음 중 ‘율/률’ 표기가 바른 것은?', opts: ['선율', '성공율', '출생율', '합격율'], tip: 'ㄴ 받침 뒤는 율 → 선율(旋律)' },
      { q: '다음 중 ‘열/렬’ 표기가 바른 것은?', opts: ['나열', '행열', '직열', '병열'], tip: '모음 뒤는 열(나열), 받침 뒤는 렬(행렬·직렬·병렬)' },
      { q: '‘승부를 둘로 나누다’의 바른 표기는?', opts: ['가름', '갈음', '가늠', '거름'], tip: '나눔=가름, 대신함=갈음' },
      { q: '‘목표나 방향을 어림잡아 헤아림’의 바른 표기는?', opts: ['가늠', '가름', '갈음', '거름'], tip: '어림잡음=가늠' },
      { q: '‘색이 바래다’의 기본형으로 바른 것은?', opts: ['바래다', '바라다', '바르다', '배래다'], tip: '색이 옅어짐=바래다, 원함=바라다' },
      { q: '‘음식을 ___ 먹다’(남김없이 죄다) 바른 표기는?', opts: ['깡그리', '강그리', '깡글이', '깡그르'], tip: "'깡그리'가 바른 표기" },
      { q: '‘아무렇지도 않은 듯이’의 바른 표기는?', opts: ['태연히', '태연이', '태연니', '태연리'], tip: "'태연하다' → '태연히'" },
      { q: '‘일이 뜻대로 되지 않아 애가 탐’의 바른 표기는?', opts: ['안달복달', '안달북달', '안탈복탈', '안달복탈'], tip: "'안달복달'이 바른 표기" },
      { q: '‘남의 눈을 속여 거짓으로 꾸밈’의 바른 표기는?', opts: ['눈가림', '눈가름', '눈갈음', '눈가늠'], tip: "'눈가림'이 바른 표기" },
      { q: '‘지나간 일을 회상할 때’ 쓰는 어미의 바른 표기는?', opts: ['-던', '-든', '-던지', '-든지'], tip: '과거 회상=-던, 선택=-든' },
      { q: '‘사과___ 배___ 아무거나 좋다’ 빈칸에 바른 표기는?', opts: ['든', '던', '듼', '던지'], tip: '선택의 나열은 -든' },
      { q: '‘어제 보___ 영화가 재미있었다’ 빈칸에 바른 표기는?', opts: ['던', '든', '듼', '든지'], tip: '과거 회상은 -던' },
      { q: '‘실제보다 지나치게 과장함’의 바른 표기는?', opts: ['부풀리다', '부풀이다', '부풀이하다', '부플리다'], tip: "'부풀리다'가 바른 표기" },
      { q: '‘머리카락을 ___’ 빈칸에 바른 표기는?', opts: ['빗기다', '빗끼다', '빚기다', '빛기다'], tip: "'빗다'의 사동형 '빗기다'" },
      { q: '‘만두를 예쁘게 ___’ 빈칸에 바른 표기는?', opts: ['빚다', '빗다', '빛다', '빋다'], tip: '만두·도자기 만들기=빚다' },
      { q: '‘책의 앞부분에 적는 글’의 바른 표기는?', opts: ['머리말', '머릿말', '머린말', '머리먈'], tip: '머리말·꼬리말·인사말은 사이시옷 X' },
      { q: '‘글의 끝에 덧붙이는 말’의 바른 표기는?', opts: ['꼬리말', '꼬릿말', '꼬린말', '꼬리먈'], tip: "'꼬리말'은 사이시옷 X" },
      { q: '‘고기가 씹히지 않을 만큼 질기다’가 아닌 ‘먹을 것이 넉넉하다’의 바른 표기는?', opts: ['푸짐하다', '푸짐히다', '푸짐허다', '푸집하다'], tip: "'푸짐하다'" },
      { q: '유럽식 식당(bistro)이나 화실·공방(atelier)의 바른 외래어 표기는?', opts: ['아틀리에', '아뜰리에', '아틀리애', '아뜰리애'], tip: '외래어 표기법: 아틀리에' },
      { q: '서양 요리 소스(mayonnaise)의 바른 외래어 표기는?', opts: ['마요네즈', '마요네스', '마요내즈', '마요네쓰'], tip: '외래어 표기법: 마요네즈' },
      { q: '이탈리아 파스타(spaghetti)의 바른 외래어 표기는?', opts: ['스파게티', '스파게띠', '스빠게티', '스파개티'], tip: '외래어 표기법: 스파게티' },
      { q: '스포츠 경기(championship)의 바른 외래어 표기는?', opts: ['챔피언십', '챔피언쉽', '챔피온십', '챔피온쉽'], tip: '외래어 표기법: 챔피언십' },
      { q: '의학·과학 용어(allergy)의 바른 외래어 표기는?', opts: ['알레르기', '알러지', '알래르기', '알레르키'], tip: '외래어 표기법: 알레르기' },
      { q: '영화 장르(thriller)의 바른 외래어 표기는?', opts: ['스릴러', '쓰릴러', '스릴라', '쓰릴라'], tip: '외래어 표기법: 스릴러' },
      { q: '컴퓨터 오류(bug)가 아닌 ‘저장소(cache)’의 바른 외래어 표기는?', opts: ['캐시', '캐쉬', '케시', '케쉬'], tip: '외래어 표기법: 캐시' },
      { q: '프랑스어 ‘첫 등장(début)’의 바른 외래어 표기는?', opts: ['데뷔', '데뷰', '대뷔', '대뷰'], tip: '외래어 표기법: 데뷔' },
      { q: '음악·문학의 ‘갈래(genre)’의 바른 외래어 표기는?', opts: ['장르', '쟝르', '잔르', '장느'], tip: '외래어 표기법: 장르' },
      { q: '‘상표·제품명(brand)’의 바른 외래어 표기는?', opts: ['브랜드', '브렌드', '블랜드', '브랜트'], tip: '외래어 표기법: 브랜드' },
      { q: '‘기념품(souvenir)’이 아닌 ‘일회용 소형 책자(brochure)’의 바른 표기는?', opts: ['브로슈어', '브로셔', '브로슈아', '브로샤'], tip: '외래어 표기법: 브로슈어' },
      { q: '‘소리를 낼 수 없는 상태로 몹시 놀람’의 바른 표기는?', opts: ['기절초풍', '기절초붕', '기절초펑', '기절초품'], tip: '氣絶焦風' },
      { q: '‘뿔을 바로잡으려다 소를 죽임’을 뜻하는 사자성어는?', opts: ['교각살우', '우이독경', '소탐대실', '견강부회'], tip: '矯角殺牛' },
      { q: '‘작은 것을 탐하다가 큰 것을 잃음’을 뜻하는 사자성어는?', opts: ['소탐대실', '교각살우', '어부지리', '자승자박'], tip: '小貪大失' },
      { q: '‘이치에 맞지 않는 말을 억지로 끌어다 붙임’을 뜻하는 사자성어는?', opts: ['견강부회', '아전인수', '궤변론', '언어도단'], tip: '牽强附會' },
      { q: '‘자기가 만든 줄로 자기 몸을 묶음’을 뜻하는 사자성어는?', opts: ['자승자박', '자업자득', '자화자찬', '자포자기'], tip: '自繩自縛' },
      { q: '‘불을 보듯 뻔하게 명백함’을 뜻하는 사자성어는?', opts: ['명약관화', '일목요연', '백일하에', '명명백백'], tip: '明若觀火' },
      { q: '‘소 잃고 외양간 고친다’와 같은 뜻의 사자성어는?', opts: ['망양보뢰', '사후약방문', '유비무환', '각주구검'], tip: '亡羊補牢' },
      { q: '‘변화를 모르고 융통성 없이 낡은 방식만 고집함’을 뜻하는 사자성어는?', opts: ['각주구검', '망양보뢰', '수주대토', '우공이산'], tip: '刻舟求劍' },
      { q: '‘남의 힘에 의지해 세력을 부림’을 뜻하는 사자성어는?', opts: ['호가호위', '견물생심', '토사구팽', '결초보은'], tip: '狐假虎威' },
      { q: '‘쓸모가 다하면 버림받음’을 뜻하는 사자성어는?', opts: ['토사구팽', '호가호위', '결초보은', '배은망덕'], tip: '兎死狗烹' },
      { q: '‘죽어서도 잊지 않고 은혜를 갚음’을 뜻하는 사자성어는?', opts: ['결초보은', '각골난망', '백골난망', '은혜보답'], tip: '結草報恩' },
      { q: '‘가르치고 배우면서 스승과 제자가 함께 성장함’을 뜻하는 사자성어는?', opts: ['교학상장', '청출어람', '온고지신', '절차탁마'], tip: '敎學相長' },
      { q: '‘옥을 갈고 닦듯 학문과 덕행을 끊임없이 연마함’을 뜻하는 사자성어는?', opts: ['절차탁마', '교학상장', '형설지공', '주경야독'], tip: '切磋琢磨' }
    ]
  };

  function makeSpelling(diff, usedMap) {
    var pool = SPELLING[diff] || SPELLING.mid;
    var prompts = pool.map(function (it) { return it.q; });
    var idx = drawStaticIdx('spelling:' + diff, prompts, usedMap);
    var item = pool[idx];
    var correct = item.opts[0];
    var order = shuffle(item.opts);
    return {
      genre: 'spelling', genreLabel: '✏️ 어문·맞춤법', type: 'choice', subType: 'spelling:' + diff,
      prompt: item.q, sub: '표준어·맞춤법·외래어 표기!',
      options: order, answer: order.indexOf(correct), tip: item.tip
    };
  }

  /* =========================================================
     4. 상식 · 경제 · 역사 · 과학 · 지리 · IT (trivia) — 하 < 중 < 상
     ========================================================= */
  var TRIVIA = {
    easy: [
      { q: '태양계에서 가장 큰 행성은?', opts: ['목성', '토성', '지구', '해왕성'], tip: '목성' },
      { q: '한글을 창제한 조선의 왕은?', opts: ['세종대왕', '태조', '정조', '영조'], tip: '세종대왕' },
      { q: '임진왜란이 일어난 해는?', opts: ['1592년', '1492년', '1692년', '1792년'], tip: '1592년' },
      { q: '3·1 운동이 일어난 해는?', opts: ['1919년', '1909년', '1929년', '1945년'], tip: '1919년' },
      { q: '대한민국이 광복을 맞이한 해는?', opts: ['1945년', '1943년', '1948년', '1950년'], tip: '1945년' },
      { q: '세계에서 면적이 가장 넓은 나라는?', opts: ['러시아', '캐나다', '중국', '미국'], tip: '러시아' },
      { q: '만유인력의 법칙을 발표한 과학자는?', opts: ['뉴턴', '아인슈타인', '갈릴레오', '케플러'], tip: '아이작 뉴턴' },
      { q: '2024년 노벨 문학상을 수상한 한국 작가는?', opts: ['한강', '김초엽', '박경리', '황석영'], tip: '한강' },
      { q: '서울특별시의 자치구는 모두 몇 개일까?', opts: ['25개', '20개', '30개', '18개'], tip: '25개 자치구' },
      { q: '지구 대기에서 가장 큰 비중(약 78%)을 차지하는 기체는?', opts: ['질소', '산소', '아르곤', '이산화탄소'], tip: '질소 약 78%, 산소 약 21%' },
      { q: '호주의 수도는?', opts: ['캔버라', '시드니', '멜버른', '퍼스'], tip: '호주 수도는 캔버라' },
      { q: '캐나다의 수도는?', opts: ['오타와', '토론토', '밴쿠버', '몬트리올'], tip: '캐나다 수도는 오타와' },
      { q: '브라질의 수도는?', opts: ['브라질리아', '리우데자네이루', '상파울루', '살바도르'], tip: '브라질 수도는 브라질리아' },
      { q: '튀르키예의 수도는?', opts: ['앙카라', '이스탄불', '이즈미르', '안탈리아'], tip: '튀르키예 수도는 앙카라' },
      { q: '노벨상 시상 분야에 포함되지 않는 학문은?', opts: ['수학', '경제학', '생리의학', '문학'], tip: '수학은 필즈상·아벨상' },
      { q: 'UN 안전보장이사회 상임이사국은 모두 몇 개국?', opts: ['5개국', '7개국', '10개국', '15개국'], tip: '미·영·프·중·러 5개국' },
      { q: '인플레이션이 지속될 때 화폐의 실질 구매력은?', opts: ['하락한다', '상승한다', '변함없다', '2배가 된다'], tip: '물가 상승 → 화폐 실질가치 하락' },
      { q: '웹페이지의 구조를 작성하는 표준 마크업 언어는?', opts: ['HTML', 'SQL', 'TCP', 'JPEG'], tip: 'HyperText Markup Language' },
      { q: '인체에서 가장 큰 기관(장기)은?', opts: ['피부', '간', '폐', '위'], tip: '피부' },
      { q: '태양계에서 가장 뜨거운 행성은?', opts: ['금성', '수성', '화성', '목성'], tip: '두꺼운 CO₂ 온실효과로 금성이 최고온' },
      { q: '태양계에서 태양에 가장 가까운 행성은?', opts: ['수성', '금성', '지구', '화성'], tip: '수성-금성-지구-화성 순' },
      { q: '대한민국의 국보 제1호(현 지정번호 폐지 전 1호) 문화재는?', opts: ['숭례문', '흥인지문', '불국사', '첨성대'], tip: '서울 숭례문(남대문)' },
      { q: '대한민국 최초의 한글 소설로 알려진 작품은?', opts: ['홍길동전', '춘향전', '심청전', '구운몽'], tip: '허균의 《홍길동전》' },
      { q: '세계에서 가장 긴 강 중 하나로 이집트를 흐르는 강은?', opts: ['나일강', '아마존강', '양쯔강', '도나우강'], tip: '아프리카 나일강' },
      { q: '세계에서 가장 높은 산은?', opts: ['에베레스트산', 'K2', '킬리만자로', '몽블랑'], tip: '히말라야 에베레스트(8,848m)' },
      { q: '대한민국에서 가장 높은 산은?', opts: ['한라산', '지리산', '설악산', '북한산'], tip: '제주 한라산(1,947m)' },
      { q: '우리나라에서 가장 긴 강은?', opts: ['낙동강', '한강', '금강', '영산강'], tip: '낙동강(약 510km)' },
      { q: '물의 화학식은?', opts: ['H₂O', 'CO₂', 'NaCl', 'O₂'], tip: '수소 2 + 산소 1 = H₂O' },
      { q: '소금(염화나트륨)의 화학식은?', opts: ['NaCl', 'H₂O', 'HCl', 'CaCO₃'], tip: 'NaCl(염화나트륨)' },
      { q: '식물이 빛 에너지를 이용해 양분을 만드는 작용은?', opts: ['광합성', '호흡', '증산', '발효'], tip: '광합성' },
      { q: '지구가 태양 주위를 한 바퀴 도는 운동을 무엇이라 할까?', opts: ['공전', '자전', '회전', '세차'], tip: '공전(약 365일)' },
      { q: '지구가 스스로 축을 중심으로 하루에 한 바퀴 도는 운동은?', opts: ['자전', '공전', '편향', '진동'], tip: '자전(약 24시간)' },
      { q: '달이 태양을 가려 낮에 어두워지는 천문 현상은?', opts: ['일식', '월식', '유성우', '오로라'], tip: '태양-달-지구 순: 일식' },
      { q: '지구의 그림자에 달이 가려지는 천문 현상은?', opts: ['월식', '일식', '백야', '극야'], tip: '태양-지구-달 순: 월식' },
      { q: '고려를 건국한 왕은?', opts: ['태조 왕건', '광종', '성종', '공민왕'], tip: '918년 태조 왕건' },
      { q: '조선을 건국한 왕은?', opts: ['태조 이성계', '태종 이방원', '세종', '세조'], tip: '1392년 태조 이성계' },
      { q: '임진왜란 때 거북선을 이끌고 한산도 대첩을 승리로 이끈 장군은?', opts: ['이순신', '권율', '강감찬', '을지문덕'], tip: '충무공 이순신' },
      { q: '행주대첩을 승리로 이끈 조선의 장군은?', opts: ['권율', '이순신', '김시민', '곽재우'], tip: '권율 장군' },
      { q: '귀주대첩에서 거란군을 크게 물리친 고려의 장군은?', opts: ['강감찬', '서희', '윤관', '최영'], tip: '1019년 강감찬 귀주대첩' },
      { q: '살수대첩에서 수나라 대군을 물리친 고구려의 장군은?', opts: ['을지문덕', '연개소문', '광개토대왕', '온달'], tip: '612년 을지문덕 살수대첩' },
      { q: '미국의 수도는?', opts: ['워싱턴 D.C.', '뉴욕', '로스앤젤레스', '시카고'], tip: '미국 수도는 워싱턴 D.C.' },
      { q: '이탈리아의 수도는?', opts: ['로마', '밀라노', '베네치아', '나폴리'], tip: '이탈리아 수도는 로마' },
      { q: '독일의 수도는?', opts: ['베를린', '뮌헨', '프랑크푸르트', '함부르크'], tip: '독일 수도는 베를린' },
      { q: '스페인의 수도는?', opts: ['마드리드', '바르셀로나', '세비야', '발렌시아'], tip: '스페인 수도는 마드리드' },
      { q: '베트남의 수도는?', opts: ['하노이', '호찌민', '다낭', '나트랑'], tip: '베트남 수도는 하노이' },
      { q: '인도의 수도는?', opts: ['뉴델리', '뭄바이', '방갈로르', '콜카타'], tip: '인도 수도는 뉴델리' },
      { q: '뉴질랜드의 수도는?', opts: ['웰링턴', '오클랜드', '크라이스트처치', '퀸스타운'], tip: '뉴질랜드 수도는 웰링턴' },
      { q: '오스트리아의 수도는?', opts: ['빈', '잘츠부르크', '그라츠', '인스브루크'], tip: '오스트리아 수도는 빈(비엔나)' },
      { q: '이집트의 수도는?', opts: ['카이로', '알렉산드리아', '룩소르', '기자'], tip: '이집트 수도는 카이로' },
      { q: '인간의 정상 체온에 가장 가까운 온도는?', opts: ['36.5℃', '34.5℃', '38.5℃', '39.5℃'], tip: '정상 체온 약 36.5℃' },
      { q: '혈액 속에서 산소를 운반하는 세포는?', opts: ['적혈구', '백혈구', '혈소판', '혈장'], tip: '적혈구(헤모글로빈)' },
      { q: '상처가 났을 때 혈액을 응고시키는 혈액 성분은?', opts: ['혈소판', '적혈구', '백혈구', '림프구'], tip: '혈소판' },
      { q: '소리가 전달될 수 없는 공간은?', opts: ['진공', '물속', '공기 중', '철로'], tip: '소리는 매질이 필요한 파동 → 진공 전파 불가' },
      { q: '컴퓨터의 중앙처리장치를 뜻하는 약자는?', opts: ['CPU', 'RAM', 'SSD', 'USB'], tip: 'Central Processing Unit' },
      { q: '컴퓨터 전원을 끄면 내용이 사라지는 휘발성 주기억장치는?', opts: ['RAM', 'SSD', 'HDD', 'ROM'], tip: 'RAM(Random Access Memory)' },
      { q: '국제올림픽위원회(IOC)의 오륜기 5개 고리가 상징하는 것은?', opts: ['5대륙', '5대양', '5개 종목', '5개 언어'], tip: '아시아·아프리카·아메리카·유럽·오세아니아 5대륙' },
      { q: '세계에서 인구가 가장 많은 나라(2024년 이후 기준)는?', opts: ['인도', '중국', '미국', '인도네시아'], tip: '2023년 이후 인도가 세계 1위' },
      { q: '레오나르도 다빈치가 그린 대표 초상화 작품은?', opts: ['모나리자', '별이 빛나는 밤', '절규', '진주 귀걸이를 한 소녀'], tip: '루브르 박물관 소장 《모나리자》' },
      { q: '빈센트 반 고흐의 대표작은?', opts: ['별이 빛나는 밤', '모나리자', '최후의 만찬', '게르니카'], tip: '반 고흐 《별이 빛나는 밤》' },
      { q: '파블로 피카소가 스페인 내전의 참상을 그린 대표작은?', opts: ['게르니카', '절규', '해바라기', '수련'], tip: '피카소 《게르니카》' },
      { q: '우리나라 최초의 국립공원으로 지정된 산은?', opts: ['지리산', '설악산', '한라산', '속리산'], tip: '1967년 지리산 국립공원 1호' },
      { q: '1기압에서 순수한 물이 끓는 온도는?', opts: ['100℃', '90℃', '110℃', '80℃'], tip: '1기압 끓는점 100℃' },
      { q: '지구에서 가장 넓은 대양(바다)은?', opts: ['태평양', '대서양', '인도양', '북극해'], tip: '태평양' },
      { q: '유엔(UN) 본부가 위치한 도시는?', opts: ['뉴욕', '제네바', '워싱턴 D.C.', '파리'], tip: '미국 뉴욕' }
    ],
    mid: [
      { q: '스위스의 실질적 수도(연방정부 소재지)는?', opts: ['베른', '취리히', '제네바', '바젤'], tip: '스위스 수도는 베른' },
      { q: '훈민정음이 공식 반포된 해는?', opts: ['1446년', '1443년', '1450년', '1438년'], tip: '1443년 창제, 1446년 반포' },
      { q: '갑오개혁이 단행된 해는?', opts: ['1894년', '1884년', '1897년', '1905년'], tip: '1894년 갑오개혁' },
      { q: '조선의 기본 법전 《경국대전》을 완성·반포한 왕은?', opts: ['성종', '세조', '세종', '태종'], tip: '성종 완성(1485)' },
      { q: '신라가 삼국통일을 완성한 해는?', opts: ['676년', '660년', '668년', '681년'], tip: '676년 통일 완성' },
      { q: '한국은행 기준금리를 최종 결정하는 기구는?', opts: ['금융통화위원회', '금융위원회', '금융감독원', '기획재정부'], tip: '한국은행 금융통화위원회' },
      { q: '경기 침체와 물가 상승이 동시에 나타나는 현상은?', opts: ['스태그플레이션', '디플레이션', '애그플레이션', '리플레이션'], tip: 'Stagnation + Inflation' },
      { q: '중앙은행이 국채 등을 매입해 시중에 유동성을 푸는 정책은?', opts: ['양적완화(QE)', '긴축정책', '지급준비율 인상', '공개시장매각'], tip: '양적완화(QE)' },
      { q: '기업의 시가총액을 당기순이익으로 나눈 주가 배수는?', opts: ['PER', 'PBR', 'ROE', 'EPS'], tip: 'PER = 시가총액÷순이익' },
      { q: '소득 분배의 불평등 정도를 0~1로 나타내는 지표는?', opts: ['지니계수', '엥겔계수', '빅맥지수', '실효세율'], tip: '지니계수' },
      { q: '조선 영조 때 군포 부담을 1필로 줄여준 세제 개혁은?', opts: ['균역법', '대동법', '영정법', '직전법'], tip: '1750년 영조 균역법' },
      { q: '1897년 고종이 환구단에서 선포한 국호는?', opts: ['대한제국', '대조선국', '대한민국', '광무제국'], tip: '1897년 대한제국 선포' },
      { q: '고려 무신정권 최충헌이 설치한 최고 권력 기구는?', opts: ['교정도감', '도병마사', '정방', '중방'], tip: '최충헌=교정도감' },
      { q: 'DNA 이중나선에서 아데닌(A)과 상보적으로 결합하는 염기는?', opts: ['티민(T)', '구아닌(G)', '사이토신(C)', '우라실(U)'], tip: 'DNA: A-T, G-C 결합' },
      { q: '절대영도(0 K)를 섭씨온도로 나타내면 약 몇 도?', opts: ['-273.15℃', '-173.15℃', '-373.15℃', '-273.15℉'], tip: '0 K = -273.15℃' },
      { q: '인체에서 인슐린을 분비해 혈당을 조절하는 기관은?', opts: ['이자(췌장)', '간', '콩팥', '지라'], tip: '이자(췌장)' },
      { q: '국제통화기금(IMF) 본부가 있는 도시는?', opts: ['워싱턴 D.C.', '뉴욕', '제네바', '런던'], tip: '워싱턴 D.C.' },
      { q: '유럽연합(EU) 집행위원회 본부가 위치한 도시는?', opts: ['브뤼셀', '프랑크푸르트', '제네바', '파리'], tip: '벨기에 브뤼셀' },
      { q: '가계 소비지출 중 식료품비가 차지하는 비율 지표는?', opts: ['엥겔계수', '지니계수', '슈바베지수', '소비자물가지수'], tip: '엥겔계수' },
      { q: 'HTTP에서 ‘요청한 페이지를 찾을 수 없음’ 상태 코드는?', opts: ['404', '200', '301', '500'], tip: '404 Not Found' },
      { q: 'HTTP에서 ‘요청 성공’을 뜻하는 기본 상태 코드는?', opts: ['200', '204', '302', '403'], tip: '200 OK' },
      { q: 'HTTP에서 ‘서버 내부 오류’를 뜻하는 상태 코드는?', opts: ['500', '400', '404', '304'], tip: '500 Internal Server Error' },
      { q: 'HTTPS 통신에서 암호화 보안을 제공하는 프로토콜은?', opts: ['TLS(SSL)', 'FTP', 'SMTP', 'DHCP'], tip: 'TLS/SSL 암호화' },
      { q: '도메인 이름을 IP 주소로 변환해 주는 인터넷 시스템은?', opts: ['DNS', 'CDN', 'VPN', 'NAT'], tip: 'Domain Name System' },
      { q: '관계형 데이터베이스(RDB) 조회에 쓰는 표준 질의 언어는?', opts: ['SQL', 'CSS', 'XML', 'YAML'], tip: 'Structured Query Language' },
      { q: '조선 광해군 때 공납을 쌀·포목·동전으로 통일해 걷기 시작한 제도는?', opts: ['대동법', '균역법', '영정법', '과전법'], tip: '1608년 경기도 대동법 실시' },
      { q: '조선 정조가 화성(수원화성) 축조에 거중기를 설계하도록 맡긴 실학자는?', opts: ['정약용', '박지원', '박제가', '유형원'], tip: '다산 정약용' },
      { q: '《열하일기》를 지은 조선 후기 북학파 실학자는?', opts: ['박지원', '정약용', '이익', '홍대용'], tip: '연암 박지원' },
      { q: '고려 시대 《삼국사기》를 편찬한 학자는?', opts: ['김부식', '일연', '이규보', '안향'], tip: '1145년 김부식 《삼국사기》' },
      { q: '고려 시대 《삼국유사》를 저술한 승려는?', opts: ['일연', '김부식', '지눌', '의천'], tip: '일연 《삼국유사》' },
      { q: '1876년 조선이 일본과 체결한 최초의 근대적 불평등 조약은?', opts: ['강화도 조약', '조미수호통상조약', '제물포 조약', '을사늑약'], tip: '1876년 강화도 조약(조일수호조규)' },
      { q: '1905년 일제가 대한제국의 외교권을 강탈한 조약은?', opts: ['을사늑약', '한일병합조약', '정미7조약', '가쓰라-태프트 밀약'], tip: '1905년 을사늑약' },
      { q: '1919년 3·1 운동 직후 상하이에 수립된 독립운동 최고 기구는?', opts: ['대한민국 임시정부', '신간회', '조선의용대', '대한독립군'], tip: '1919년 4월 대한민국 임시정부' },
      { q: '1920년 김좌진 장군이 이끈 북로군정서가 크게 승리한 전투는?', opts: ['청산리 대첩', '봉오동 전투', '쌍성보 전투', '대전자령 전투'], tip: '1920년 청산리 대첩' },
      { q: '1920년 홍범도 장군이 대한독립군을 이끌고 승리한 전투는?', opts: ['봉오동 전투', '청산리 대첩', '자유시 참변', '보천보 전투'], tip: '1920년 6월 봉오동 전투' },
      { q: '1960년 부정선거에 항거해 이승만 정권을 무너뜨린 민주화 운동은?', opts: ['4·19 혁명', '5·18 민주화운동', '6월 민주항쟁', '부마민주항쟁'], tip: '1960년 4·19 혁명' },
      { q: '1987년 대통령 직선제 개헌을 이끌어 낸 전국적 민주화 운동은?', opts: ['6월 민주항쟁', '4·19 혁명', '5·18 민주화운동', '6·3 시위'], tip: '1987년 6월 민주항쟁' },
      { q: '기업이 자기자본을 활용해 얼마나 이익을 냈는지 나타내는 지표는?', opts: ['ROE', 'PER', 'PBR', 'EV'], tip: 'ROE = 당기순이익 ÷ 자기자본' },
      { q: '한 나라 국경 안에서 일정 기간 생산된 최종 재화·서비스의 총합은?', opts: ['GDP', 'GNP', 'CPI', 'PPI'], tip: '국내총생산(GDP)' },
      { q: '중앙은행이 기준금리를 인상할 때 일반적으로 나타나는 채권 가격 방향은?', opts: ['하락한다', '상승한다', '변동 없다', '2배가 된다'], tip: '금리와 채권 가격은 역관계' },
      { q: '원/달러 환율이 상승(원화 약세)할 때 일반적으로 유리해지는 부문은?', opts: ['수출 기업', '해외 여행객', '원자재 수입 기업', '유학생 송금'], tip: '환율 상승 → 수출 가격경쟁력↑' },
      { q: '기회비용을 올바르게 설명한 것은?', opts: ['선택으로 포기한 대안 중 가장 큰 가치', '이미 지출해 회수 불가한 비용', '포기한 모든 대안의 합', '실제 현금 지출액'], tip: '포기한 최선 대안의 가치' },
      { q: '세포에서 ATP(에너지)를 주로 생산하는 세포 소기관은?', opts: ['미토콘드리아', '리보솜', '골지체', '리소좀'], tip: '세포의 발전소: 미토콘드리아' },
      { q: '지구 대기권 중 오존층이 주로 분포하여 자외선을 흡수하는 층은?', opts: ['성층권', '대류권', '중간권', '열권'], tip: '성층권 오존층' },
      { q: '기상 현상(비·눈·구름)이 주로 발생하는 지구 대기층은?', opts: ['대류권', '성층권', '중간권', '열권'], tip: '대류권' },
      { q: '빛이 진공 속에서 1초 동안 이동하는 거리는 약 얼마일까?', opts: ['약 30만 km', '약 3만 km', '약 300만 km', '약 3,000 km'], tip: '광속 c ≈ 299,792 km/s' },
      { q: '주기율표에서 원자번호 1번 원소는?', opts: ['수소(H)', '헬륨(He)', '탄소(C)', '산소(O)'], tip: '1번 수소(H)' },
      { q: '주기율표에서 원소기호 Au가 뜻하는 금속은?', opts: ['금', '은', '구리', '알루미늄'], tip: 'Au=금, Ag=은' },
      { q: '주기율표에서 원소기호 Fe가 뜻하는 금속은?', opts: ['철', '납', '아연', '주석'], tip: 'Fe=철(Ferrum)' },
      { q: '세계무역기구(WTO) 본부가 있는 도시는?', opts: ['제네바', '브뤼셀', '뉴욕', '빈'], tip: '스위스 제네바' },
      { q: '국제사법재판소(ICJ)가 위치한 도시는?', opts: ['헤이그', '제네바', '파리', '스트라스부르'], tip: '네덜란드 헤이그' },
      { q: '북대서양조약기구(NATO) 본부가 위치한 도시는?', opts: ['브뤼셀', '런던', '베를린', '워싱턴 D.C.'], tip: '벨기에 브뤼셀' },
      { q: '유럽중앙은행(ECB) 본부가 위치한 도시는?', opts: ['프랑크푸르트', '브뤼셀', '파리', '취리히'], tip: '독일 프랑크푸르트' },
      { q: '세계보건기구(WHO) 본부가 위치한 도시는?', opts: ['제네바', '뉴욕', '로마', '파리'], tip: '스위스 제네바' },
      { q: '유네스코(UNESCO) 본부가 위치한 도시는?', opts: ['파리', '제네바', '뉴욕', '로마'], tip: '프랑스 파리' },
      { q: '남아프리카공화국의 행정 수도는?', opts: ['프리토리아', '요하네스버그', '더반', '케이프타운'], tip: '행정=프리토리아, 입법=케이프타운, 사법=블룸폰테인' },
      { q: '모로코의 수도는?', opts: ['라바트', '카사블랑카', '마라케시', '페스'], tip: '모로코 수도는 라바트' },
      { q: '파키스탄의 수도는?', opts: ['이슬라마바드', '카라치', '라호르', '페샤와르'], tip: '파키스탄 수도는 이슬라마바드' },
      { q: '카자흐스탄의 수도는?', opts: ['아스타나', '알마티', '쉼켄트', '카라간다'], tip: '카자흐스탄 수도는 아스타나' },
      { q: '미얀마의 수도는?', opts: ['네피도', '양곤', '만달레이', '바간'], tip: '미얀마 수도는 네피도' },
      { q: '대한민국 헌법상 대통령의 임기는?', opts: ['5년 단임', '4년 중임', '6년 단임', '5년 중임'], tip: '현행 헌법: 5년 단임제' },
      { q: '대한민국 국회의원의 임기는?', opts: ['4년', '5년', '3년', '6년'], tip: '국회의원 임기 4년' },
      { q: '근대 경제학의 아버지로 불리며 《국부론》을 쓴 학자는?', opts: ['애덤 스미스', '존 메이너드 케인스', '데이비드 리카도', '밀턴 프리드먼'], tip: '1776년 애덤 스미스 《국부론》' },
      { q: '《고용, 이자 및 화폐의 일반이론》으로 거시경제학을 연 학자는?', opts: ['존 메이너드 케인스', '애덤 스미스', '칼 마르크스', '프리드리히 하이에크'], tip: '1936년 케인스 《일반이론》' },
      { q: '《종의 기원》을 발표해 자연선택 진화론을 제시한 생물학자는?', opts: ['찰스 다윈', '그레고어 멘델', '루이 파스퇴르', '알렉산더 플레밍'], tip: '1859년 찰스 다윈 《종의 기원》' }
    ],
    hard: [
      { q: '이미 지출해 회수할 수 없어 합리적 선택에서 배제해야 할 비용은?', opts: ['매몰비용', '한계비용', '기회비용', '거래비용'], tip: '매몰비용(Sunk Cost)' },
      { q: '시가총액을 순자산(자본총계)으로 나눈 투자 지표는?', opts: ['PBR', 'PER', 'ROE', 'ROA'], tip: 'PBR = 시가총액÷순자산' },
      { q: '정보 비대칭으로 거래 전 시장에 저품질 상품만 남는 현상은?', opts: ['역선택', '도덕적 해이', '무임승차', '구축효과'], tip: '거래 전=역선택' },
      { q: '물가상승률과 실업률 사이의 반비례 관계를 나타낸 곡선은?', opts: ['필립스 곡선', '로렌츠 곡선', '래퍼 곡선', '쿠즈네츠 곡선'], tip: '필립스 곡선' },
      { q: '세율과 조세수입의 역U자 관계를 설명하는 경제학 곡선은?', opts: ['래퍼 곡선', '필립스 곡선', '로렌츠 곡선', '엥겔 곡선'], tip: '래퍼 곡선(Laffer Curve)' },
      { q: '정부 재정지출 확대가 금리를 올려 민간투자를 위축시키는 현상은?', opts: ['구축효과', '승수효과', '낙수효과', '베블런 효과'], tip: '구축효과(Crowding-out Effect)' },
      { q: '1944년 미 달러를 기축통화로 정한 국제 통화 체제는?', opts: ['브레턴우즈 체제', '킹스턴 체제', '플라자 합의', '스미소니언 협정'], tip: '1944년 브레턴우즈 체제' },
      { q: '1985년 G5가 달러 약세·엔화 강세에 합의한 국제 합의는?', opts: ['플라자 합의', '루브르 합의', '브레턴우즈 협정', '마스트리흐트 조약'], tip: '1985년 플라자 합의' },
      { q: '조선 시대 왕명의 출납을 담당했던 국왕 직속 비서 기관은?', opts: ['승정원', '사헌부', '사간원', '홍문관'], tip: '승정원' },
      { q: '고려 숙종 때 만든 고액 화폐 ‘은병’의 별칭은?', opts: ['활구', '건원중보', '해동통보', '상평통보'], tip: '은병 = 활구(闊口)' },
      { q: '1919년 김원봉이 만주 길림에서 조직한 항일 비밀결사는?', opts: ['의열단', '한인애국단', '신민회', '대한광복회'], tip: '1919.11 김원봉 의열단' },
      { q: '1907년 헤이그 특사 파견을 구실로 일제가 강제 체결한 조약은?', opts: ['한일신협약(정미7조약)', '을사늑약', '한일의정서', '기유각서'], tip: '1907년 정미7조약' },
      { q: '열역학 제2법칙에서 고립계의 무질서도를 나타내는 물리량은?', opts: ['엔트로피', '엔탈피', '내부에너지', '일함수'], tip: '엔트로피(Entropy)' },
      { q: '자기선속의 시간 변화가 유도기전력을 만든다는 전자기학 법칙은?', opts: ['패러데이 법칙', '쿨롱 법칙', '옴의 법칙', '가우스 법칙'], tip: '패러데이 전자기 유도 법칙' },
      { q: '아인슈타인이 1921년 노벨 물리학상을 수상한 직접적 업적은?', opts: ['광전효과 규명', '일반상대성 이론', '특수상대성 이론', '브라운 운동'], tip: '광전효과 법칙 발견' },
      { q: '물질 1몰(mol)에 들어 있는 입자 수(아보가드로 수)는 약 얼마?', opts: ['6.02×10²³', '6.02×10²²', '3.01×10²³', '6.63×10⁻³⁴'], tip: '아보가드로 수 ≈ 6.02×10²³' },
      { q: '혈액 응고 인자 합성에 필수적인 지용성 비타민은?', opts: ['비타민 K', '비타민 A', '비타민 D', '비타민 B12'], tip: '비타민 K' },
      { q: '멀어지는 은하의 빛이 긴 파장으로 치우치는 우주 팽창 증거는?', opts: ['적색편이', '청색편이', '회절현상', '편광현상'], tip: '적색편이' },
      { q: '지구의 자전 때문에 북반구에서 운동 방향이 오른쪽으로 휘는 힘은?', opts: ['코리올리 힘(전향력)', '원심력', '만유인력', '로런츠 힘'], tip: '전향력(코리올리 힘)' },
      { q: '수요의 가격탄력성이 비탄력적일 때 가격을 올리면 총수입은?', opts: ['증가한다', '감소한다', '변함없다', '절반이 된다'], tip: '비탄력적 수요: 가격↑ → 총수입↑' },
      { q: '정보 비대칭으로 계약 체결 후 대리인이 성실히 행동하지 않는 현상은?', opts: ['도덕적 해이', '역선택', '신호 발송', '선별'], tip: '계약 후=도덕적 해이(Moral Hazard)' },
      { q: '가격이 오를수록 과시 욕구 때문에 오히려 수요가 늘어나는 현상은?', opts: ['베블런 효과', '스놉 효과', '밴드왜건 효과', '기펜 재화'], tip: '베블런 효과(과시적 소비)' },
      { q: '남들이 많이 살수록 오히려 그 상품의 소비를 줄이는 현상은?', opts: ['스놉 효과', '밴드왜건 효과', '베블런 효과', '네트워크 효과'], tip: '스놉 효과(속물 효과)' },
      { q: '유행에 따라 남들이 사니까 덩달아 소비가 늘어나는 현상은?', opts: ['밴드왜건 효과', '스놉 효과', '베블런 효과', '구축효과'], tip: '밴드왜건 효과(편승 효과)' },
      { q: '다른 사람의 후생을 해치지 않고는 누구의 후생도 늘릴 수 없는 상태는?', opts: ['파레토 최적', '내시 균형', '코즈 정리', '애로의 불가능성'], tip: '파레토 효율(최적)' },
      { q: '게임이론에서 상대방 전략이 주어졌을 때 누구도 전략을 바꿀 유인이 없는 상태는?', opts: ['내시 균형', '파레토 최적', '죄수의 딜레마', '지배 전략'], tip: '내시 균형(Nash Equilibrium)' },
      { q: '금리가 매우 낮아 화폐를 더 풀어도 투자가 늘지 않는 케인스 경제학 현상은?', opts: ['유동성 함정', '구축효과', '화폐 환상', '피셔 효과'], tip: '유동성 함정(Liquidity Trap)' },
      { q: '명목금리 ≈ 실질금리 + 기대인플레이션율 관계를 나타내는 경제학 법칙은?', opts: ['피셔 방정식', '테일러 준칙', '오쿤의 법칙', '세이의 법칙'], tip: '어빙 피셔 방정식' },
      { q: '실업률 변화와 실질 GDP 성장률 간의 경험적 역관계를 뜻하는 법칙은?', opts: ['오쿤의 법칙', '그레셤의 법칙', '세이의 법칙', '엥겔의 법칙'], tip: '오쿤의 법칙(Okun’s Law)' },
      { q: '‘악화가 양화를 구축한다’로 요약되는 화폐 경제학 법칙은?', opts: ['그레셤의 법칙', '오쿤의 법칙', '세이의 법칙', '피셔 효과'], tip: '그레셤의 법칙' },
      { q: '‘공급이 스스로 수요를 창출한다’는 고전파 경제학 명제는?', opts: ['세이의 법칙', '그레셤의 법칙', '테일러 준칙', '리카도 대등정리'], tip: '장 바티스트 세이(Say’s Law)' },
      { q: '국제 무역에서 절대열위 국가도 상대적으로 유리한 재화에 특화하면 이익이라는 이론은?', opts: ['비교우위론', '절대우위론', '중상주의', '유치산업보호론'], tip: '데이비드 리카도 비교우위론' },
      { q: '소득 분배 상태를 누적 인구·소득 곡선으로 시각화해 지니계수 산출에 쓰는 곡선은?', opts: ['로렌츠 곡선', '필립스 곡선', '래퍼 곡선', 'IS-LM 곡선'], tip: '로렌츠 곡선' },
      { q: '1992년 유럽연합(EU) 출범과 단일통화 유로화 도입의 토대가 된 조약은?', opts: ['마스트리흐트 조약', '리스본 조약', '로마 조약', '솅겐 조약'], tip: '1992년 마스트리흐트 조약' },
      { q: '조선 시대 관리의 비리를 감찰하고 탄핵하던 사헌부와 함께 양사로 불린 기관은?', opts: ['사간원', '홍문관', '승정원', '의금부'], tip: '양사 = 사헌부 + 사간원' },
      { q: '조선 시대 국왕의 자문과 경연을 담당하며 삼사의 하나였던 기관은?', opts: ['홍문관', '의금부', '한성부', '춘추관'], tip: '삼사 = 사헌부·사간원·홍문관' },
      { q: '조선 시대 역사서(실록)의 편찬과 보관을 담당했던 관청은?', opts: ['춘추관', '예문관', '성균관', '교서관'], tip: '춘추관' },
      { q: '조선 시대 반역죄 등 중죄인을 국왕 명으로 심문하던 특별 사법 기구는?', opts: ['의금부', '형조', '포도청', '사헌부'], tip: '의금부' },
      { q: '고려 성종 때 최승로가 시무 28조를 올려 확립한 통치 이념은?', opts: ['유교 정치 이념', '불교 국교화', '도교 숭상', '북진 정책'], tip: '최승로 시무 28조 → 유교 통치 체제' },
      { q: '1927년 비타협적 민족주의 세력과 사회주의 세력이 합작해 결성한 단체는?', opts: ['신간회', '신민회', '독립협회', '의열단'], tip: '1927년 신간회' },
      { q: '1907년 안창호·양기탁 등이 비밀결사로 조직하고 대성학교·오산학교를 세운 단체는?', opts: ['신민회', '신간회', '보안회', '대한자강회'], tip: '1907년 신민회' },
      { q: '1931년 김구가 대한민국 임시정부의 침체를 극복하려 조직한 항일 의열 단체는?', opts: ['한인애국단', '의열단', '조선의용군', '한국광복군'], tip: '이봉창·윤봉길 의거의 한인애국단' },
      { q: '1940년 충칭에서 대한민국 임시정부가 창설한 정규 군대는?', opts: ['한국광복군', '대한독립군', '조선혁명군', '북로군정서'], tip: '1940년 한국광복군(지청천)' },
      { q: '1948년 5·10 총선거로 구성된 제헌국회가 제정·공포한 헌법의 공포일은?', opts: ['1948년 7월 17일', '1948년 8월 15일', '1948년 5월 10일', '1948년 6월 1일'], tip: '제헌절: 1948년 7월 17일' },
      { q: '기체의 압력과 부피가 일정 온도에서 반비례한다는 법칙은?', opts: ['보일의 법칙', '샤를의 법칙', '아보가드로 법칙', '돌턴의 법칙'], tip: 'PV = 일정 (보일의 법칙)' },
      { q: '일정 압력에서 기체의 부피가 절대온도에 비례한다는 법칙은?', opts: ['샤를의 법칙', '보일의 법칙', '헨리의 법칙', '라울의 법칙'], tip: 'V ∝ T (샤를의 법칙)' },
      { q: '유체의 속력이 빨라지면 압력이 낮아진다는 유체역학 원리는?', opts: ['베르누이 원리', '파스칼 원리', '아르키메데스 원리', '도플러 효과'], tip: '베르누이 정리' },
      { q: '파원과 관측자의 상대 운동에 따라 진동수가 다르게 관측되는 현상은?', opts: ['도플러 효과', '광전 효과', '콤프턴 효과', '홀 효과'], tip: '도플러 효과(구급차 사이렌)' },
      { q: '입자의 위치와 운동량을 동시에 정확히 측정할 수 없다는 양자역학 원리는?', opts: ['하이젠베르크 불확정성 원리', '파울리 배타 원리', '상보성 원리', '등가 원리'], tip: 'Δx·Δp ≥ ħ/2' },
      { q: '하나의 양자 상태에 두 개의 동일한 페르미온(전자 등)이 존재할 수 없다는 원리는?', opts: ['파울리 배타 원리', '불확정성 원리', '훈트 규칙', '드브로이 물질파'], tip: '파울리 배타 원리' },
      { q: '물체가 물속에서 밀어낸 유체의 무게만큼 부력을 받는다는 원리는?', opts: ['아르키메데스 원리', '파스칼 원리', '베르누이 원리', '토르첼리 정리'], tip: '아르키메데스 부력 원리' },
      { q: 'DNA에서 mRNA로 유전 정보가 복사되는 과정을 무엇이라 할까?', opts: ['전사', '번역', '복제', '역전사'], tip: 'DNA→mRNA=전사, mRNA→단백질=번역' },
      { q: 'mRNA 염기 서열을 바탕으로 리보솜에서 단백질을 합성하는 과정은?', opts: ['번역', '전사', '복제', '분열'], tip: '번역(Translation)' },
      { q: 'RNA에서 DNA를 합성할 때 사용하는 효소는?', opts: ['역전사효소', 'DNA 중합효소', '제한효소', '리가아제'], tip: '역전사효소(Reverse Transcriptase)' },
      { q: '이진 탐색(Binary Search)의 최악 시간 복잡도는?', opts: ['O(log n)', 'O(n)', 'O(n log n)', 'O(1)'], tip: '매 단계 절반 축소 → O(log n)' },
      { q: '병합 정렬(Merge Sort)의 최악 시간 복잡도는?', opts: ['O(n log n)', 'O(n²)', 'O(log n)', 'O(n)'], tip: '항상 O(n log n) 보장' },
      { q: '선입선출(FIFO) 방식으로 동작하는 기본 자료구조는?', opts: ['큐(Queue)', '스택(Stack)', '힙(Heap)', '트라이(Trie)'], tip: 'Queue=FIFO, Stack=LIFO' },
      { q: '후입선출(LIFO) 방식으로 동작하는 기본 자료구조는?', opts: ['스택(Stack)', '큐(Queue)', '해시테이블', '연결리스트'], tip: 'Stack=LIFO' },
      { q: 'OSI 7계층 중 IP 주소 기반 라우팅을 담당하는 계층은?', opts: ['3계층(네트워크)', '2계층(데이터링크)', '4계층(전송)', '7계층(응용)'], tip: 'L3 네트워크 계층(IP)' },
      { q: 'OSI 7계층 중 TCP/UDP 포트 기반 종단 간 전송을 담당하는 계층은?', opts: ['4계층(전송)', '3계층(네트워크)', '5계층(세션)', '2계층(데이터링크)'], tip: 'L4 전송 계층(TCP/UDP)' },
      { q: '공개키 암호화 방식의 대표적인 알고리즘은?', opts: ['RSA', 'AES', 'SHA-256', 'MD5'], tip: 'RSA=비대칭(공개키), AES=대칭키, SHA-256=해시' },
      { q: '분산 시스템에서 일관성(C)·가용성(A)·분할 내성(P) 중 최대 두 가지만 동시 만족한다는 정리는?', opts: ['CAP 정리', 'ACID 원칙', 'BASE 모델', '암달의 법칙'], tip: '에릭 브루어 CAP 정리' },
      { q: '프로세스들이 서로 상대방이 가진 자원을 기다리며 무한 대기하는 상태는?', opts: ['교착 상태(Deadlock)', '경쟁 상태(Race)', '기아 상태(Starvation)', '스래싱(Thrashing)'], tip: 'Deadlock(교착 상태)' },
      { q: '데이터베이스 트랜잭션의 4대 성질(ACID)에서 A가 뜻하는 것은?', opts: ['원자성(Atomicity)', '가용성(Availability)', '비동기성(Async)', '인증성(Auth)'], tip: 'Atomicity·Consistency·Isolation·Durability' },
      { q: '탄소 원자가 육각형 벌집 모양의 단일 원자층으로 배열된 신소재는?', opts: ['그래핀', '풀러렌', '탄소나노튜브', '실리콘카바이드'], tip: '2차원 탄소 신소재 그래핀(Graphene)' }
    ]
  };

  function makeTrivia(diff, usedMap) {
    var pool = TRIVIA[diff] || TRIVIA.mid;
    var prompts = pool.map(function (it) { return it.q; });
    var idx = drawStaticIdx('trivia:' + diff, prompts, usedMap);
    var item = pool[idx];
    var correct = item.opts[0];
    var order = shuffle(item.opts);
    return {
      genre: 'trivia', genreLabel: '🌍 시사·상식', type: 'choice', subType: 'trivia:' + diff,
      prompt: item.q, sub: '정확한 답을 골라라!',
      options: order, answer: order.indexOf(correct), tip: item.tip
    };
  }

  function makeLogicQuestion(diff, usedMap) {
    var pool = LOGIC[diff] || LOGIC.mid;
    var prompts = pool.map(function (it) { return it.q; });
    var idx = drawStaticIdx('logic:' + diff, prompts, usedMap);
    var item = pool[idx];
    var correct = item.opts[0];
    var order = shuffle(item.opts);
    return {
      genre: 'puzzle', genreLabel: '🧠 논리·추론', type: 'choice', subType: 'puzzle-logic',
      prompt: item.q, sub: '논리 함정을 피해라!',
      options: order, answer: order.indexOf(correct), tip: item.tip
    };
  }

  var GENRES = ['arith', 'puzzle', 'spelling', 'trivia'];

  function makeStaticQuestion(diff, genre, usedMap) {
    if (genre === 'spelling') return makeSpelling(diff, usedMap);
    if (genre === 'trivia') return makeTrivia(diff, usedMap);
    return makeLogicQuestion(diff, usedMap);
  }

  function makeDynamicQuestion(diff, genre, usedMap, avoidSub) {
    var bucket = genre + ':' + diff;
    var last = null;
    for (var attempt = 0; attempt < DYN_RETRY; attempt++) {
      var cand = genre === 'arith' ? makeArith(diff) : makePuzzleDynamic(diff);
      if (cand._ans !== undefined) cand = finalizeNum(cand);
      last = cand;
      if (usedMap && usedMap[normText(cand.prompt)]) continue;                 // 같은 판 중복 차단
      var k = dynKeyFor(genre, diff, cand);
      if (dynHas(bucket, k)) continue;                                         // 카테고리·난이도별 최근 동적 키(≥300)
      if (qstate.recent.indexOf(promptKey(cand.prompt)) >= 0) continue;         // 전역 최근 500개 키
      if (avoidSub && attempt < 12 && cand.subType && cand.subType === avoidSub) continue; // 직전 하위유형 연속 회피
      dynPush(bucket, k);
      return cand;
    }
    // 폴백: 해당 버킷의 동적 문제 공간을 정말 다 소진한 예외 상황 → 최근 300개만 남기고 리셋 후 재시도
    dynFallbackReset(bucket);
    for (var a2 = 0; a2 < DYN_RETRY; a2++) {
      var c2 = genre === 'arith' ? makeArith(diff) : makePuzzleDynamic(diff);
      if (c2._ans !== undefined) c2 = finalizeNum(c2);
      last = c2;
      if (usedMap && usedMap[normText(c2.prompt)]) continue;
      var k2 = dynKeyFor(genre, diff, c2);
      if (dynHas(bucket, k2)) continue;
      dynPush(bucket, k2);
      return c2;
    }
    if (last) dynPush(bucket, dynKeyFor(genre, diff, last));
    return last;
  }

  function makeQuestion(diff, genre, used, opts) {
    diff = DIFF[diff] ? diff : 'mid';
    if (genre !== 'arith' && genre !== 'puzzle' && genre !== 'spelling') genre = 'trivia';
    var trackHistory = !(opts && opts.skipHistory);
    used = used || [];
    var usedMap = {};
    for (var u = 0; u < used.length; u++) usedMap[normText(used[u])] = 1;
    var q = null;
    if (genre === 'spelling' || genre === 'trivia') {
      q = makeStaticQuestion(diff, genre, usedMap);
    } else if (genre === 'arith') {
      q = makeDynamicQuestion(diff, 'arith', usedMap, trackHistory ? lastSubType : null);
    } else {
      // puzzle: 동적 4종 + 논리 정적 덱(약 1/5 비중). 직전 하위 유형 연속 회피.
      var wantLogic = staticRemaining('logic', diff) > 0 && (lastSubType !== 'puzzle-logic') && rint(1, 5) === 5;
      if (wantLogic) q = makeLogicQuestion(diff, usedMap);
      else q = makeDynamicQuestion(diff, 'puzzle', usedMap, trackHistory ? lastSubType : null);
    }
    used.push(q.prompt);
    if (trackHistory && q) {
      recordPrompt(q.prompt);
      lastGenre = q.genre;
      lastSubType = q.subType || (q.genre + ':' + diff);
    }
    persistState(false);
    return q;
  }

  function makeRound(diff) {
    diff = DIFF[diff] ? diff : 'mid';
    // 해당 난이도의 정적 문제를 전부 소진했을 때만 덱을 새로 셔플해 리셋(직전 마지막 N개는 맨 뒤로)
    if (allStaticExhausted(diff)) resetTierStaticDecks(diff);
    // 정적 덱이 바닥난 장르는 이번 바퀴에서 쉬고, 동적 장르(수리·수열)로 대체한다
    var avail = GENRES.filter(function (g) {
      if (g === 'spelling' || g === 'trivia') return staticRemaining(g, diff) > 0;
      return true;
    });
    var order = shuffle(avail).slice(0, 3);
    // 남은 장르가 3개 미만이면 동적 장르에서 채움
    while (order.length < 3) order.push(pick(['arith', 'puzzle']));
    // 직전 라운드 마지막 장르와 같은 장르로 바로 시작하지 않도록 회전
    if (lastGenre && order[0] === lastGenre && order.length > 1) {
      var swapped = order.shift();
      order.push(swapped);
    }
    var used = [];
    var qs = order.map(function (g) { return makeQuestion(diff, g, used); });
    // 같은 판 내 중복 100% 차단 안전망(정적/동적 경계 교차 등)
    for (var i = 0; i < qs.length; i++) {
      for (var j = 0; j < i; j++) {
        if (normText(qs[i].prompt) === normText(qs[j].prompt)) {
          qs[i] = makeQuestion(diff, order[i], used);
          j = -1;
        }
      }
    }
    persistState(true);
    return { diff: diff, questions: qs };
  }

  return {
    DIFF: DIFF,
    makeRound: makeRound,
    makeQuestion: makeQuestion,
    getRecent: function () { return recentPrompts.slice(); },
    clearRecent: function () {
      recentPrompts = [];
      qstate = defaultState();
      legacyRecentSeed = [];
      lastGenre = null;
      lastSubType = null;
      stats = { staticResets: 0, dynResets: 0, dynFallbacks: 0 };
      saveRecent();
      saveState();
    },
    getDedupeStats: function () {
      var decks = {};
      Object.keys(qstate.decks).forEach(function (b) {
        var d = qstate.decks[b];
        decks[b] = { pos: d.pos, total: d.order ? d.order.length : 0, cycle: d.cycle, last: d.last ? d.last.length : 0 };
      });
      var dyn = {};
      Object.keys(qstate.dyn).forEach(function (b) { dyn[b] = qstate.dyn[b].length; });
      return { decks: decks, dyn: dyn, recent: qstate.recent.length, staticResets: stats.staticResets, dynResets: stats.dynResets, dynFallbacks: stats.dynFallbacks };
    },
    pools: {
      spelling: SPELLING.easy.length + SPELLING.mid.length + SPELLING.hard.length,
      trivia: TRIVIA.easy.length + TRIVIA.mid.length + TRIVIA.hard.length,
      logic: LOGIC.easy.length + LOGIC.mid.length + LOGIC.hard.length
    },
    _raw: { SPELLING: SPELLING, TRIVIA: TRIVIA, LOGIC: LOGIC }
  };
})();
