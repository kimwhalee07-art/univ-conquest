/* =========================================================
   대학점령 문제 은행 — 문제당 10초 · 3문제, 4개 장르 혼합, 전 문항 4지선다
   - 난이도 계단(2026-12-21 재편): 하(10P)=기존 중 수준, 중(20P)=기존 상 수준, 상(30P)=신규 고난도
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
      // 하(10P) — 기존 중(20P) 문제 수준: 집중해야 풀리는 2단계 복합 연산 · 두 자리 곱셈 · 나눗셈 결합 · 할인 역산 · 도형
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
      return { genre: 'arith', genreLabel: '🧮 수리·암산', type: 'choice', prompt: prompt, sub: sub, options: null, answer: 0, tip: '', _ans: ans, _traps: traps, _suffix: suffix, _subType: 'arith-easy-k' + t2 };

    } else if (diff === 'mid') {
      // 중(20P) — 기존 상(30P) 문제 수준: 10초 변별력 고난도 — 복합 사칙 · 두 자리 나눗셈 · 역산 · 제곱차 · 중복 할인 · 조합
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
      return { genre: 'arith', genreLabel: '🧮 수리·암산', type: 'choice', prompt: prompt, sub: sub, options: null, answer: 0, tip: '', _ans: ans, _traps: traps, _suffix: suffix, _subType: 'arith-mid-k' + t3 };

    } else {
      // 상(30P): 고난도 — 3항 복합 연산·역산·복합 비율·할인+부가세·이중 할인·거속시(터널 통과)·농도·경우의 수·주기 나머지·분수 혼합·평균 역산
      var t3 = rint(1, 11);
      if (t3 === 1) {
        a = rint(12, 29); b = rint(4, 9); c = rint(12, 29); d = rint(3, 9);
        ans = a * b + c * d; prompt = a + ' × ' + b + ' + ' + c + ' × ' + d + ' = ?';
        traps = [ans + 10, ans - 10, ans + 20, ans - 20, a * b - c * d, ans + 2, ans - 2];
      } else if (t3 === 2) {
        // (□ + a) × b = c 역산
        var xh2 = rint(11, 45), ah2 = rint(4, 30), bh2 = rint(4, 9);
        var ch2 = (xh2 + ah2) * bh2;
        ans = xh2; prompt = '(□ + ' + ah2 + ') × ' + bh2 + ' = ' + fmt(ch2) + '일 때 □는?';
        traps = [ans + ah2, Math.max(1, ans - ah2), ch2 / bh2, ans + bh2, ans - 1, ans + 1];
      } else if (t3 === 3) {
        // 복합 비율: 어떤 수의 p1%가 v일 때 그 수의 p2%는?
        var Nh3 = rint(10, 50) * 200;
        var ph1 = pick([10, 15, 20, 25, 30, 40, 50]);
        var vh1 = Nh3 * ph1 / 100;
        var ph2 = pick([5, 10, 15, 20, 25, 35, 45, 60, 75]);
        while (ph2 === ph1) ph2 = pick([5, 10, 15, 20, 25, 35, 45, 60, 75]);
        ans = Nh3 * ph2 / 100;
        prompt = '어떤 수의 ' + ph1 + '%가 ' + fmt(vh1) + '일 때, 그 수의 ' + ph2 + '%는?';
        traps = [Math.round(vh1 * (100 + ph2) / 100), ans + vh1, Math.max(1, ans - vh1), Nh3 - vh1, ans + 10, ans - 10];
      } else if (t3 === 4) {
        if (cryptoRand() < 0.5) {
          // 할인 + 부가세 10%
          var dh4 = pick([10, 15, 20, 25, 30, 40]);
          var oh4 = rint(15, 95) * 1000;
          var sh4 = oh4 * (100 - dh4) / 100;
          ans = sh4 + sh4 / 10;
          prompt = '정가 ' + fmt(oh4) + '원인 물건을 ' + dh4 + '% 할인한 뒤, 할인가에 부가세 10%를 더하면 최종 가격은?';
          traps = [sh4, oh4 + oh4 / 10, Math.round(ans * 1.1), sh4 - oh4 * dh4 / 100, ans + 1000, ans - 1000];
        } else {
          // 부가세 포함가 → 공급가액 역산
          var su4 = rint(20, 180) * 1100;
          ans = su4; suffix = '원';
          prompt = '부가세 10%를 포함한 가격이 ' + fmt(Math.round(su4 * 1.1)) + '원일 때, 부가세를 제외한 공급가액은?';
          traps = [Math.round(su4 * 0.9), Math.round(su4 * 1.1), su4 + 1000, su4 - 1000, su4 + 2000];
        }
      } else if (t3 === 5) {
        // 이중 할인: d1% 할인 후 다시 d2% 추가 할인 → 총 할인율
        var d15 = pick([10, 15, 20, 25, 30, 40, 50]);
        var d25 = pick([10, 15, 20, 25, 30, 40, 50]);
        var tries5 = 0;
        while ((d25 === d15 || ((100 - d15) * (100 - d25)) % 100 !== 0) && tries5++ < 60) d25 = pick([10, 15, 20, 25, 30, 40, 50]);
        if (d25 === d15 || ((100 - d15) * (100 - d25)) % 100 !== 0) { d15 = 20; d25 = 30; }
        ans = 100 - (100 - d15) * (100 - d25) / 100; suffix = '%';
        prompt = '정가에서 ' + d15 + '% 할인한 뒤, 할인가에서 다시 ' + d25 + '%를 추가 할인한다. 총 할인율은?';
        traps = [d15 + d25, Math.max(1, d15 + d25 - 5), ans + 5, Math.max(1, ans - 5), ans + 10, ans - 10];
      } else if (t3 === 6) {
        // 거속시: 기차가 터널을 완전히 통과하는 시간
        var tv6 = pick([36, 54, 72, 90]);
        var tms6 = tv6 * 1000 / 3600;
        var tl6 = rint(10, 30) * 10, tt6 = rint(4, 16) * 50;
        var tries6 = 0;
        while ((tl6 + tt6) % tms6 !== 0 && tries6++ < 60) tt6 += 50;
        if ((tl6 + tt6) % tms6 !== 0) { tv6 = 72; tms6 = 20; tl6 = 200; tt6 = 200; }
        ans = (tl6 + tt6) / tms6; suffix = '초';
        prompt = '길이 ' + tl6 + 'm인 기차가 시속 ' + tv6 + 'km로 길이 ' + tt6 + 'm인 터널을 완전히 통과하는 데 걸리는 시간은?';
        traps = [tt6 / tms6, ans + 5, ans - 5, ans + 2, ans - 2, ans + 10];
      } else if (t3 === 7) {
        if (cryptoRand() < 0.55) {
          // 소금물 혼합
          var a7h = pick([5, 10, 15, 20, 25, 30]);
          var b7h = a7h + pick([5, 10, 15, 20, 25]);
          if (b7h > 50) b7h = a7h + 10;
          var k7h = pick([2, 3, 4]);
          var tries7 = 0;
          while ((k7h * a7h + b7h) % (k7h + 1) !== 0 && tries7++ < 60) { b7h = a7h + pick([5, 10, 15, 20, 25]); if (b7h > 50) b7h = a7h + 10; }
          if ((k7h * a7h + b7h) % (k7h + 1) !== 0) { a7h = 10; b7h = 20; k7h = 2; }
          var m7ha = 100 * k7h, m7hb = 100;
          ans = (a7h * m7ha + b7h * m7hb) / (m7ha + m7hb); suffix = '%';
          prompt = a7h + '% 소금물 ' + m7ha + 'g과 ' + b7h + '% 소금물 ' + m7hb + 'g을 섞으면 농도는 몇 %?';
          traps = [Math.round((a7h + b7h) / 2), ans + 5, ans - 5, ans + 2, ans - 2, Math.max(1, ans - 3)];
        } else {
          // 증발: a% 소금물 m g을 b%로 진하게 하려면 증발시킬 물의 양
          var a7e = pick([10, 15, 20, 25]);
          var b7e = a7e + pick([10, 20]);
          var m7e = rint(10, 60) * 100;
          var tries7e = 0;
          while ((m7e * a7e) % b7e !== 0 && tries7e++ < 40) m7e -= 100;
          if ((m7e * a7e) % b7e !== 0) m7e = 100 * b7e;
          var salt7 = m7e * a7e / 100;
          var final7 = salt7 * 100 / b7e;
          ans = m7e - final7; suffix = 'g';
          prompt = a7e + '% 소금물 ' + m7e + 'g을 ' + b7e + '% 소금물로 만들려면 증발시켜야 하는 물의 양은?';
          traps = [final7, ans + 50, ans - 50, ans + 100, ans - 100, Math.round(m7e * (b7e - a7e) / 100)];
        }
      } else if (t3 === 8) {
        if (cryptoRand() < 0.5) {
          var n8h = rint(5, 10), k8h = rint(2, 3);
          if (k8h >= n8h) k8h = 2;
          var c8h = 1, i8h;
          for (i8h = 0; i8h < k8h; i8h++) c8h = c8h * (n8h - i8h) / (i8h + 1);
          ans = c8h; suffix = '가지';
          prompt = n8h + '명 중 ' + k8h + '명을 뽑는 경우의 수는?';
          traps = [c8h * k8h, c8h * (k8h + 1), c8h + n8h, c8h - n8h, n8h * k8h];
        } else {
          var m8h = rint(3, 9), w8h = rint(3, 9);
          ans = m8h * w8h; suffix = '가지';
          prompt = '남학생 ' + m8h + '명, 여학생 ' + w8h + '명 중 남녀 대표를 각 1명씩 뽑는 경우의 수는?';
          traps = [m8h + w8h, m8h * w8h * 2, m8h * (m8h - 1) / 2 + w8h * (w8h - 1) / 2, m8h + w8h + 2, ans + m8h, ans - w8h];
        }
      } else if (t3 === 9) {
        // 1~N 중 m으로 나누면 r이 남는 수의 개수
        var mm9h = pick([3, 4, 5, 6, 7]);
        var r9h = rint(1, mm9h - 1);
        var n9h = rint(30, 200);
        ans = n9h >= r9h ? Math.floor((n9h - r9h) / mm9h) + 1 : 0; suffix = '개';
        prompt = '1부터 ' + n9h + '까지의 자연수 중 ' + mm9h + '으로 나누면 ' + r9h + '이 남는 수는 모두 몇 개?';
        traps = [Math.floor(n9h / mm9h), Math.floor(n9h / mm9h) + 1, ans + 1, ans - 1, ans + 2];
      } else if (t3 === 10) {
        // 분수 혼합: (1/d1 ± 1/d2) × L
        var fDh = pick([[2, 3], [2, 5], [3, 4], [3, 5], [4, 5], [3, 6], [4, 6], [5, 6], [4, 8], [6, 8]]);
        var fD1h = fDh[0], fD2h = fDh[1];
        var x10h = fD1h, y10h = fD2h, t10h;
        while (y10h) { t10h = x10h % y10h; x10h = y10h; y10h = t10h; }
        var lcm10h = fD1h * fD2h / x10h;
        var L10h = lcm10h * rint(1, 4);
        var plus10h = cryptoRand() < 0.65;
        ans = (L10h / fD1h) + (plus10h ? (L10h / fD2h) : -(L10h / fD2h));
        if (ans <= 0) { plus10h = true; ans = (L10h / fD1h) + (L10h / fD2h); }
        prompt = '(1/' + fD1h + ' ' + (plus10h ? '+' : '−') + ' 1/' + fD2h + ') × ' + L10h + ' = ?';
        traps = [(L10h / fD1h) * 2, (L10h / fD2h) * 2, plus10h ? ans - (L10h / fD2h) : ans + (L10h / fD2h), ans + 2, ans - 2, ans + 1];
      } else {
        // 세 수의 평균 역산: 평균 A, 두 수 x·y → 나머지 수
        var avg11 = rint(55, 95), x11 = rint(20, 85), y11 = rint(20, 85);
        ans = 3 * avg11 - x11 - y11;
        var tries11 = 0;
        while ((ans <= 0 || ans === x11 || ans === y11) && tries11++ < 40) { avg11 = rint(55, 95); x11 = rint(20, 85); y11 = rint(20, 85); ans = 3 * avg11 - x11 - y11; }
        if (ans <= 0 || ans === x11 || ans === y11) { avg11 = 60; x11 = 40; y11 = 50; ans = 90; }
        prompt = '세 수의 평균이 ' + avg11 + '이고 두 수가 ' + x11 + ', ' + y11 + '일 때 나머지 한 수는?';
        traps = [avg11 - x11 - y11, 3 * avg11 - x11, 3 * avg11 - y11, ans + 10, ans - 10, ans + 5];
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
    mid: [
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
    ],
    hard: [
      { q: 'A·B·C 중 한 명만 거짓말을 하고 범인도 한 명이다. A: “B가 범인이다.” B: “나는 범인이 아니다.” C: “A의 말은 거짓이다.” 범인은?', opts: ['B', 'A', 'C', '알 수 없다'], tip: 'A와 C가 같은 말 → 한 명만 거짓이면 B가 거짓·범인' },
      { q: '빨강·파랑·초록 상자 중 하나에 사탕이 하나 들어 있다. 빨강: “사탕은 여기 없다.” 파랑: “사탕은 빨강에 있다.” 초록: “사탕은 파랑에 없다.” 세 말 중 하나만 참일 때 사탕이 든 상자는?', opts: ['파랑', '빨강', '초록', '정할 수 없다'], tip: '빨강에 있으면 2개 참, 초록이면 2개 참 → 파랑일 때만 1개 참' },
      { q: 'A·B·C·D 중 정확히 한 명만 거짓말을 한다. A: “B는 거짓말을 한다.” B: “C는 거짓말을 한다.” C: “A는 진실을 말한다.” D: “B는 거짓말을 한다.” 거짓말을 하는 사람은?', opts: ['B', 'A', 'C', 'D'], tip: 'B만 거짓일 때 A·C·D 모두 일관됨' },
      { q: '철수·영희·민수 중 정확히 한 명만 진실을 말한다. 철수: “영희는 거짓말쟁이다.” 영희: “민수는 거짓말쟁이다.” 민수: “철수와 영희는 둘 다 거짓말쟁이다.” 진실을 말한 사람은?', opts: ['영희', '철수', '민수', '아무도 아니다'], tip: '영희가 진실이면 민수는 거짓, 민수의 말도 거짓이 되어 성립' },
      { q: 'A·B·C 중 정확히 한 명만 진실을 말한다. A: “B는 진실을 말한다.” B: “C는 거짓말을 한다.” C: “A는 거짓말을 한다.” 진실을 말한 사람은?', opts: ['C', 'A', 'B', '알 수 없다'], tip: 'C만 진실이면 A·B 모두 거짓으로 일관됨' },
      { q: 'A·B·C·D 중 정확히 한 명만 진실을 말한다. A: “B는 거짓말을 한다.” B: “C는 진실을 말한다.” C: “A는 거짓말을 한다.” D: “B는 진실을 말한다.” 진실을 말한 사람은?', opts: ['A', 'B', 'C', 'D'], tip: 'A만 진실이면 B·C·D 모두 거짓으로 일관됨' },
      { q: '한 마을에는 참말만 하는 기사와 거짓말만 하는 도둑이 한 명씩 있다. A: “우리 둘 중 한 명만 기사다.” B: “A는 도둑이다.” 기사는 누구인가?', opts: ['A', 'B', '둘 다 기사다', '알 수 없다'], tip: 'A가 기사면 A의 말 참·B의 말 거짓으로 성립' },
      { q: 'A·B·C 중 한 명만 거짓말을 하고 도둑도 한 명이다. A: “나는 도둑이 아니다.” B: “A는 도둑이다.” C: “B는 도둑이다.” 도둑은?', opts: ['B', 'A', 'C', '알 수 없다'], tip: 'B가 도둑이면 A 참·B 거짓·C 참으로 한 명만 거짓' },
      { q: 'A, B, C의 키가 모두 다르다. A: “나는 B보다 크다.” B: “나는 C보다 작다.” C: “나는 A보다 크다.” 세 말이 모두 참일 때 가장 큰 사람은?', opts: ['C', 'A', 'B', '알 수 없다'], tip: 'A>B, C>B, C>A → C>A>B' },
      { q: '다섯 명 E, D, C, A, B가 한 줄로 서 있다. E는 맨 앞, B는 맨 뒤에 서고, A는 B 바로 앞에, C는 D 뒤에 선다. C는 앞에서 몇 번째인가?', opts: ['3번째', '2번째', '4번째', '1번째'], tip: 'E(1)-D(2)-C(3)-A(4)-B(5)' },
      { q: '달리기에서 A는 C보다 먼저 들어왔고, D는 B보다 먼저, B는 C보다 먼저 들어왔다. 꼴찌는?', opts: ['C', 'A', 'B', 'D'], tip: 'A·B·D 모두 C보다 먼저 → C가 꼴찌' },
      { q: '지영은 민수보다 등수가 높고, 현우는 지영보다 등수가 낮다. 수빈은 현우보다 등수가 낮으며, 민수는 현우보다 등수가 높다. 네 명의 등수가 모두 다를 때 4등은?', opts: ['수빈', '현우', '민수', '지영'], tip: '지영<민수<현우<수빈 순서로 고정' },
      { q: '다섯 권의 책 A·B·C·D·E를 책꽂이에 왼쪽부터 꽂았다. C는 왼쪽에서 두 번째, B는 맨 오른쪽, D는 C 바로 오른쪽이다. A와 E는 남은 자리에 꽂혔다면 왼쪽에서 네 번째 책은?', opts: ['D', 'B', 'A', 'E'], tip: '2=C, 4=D, 5=B → 네 번째는 D' },
      { q: '다섯 부서가 1층부터 5층까지 한 층에 하나씩 있다. 영업팀은 1층, 총무팀은 5층, 재무팀은 영업팀 바로 위층, 인사팀은 개발팀 바로 위층이다. 개발팀의 층은?', opts: ['3층', '2층', '4층', '1층'], tip: '2=재무, 5=총무 → 남은 3·4층에 개발(3)·인사(4)' },
      { q: 'A·B·C·D가 각각 딸기·포도·레몬·사과 맛 사탕을 하나씩 먹었다. B는 포도를 먹었고, C는 레몬도 사과도 먹지 않았으며, A는 딸기도 사과도 먹지 않았다. D가 먹은 사탕은?', opts: ['사과', '레몬', '딸기', '포도'], tip: 'B=포도, C=딸기, A=레몬 → D=사과' },
      { q: 'A·B·C·D가 한 줄로 서 있다. B는 C보다 앞에 있고, D는 B보다 앞에 있으며, A는 C 뒤에 선다. 맨 앞에 선 사람은?', opts: ['D', 'B', 'A', 'C'], tip: 'D<B<C<A' },
      { q: '40명의 학생 중 축구를 좋아하는 학생이 25명, 야구를 좋아하는 학생이 20명, 둘 다 좋아하는 학생이 10명이다. 둘 다 좋아하지 않는 학생은 몇 명?', opts: ['5명', '10명', '15명', '0명'], tip: '40 − (25 + 20 − 10) = 5명' },
      { q: '1부터 100까지의 자연수 중 3의 배수 또는 5의 배수인 수는 모두 몇 개?', opts: ['47개', '46개', '48개', '53개'], tip: '33 + 20 − 6 = 47개' },
      { q: '오늘은 수요일이다. 100일 뒤는 무슨 요일인가?', opts: ['금요일', '목요일', '토요일', '수요일'], tip: '100 = 7×14 + 2 → 수요일 + 2일 = 금요일' },
      { q: '3시에서 5시간 30분이 지난 시각에 시침과 분침이 이루는 작은 각도는?', opts: ['75도', '60도', '90도', '105도'], tip: '8시 30분: 분침 180°, 시침 255° → 75°' },
      { q: 'A는 B보다 2살 많고, B는 C보다 3살 많다. 세 사람의 나이 합이 32살일 때 A의 나이는?', opts: ['13살', '11살', '15살', '12살'], tip: 'C=8, B=11, A=13' },
      { q: '사탕 101개를 A·B·C가 나눠 가진다. A는 B보다 5개 많고, C는 B보다 3개 많다. C는 몇 개?', opts: ['34개', '31개', '36개', '37개'], tip: 'B=31, C=34, A=36' },
      { q: '사탕을 1개에 300원에 사서 5개에 2,000원에 판다. 10개를 팔면 이익은?', opts: ['1,000원', '500원', '2,000원', '700원'], tip: '매출 4,000원 − 원가 3,000원 = 1,000원' },
      { q: '원판 3개를 크기 순으로 다른 기둥으로 모두 옮기는 ‘하노이의 탑’ 최소 이동 횟수는?', opts: ['7회', '6회', '8회', '9회'], tip: '2³ − 1 = 7회' },
      { q: '어떤 수를 3배 하고 4를 빼야 할 것을 잘못하여 4를 더했더니 25가 되었다. 바르게 계산한 결과는?', opts: ['59', '63', '67', '55'], tip: '잘못 계산: x + 4 = 25 → x = 21 → 3×21 − 4 = 59' },
      { q: '시속 4km로 30분 걸은 뒤 시속 12km로 15분 자전거를 탔다. 총 이동 거리는?', opts: ['5km', '4km', '6km', '3km'], tip: '2km + 3km = 5km' },
      { q: '학생 30명 중 수학을 좋아하는 학생이 18명, 영어를 좋아하는 학생이 15명이다. 둘 다 좋아하는 학생은 최소 몇 명인가?', opts: ['3명', '0명', '5명', '8명'], tip: '18 + 15 − 30 = 3명' },
      { q: '물 200g에 소금 50g을 녹였다. 소금물의 농도는 몇 %인가?', opts: ['20%', '25%', '15%', '10%'], tip: '50 ÷ 250 × 100 = 20%' },
      { q: '100명 중 A를 좋아하는 사람이 60명, B를 좋아하는 사람이 45명이고 둘 다 싫어하는 사람은 10명이다. 둘 다 좋아하는 사람은?', opts: ['15명', '10명', '20명', '5명'], tip: '60 + 45 − 90 = 15명' },
      { q: '오후 2시 30분에 시침과 분침이 이루는 작은 각도는?', opts: ['105도', '90도', '120도', '75도'], tip: '분침 180°, 시침 75° → 105°' }
    ]
  };

  function tagSub(q, st) { q.subType = st; return q; }

  // 동적 생성 수열·추론 (논리 정적 문항 LOGIC 은 덱에서 별도 출제)
  function makePuzzleDynamic(diff) {
    if (diff === 'easy') {
      var k2 = rint(1, 4);
      if (k2 === 1) {
        // 계차수열
        var a0 = rint(2, 20), d1 = rint(2, 8), dd = rint(1, 5), seq2 = [], cur = a0;
        for (var i2 = 0; i2 < 5; i2++) { seq2.push(cur); cur += d1 + i2 * dd; }
        var o2 = makeNumOptions(cur, [cur - dd, cur + dd, cur + 2, cur - 2]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: seq2.join(', ') + ', ?', sub: '계차 규칙을 찾아라!', options: o2.options, answer: o2.answer, tip: '계차 +' + d1 + ', +' + (d1 + dd) + '… → ' + cur }, 'puzzle-easy-k1');
      } else if (k2 === 2) {
        // 교대 수열
        var x0 = rint(2, 16), dx = rint(2, 8), y0 = rint(18, 48), dy = rint(2, 7);
        var seq3 = [x0, y0, x0 + dx, y0 - dy, x0 + 2 * dx, y0 - 2 * dy];
        var ans3 = x0 + 3 * dx;
        var o3 = makeNumOptions(ans3, [y0 - 3 * dy, ans3 + dx, ans3 - dx, ans3 + 2]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: seq3.join(', ') + ', ?', sub: '홀수·짝수 번째를 나눠 보라!', options: o3.options, answer: o3.answer, tip: '홀수항 +' + dx + ' → ' + ans3 }, 'puzzle-easy-k2');
      } else if (k2 === 3) {
        // 시침·분침 각도 (H시 M분, M은 10·20·30·40·50분 → 정수 각도 보장)
        var hr = rint(1, 12), mn = pick([10, 20, 30, 40, 50]);
        var hAng = hr * 30 + mn * 0.5, mAng = mn * 6;
        var diffA = Math.abs(hAng - mAng);
        var ansA = Math.min(diffA, 360 - diffA);
        var oA = makeNumOptions(ansA, [ansA + 15, Math.max(5, ansA - 15), ansA + 10, Math.max(5, ansA - 10)], '도');
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: hr + '시 ' + mn + '분일 때 시침과 분침이 이루는 작은 각도는?', sub: '시침도 분만큼 움직인다!', options: oA.options, answer: oA.answer, tip: '|' + hAng + '°−' + mAng + '°| → ' + ansA + '도' }, 'puzzle-easy-k3');
      } else {
        // n² ± k 수열
        var n0 = rint(2, 12), off = pick([-4, -3, -2, -1, 1, 2, 3, 4, 5, 6]), seq4 = [];
        if (n0 * n0 + off < 0) off = Math.abs(off);
        for (var i4 = 0; i4 < 5; i4++) seq4.push((n0 + i4) * (n0 + i4) + off);
        var ans4 = (n0 + 5) * (n0 + 5) + off;
        var o4 = makeNumOptions(ans4, [ans4 - off, ans4 + 2, ans4 - 2, ans4 + 4]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: seq4.join(', ') + ', ?', sub: '제곱수 규칙을 찾아라!', options: o4.options, answer: o4.answer, tip: 'n²' + (off >= 0 ? '+' + off : off) + ' → ' + ans4 }, 'puzzle-easy-k4');
      }

    } else if (diff === 'mid') {
      var k3 = rint(1, 4);
      if (k3 === 1) {
        // 피보나치 변형
        var f1 = rint(2, 20), f2 = rint(3, 24), fk = pick([-3, -2, -1, 0, 1, 2, 3, 4]);
        var sq = [f1, f2];
        for (var j2 = 2; j2 < 6; j2++) sq.push(sq[j2 - 1] + sq[j2 - 2] + fk);
        var ansF = sq[5] + sq[4] + fk;
        var oF = makeNumOptions(ansF, [ansF + 1, ansF - 1, ansF + 2, ansF - 2, ansF + 4]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: sq.join(', ') + ', ?', sub: '앞 두 항의 관계를 파악하라!', options: oF.options, answer: oF.answer, tip: '앞 두 수 합' + (fk === 0 ? '' : (fk > 0 ? '+' + fk : fk)) + ' → ' + ansF }, 'puzzle-mid-k1');
      } else if (k3 === 2) {
        // 교대 연산: ×2, +k 반복
        var v3 = rint(2, 30), addK = rint(2, 20), sq2 = [v3];
        for (var m = 0; m < 5; m++) {
          v3 = (m % 2 === 0) ? (v3 * 2) : (v3 + addK);
          sq2.push(v3);
        }
        var ansC = v3 + addK;
        var oC = makeNumOptions(ansC, [v3 * 2, ansC + addK, Math.max(1, ansC - addK), ansC + 2, Math.max(1, ansC - 2)]);
        return tagSub({ genre: 'puzzle', subType: 'puzzle-mid-alt', genreLabel: '🧠 수열·논리', type: 'choice', prompt: sq2.join(', ') + ', ?', sub: '×2와 덧셈 교대 규칙을 찾아라!', options: oC.options, answer: oC.answer, tip: '×2, +' + addK + ' 교대 (다음은 +' + addK + ') → ' + ansC }, 'puzzle-mid-alt');
      } else if (k3 === 3) {
        // 계차가 등비 (×2씩 커지는 차)
        var u0 = rint(2, 60), g0 = rint(2, 12), sq3 = [], cur3 = u0;
        for (var m3 = 0; m3 < 5; m3++) { sq3.push(cur3); cur3 += g0 * Math.pow(2, m3); }
        var oA3 = makeNumOptions(cur3, [cur3 - g0, cur3 + g0, cur3 - 4, cur3 + 8]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: sq3.join(', ') + ', ?', sub: '계차가 2배씩 커지는 수열!', options: oA3.options, answer: oA3.answer, tip: '계차 2배 증가 → ' + cur3 }, 'puzzle-mid-k3');
      } else {
        // 배수 포함·배제 개수 (1~N 중 p 또는 q의 배수 개수)
        var N = rint(25, 250);
        var pM = pick([2, 3, 4]), qM = pM === 2 ? pick([3, 5, 7]) : (pM === 3 ? pick([4, 5, 7]) : pick([5, 7]));
        var lcm = pM * qM;
        var cnt = Math.floor(N / pM) + Math.floor(N / qM) - Math.floor(N / lcm);
        var oM = makeNumOptions(cnt, [cnt + 1, cnt - 1, cnt + Math.floor(N / lcm), cnt + 2]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: '1부터 ' + N + '까지 자연수 중 ' + pM + ' 또는 ' + qM + '의 배수는 몇 개?', sub: '공배수 중복을 빼라!', options: oM.options, answer: oM.answer, tip: '포함·배제 원리 → ' + cnt + '개' }, 'puzzle-mid-k4');
      }

    } else {
      var k3 = rint(1, 8);
      if (k3 === 1) {
        // 3중 계차: 차이가 다시 늘어나는 수열 (증분이 매 단계 1씩 커짐)
        var qa0 = rint(2, 30), qd1 = rint(2, 9), qe = rint(1, 5);
        var qseq = [qa0], qcur = qa0, qd = qd1, qinc = qe;
        for (var q1 = 0; q1 < 5; q1++) { qcur += qd; qseq.push(qcur); qd += qinc; qinc += 1; }
        var qans = qcur + qd;
        var oQ = makeNumOptions(qans, [qcur, Math.max(1, qans - qd), qans + qinc, Math.max(1, qans - qinc), qans + 2]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: qseq.join(', ') + ', ?', sub: '차이가 어떻게 변하는지 보라!', options: oQ.options, answer: oQ.answer, tip: '차이가 +' + qd1 + '에서 시작해 증분이 매번 1씩 커짐 → ' + qans }, 'puzzle-hard-k1');
      } else if (k3 === 2) {
        // 세제곱·제곱 변형 수열: n³+k / n³−n / n²+n / n³+n
        var v2h = rint(1, 4);
        var nvh = rint(2, 8), kvh = pick([-4, -3, -2, -1, 1, 2, 3, 4, 5]);
        var f2h = v2h === 1 ? function (x) { return x * x * x + kvh; } : (v2h === 2 ? function (x) { return x * x * x - x; } : (v2h === 3 ? function (x) { return x * x + x; } : function (x) { return x * x * x + x; }));
        var pseq2 = [];
        for (var p2h = 0; p2h < 4; p2h++) pseq2.push(f2h(nvh + p2h));
        var pans2 = f2h(nvh + 4);
        var tips2h = v2h === 1 ? ('n³' + (kvh > 0 ? '+' + kvh : kvh)) : (v2h === 2 ? 'n³−n' : (v2h === 3 ? 'n²+n' : 'n³+n'));
        var oP2 = makeNumOptions(pans2, [pseq2[3] + (pseq2[3] - pseq2[2]), pans2 + 2, pans2 - 2, pans2 + 4, pans2 - 4]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: pseq2.join(', ') + ', ?', sub: 'n번째 항의 규칙을 찾아라!', options: oP2.options, answer: oP2.answer, tip: tips2h + ' (n=' + (nvh + 4) + ') → ' + pans2 }, 'puzzle-hard-k2');
      } else if (k3 === 3) {
        // 교대 이중수열: 홀수 번째는 ×r, 짝수 번째는 −d
        var ix0h = rint(1, 6), rxh = pick([2, 3]), iy0h = rint(50, 150), dyxh = pick([5, 8, 10, 12, 15]);
        var iseq3 = [ix0h, iy0h];
        var ixvh = ix0h, iyvh = iy0h;
        for (var i3h = 1; i3h <= 2; i3h++) { ixvh = ixvh * rxh; iyvh = iyvh - dyxh; iseq3.push(ixvh, iyvh); }
        var ians3 = ixvh * rxh;
        var oI3 = makeNumOptions(ians3, [iyvh, ians3 + rxh, ians3 - rxh, ixvh + rxh, ians3 + dyxh]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: iseq3.join(', ') + ', ?', sub: '홀수·짝수 번째 수가 각각 다른 규칙으로 움직인다!', options: oI3.options, answer: oI3.answer, tip: '홀수항 ×' + rxh + ', 짝수항 −' + dyxh + ' → ' + ians3 }, 'puzzle-hard-k3');
      } else if (k3 === 4) {
        // 피보나치 변형: (앞항) + c × (그 앞항)
        var cf4 = pick([2, 3]), ff1h = rint(1, 9), ff2h = rint(2, 12);
        var fseq4 = [ff1h, ff2h];
        for (var f4h = 2; f4h <= 5; f4h++) fseq4.push(fseq4[f4h - 1] + cf4 * fseq4[f4h - 2]);
        var fans4 = fseq4[5] + cf4 * fseq4[4];
        var oF4 = makeNumOptions(fans4, [fans4 + cf4, fans4 - cf4, fseq4[5] * cf4, fans4 + 2, fans4 - 2]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: fseq4.join(', ') + ', ?', sub: '앞 두 항이 다음 항을 만드는 규칙을 찾아라!', options: oF4.options, answer: oF4.answer, tip: '(앞항) + ' + cf4 + ' × (그 앞항) → ' + fans4 }, 'puzzle-hard-k4');
      } else if (k3 === 5) {
        // 곱+합 혼합: ×2, +k 교대
        var v3h = rint(3, 60), addKh = rint(3, 30), sq5 = [v3h];
        for (var m5h = 0; m5h < 5; m5h++) {
          v3h = (m5h % 2 === 0) ? (v3h * 2) : (v3h + addKh);
          sq5.push(v3h);
        }
        var ansC5 = v3h + addKh;
        var oC5 = makeNumOptions(ansC5, [v3h * 2, ansC5 + addKh, Math.max(1, ansC5 - addKh), ansC5 + 2, Math.max(1, ansC5 - 2)]);
        return tagSub({ genre: 'puzzle', subType: 'puzzle-hard-alt', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: sq5.join(', ') + ', ?', sub: '×2와 덧셈 교대 규칙을 찾아라!', options: oC5.options, answer: oC5.answer, tip: '×2, +' + addKh + ' 교대 (다음은 +' + addKh + ') → ' + ansC5 }, 'puzzle-hard-alt');
      } else if (k3 === 6) {
        // 알파벳 2중 점프: 두 간격이 번갈아 나타나는 알파벳 수열
        var ja6 = rint(1, 4), jb6 = rint(1, 4);
        if (3 * ja6 + 2 * jb6 > 25) { ja6 = 1; jb6 = rint(1, 3); }
        var jst6 = rint(0, 25 - (3 * ja6 + 2 * jb6));
        var jseq6 = [jst6], jcur6 = jst6;
        for (var j6h = 0; j6h < 4; j6h++) { jcur6 += (j6h % 2 === 0) ? ja6 : jb6; jseq6.push(jcur6); }
        var jansIdx6 = jcur6 + ja6;
        var jansCh6 = ALPHA[jansIdx6];
        var jcands6 = [];
        [jansIdx6 - ja6, jansIdx6 + 1, jansIdx6 - 1, jansIdx6 + jb6, jansIdx6 - jb6].forEach(function (ix) { if (ix >= 0 && ix < 26 && ALPHA[ix] !== jansCh6 && jcands6.indexOf(ALPHA[ix]) < 0) jcands6.push(ALPHA[ix]); });
        while (jcands6.length < 3) { var jr6 = ALPHA[rint(0, 25)]; if (jr6 !== jansCh6 && jcands6.indexOf(jr6) < 0) jcands6.push(jr6); }
        var jopts6 = shuffle([jansCh6].concat(jcands6.slice(0, 3)));
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: jseq6.map(function (x) { return ALPHA[x]; }).join(', ') + ', ?', sub: '두 가지 간격이 번갈아 나타난다!', options: jopts6, answer: jopts6.indexOf(jansCh6), tip: '+' + ja6 + ', +' + jb6 + ' 번갈아 점프 → ' + jansCh6 }, 'puzzle-hard-k6');
      } else if (k3 === 7) {
        // 3중 포함·배제: 1~N 중 p·q·r 중 어느 것의 배수도 아닌 수의 개수
        var N7h = rint(40, 200);
        var mset7 = pick([[2, 3, 5], [2, 3, 7], [2, 5, 7], [3, 4, 5], [2, 4, 5]]);
        var pA7 = mset7[0], qB7 = mset7[1], rC7 = mset7[2];
        var gcd7h = function (x, y) { while (y) { var t = x % y; x = y; y = t; } return x; };
        var lcm7h = function (x, y) { return x * y / gcd7h(x, y); };
        var lAB7 = lcm7h(pA7, qB7), lAC7 = lcm7h(pA7, rC7), lBC7 = lcm7h(qB7, rC7), lABC7 = lcm7h(lAB7, rC7);
        var union7h = Math.floor(N7h / pA7) + Math.floor(N7h / qB7) + Math.floor(N7h / rC7) - Math.floor(N7h / lAB7) - Math.floor(N7h / lAC7) - Math.floor(N7h / lBC7) + Math.floor(N7h / lABC7);
        var none7h = N7h - union7h;
        var o7h = makeNumOptions(none7h, [none7h + 1, none7h - 1, none7h + 3, none7h - 3, none7h + 5]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: '1부터 ' + N7h + '까지의 자연수 중 ' + pA7 + ', ' + qB7 + ', ' + rC7 + ' 중 어느 것의 배수도 아닌 수는 모두 몇 개?', sub: '세 집합의 포함·배제를 계산하라!', options: o7h.options, answer: o7h.answer, tip: 'N − (합집합) = ' + none7h + '개' }, 'puzzle-hard-k7');
      } else {
        // 시침·분침 사이 각도 (분이 짝수 → 정수 각도)
        var hr8h = rint(1, 12), mn8h = rint(1, 29) * 2;
        var hAng8h = hr8h * 30 + mn8h * 0.5, mAng8h = mn8h * 6;
        var diff8h = Math.abs(hAng8h - mAng8h);
        var ans8h = Math.min(diff8h, 360 - diff8h);
        var tries8h = 0;
        while (ans8h === 0 && tries8h++ < 20) { mn8h = rint(1, 29) * 2; hAng8h = hr8h * 30 + mn8h * 0.5; mAng8h = mn8h * 6; diff8h = Math.abs(hAng8h - mAng8h); ans8h = Math.min(diff8h, 360 - diff8h); }
        var o8h = makeNumOptions(ans8h, [ans8h + 15, Math.max(5, ans8h - 15), ans8h + 10, Math.max(5, ans8h - 10), ans8h + 5]);
        return tagSub({ genre: 'puzzle', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: hr8h + '시 ' + mn8h + '분일 때 시침과 분침이 이루는 작은 각도는?', sub: '시침은 분마다 0.5°씩 움직인다!', options: o8h.options, answer: o8h.answer, tip: '|' + hAng8h + '°−' + mAng8h + '°| → ' + ans8h + '도' }, 'puzzle-hard-k8');
      }

    }
  }
  /* =========================================================
     3. 어문 규정 · 어휘 · 사자성어 (spelling) — 하 < 중 < 상
     ========================================================= */
  var SPELLING = {
    easy: [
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
    mid: [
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
    ],
    hard: [
      { q: '‘그 일은 내가 ___ 맡겠다.’(전적으로) 빈칸에 바른 표기는?', opts: ['도맡아', '도맞아', '도맡어', '도맛아'], tip: '‘도맡다’가 바른 표기' },
      { q: '‘매번 빠짐없이’를 뜻하는 부사의 바른 표기는?', opts: ['번번이', '번번히', '번번니', '번번다'], tip: '‘번번이’가 바른 표기' },
      { q: '‘틈이 날 때마다’를 뜻하는 부사의 바른 표기는?', opts: ['틈틈이', '틈틈히', '틈틈니', '틈틈리'], tip: '‘틈틈이’가 바른 표기' },
      { q: '‘구석구석 빠짐없이’를 뜻하는 부사의 바른 표기는?', opts: ['샅샅이', '샅샅히', '삿삿이', '샅사치'], tip: '‘샅샅이’가 바른 표기' },
      { q: '‘자칫 그렇게 될 뻔하게’를 뜻하는 부사의 바른 표기는?', opts: ['하마터면', '하마트면', '하마터멘', '하마트멘'], tip: '‘하마터면’이 바른 표기' },
      { q: '‘나 이제 ___!’(어찌해야 할지 모를 때) 빈칸에 바른 표기는?', opts: ['어떡해', '어떻게', '어떻해', '어떡헤'], tip: '‘어떻게 해’의 준말은 ‘어떡해’' },
      { q: '‘마음을 진정하지 못하고 초조해하다’의 바른 표기는?', opts: ['안절부절못하다', '안절부절하다', '안절부절다', '안절부절해다'], tip: '‘안절부절못하다’가 바른 표기' },
      { q: '‘쓰러져도 다시 일어나는 인형’의 바른 표기는?', opts: ['오뚝이', '오뚜기', '오뚝히', '오뚜비'], tip: '표준어는 ‘오뚝이’(‘오뚜기’는 상표명)' },
      { q: '‘불 위에 고기를 굽는 쇠그물’의 바른 표기는?', opts: ['석쇠', '석회', '석외', '석쇄'], tip: '‘석쇠’가 바른 표기' },
      { q: '‘주저하지 않고’의 뜻으로 쓰는 바른 표현은?', opts: ['서슴지', '서슴치', '서스름', '서슴히'], tip: '‘서슴다’의 부정 표현은 ‘서슴지’' },
      { q: '‘어찌할 바를 모르고 갈피를 못 잡음’의 바른 표기는?', opts: ['갈팡질팡', '갈팡질값', '갈팡지팡', '가랑질팡'], tip: '‘갈팡질팡’이 바른 표기' },
      { q: '‘도저히 될 수 없음’을 뜻하는 바른 표기는?', opts: ['어림없다', '어림업다', '얼림없다', '어림없따'], tip: '‘어림없다’가 바른 표기' },
      { q: '‘그대로인 상태로’라는 뜻을 나타내는 의존 명사의 바른 표기는?', opts: ['채', '째', '체', '차'], tip: '‘-은 채’로 쓰는 의존 명사' },
      { q: '‘식구가 적어 간단하다’의 바른 표기는?', opts: ['단출하다', '단촐하다', '단출히다', '단추라다'], tip: '‘단출하다’가 바른 표기' },
      { q: '‘길이가 꽤 짧다’의 바른 표기는?', opts: ['짤막하다', '짤박하다', '잘막하다', '짤막히다'], tip: '‘짤막하다’가 바른 표기' },
      { q: '‘본래부터’를 뜻하는 부사의 바른 표기는?', opts: ['워낙', '우낙', '워락', '원낙'], tip: '‘워낙’이 바른 표기' },
      { q: '‘대수롭지 않게’를 뜻하는 부사의 바른 표기는?', opts: ['한갓', '한갖', '한갔', '한것'], tip: '‘한갓’이 바른 표기' },
      { q: '‘흐트러짐 없이 온전하게’라는 뜻의 바른 표기는?', opts: ['오롯이', '오롯히', '오롯니', '오로지'], tip: '온전함=‘오롯이’, 유일함=‘오로지’' },
      { q: '‘몹시 지겨워 견디기 어려운 느낌’의 바른 표기는?', opts: ['싫증', '실증', '싣증', '실쯩'], tip: '‘싫증(싫은 증)’이 바른 표기' },
      { q: '‘메슥거리며 토할 듯한 느낌’의 바른 표기는?', opts: ['메스껍다', '매스껍다', '메시껍다', '매시껍다'], tip: '‘메스껍다’가 바른 표기' },
      { q: '‘어림하여 헤아림’의 바른 표기는?', opts: ['짐작', '짐짝', '집작', '짐장'], tip: '‘짐작’이 바른 표기' },
      { q: '리듬(rhythm)의 바른 외래어 표기는?', opts: ['리듬', '리둠', '리들', '리즘'], tip: '외래어 표기법: 리듬' },
      { q: '스타디움(stadium)의 바른 외래어 표기는?', opts: ['스타디움', '스타디엄', '스태디움', '스타디유'], tip: '외래어 표기법: 스타디움' },
      { q: '카푸치노(cappuccino)의 바른 외래어 표기는?', opts: ['카푸치노', '카프치노', '카푸치오', '카페치노'], tip: '외래어 표기법: 카푸치노' },
      { q: '마카로니(macaroni)의 바른 외래어 표기는?', opts: ['마카로니', '마카로미', '마까로니', '마카로네'], tip: '외래어 표기법: 마카로니' },
      { q: '아카데미(academy)의 바른 외래어 표기는?', opts: ['아카데미', '아까데미', '악카데미', '아카데미어'], tip: '외래어 표기법: 아카데미' },
      { q: '시소(seesaw)의 바른 외래어 표기는?', opts: ['시소', '시쏘', '씨소', '시소우'], tip: '외래어 표기법: 시소' },
      { q: '넥타이(necktie)의 바른 외래어 표기는?', opts: ['넥타이', '넥타이어', '네타이', '넥다이'], tip: '외래어 표기법: 넥타이' },
      { q: '드라이브(drive)의 바른 외래어 표기는?', opts: ['드라이브', '드라이부', '드라이프', '드라입'], tip: '외래어 표기법: 드라이브' },
      { q: '로켓(rocket)의 바른 외래어 표기는?', opts: ['로켓', '로케트', '로겟', '로켙'], tip: '외래어 표기법: 로켓' },
      { q: '케첩(ketchup)의 바른 외래어 표기는?', opts: ['케첩', '케찹', '켓찹', '케쳅'], tip: '외래어 표기법: 케첩' },
      { q: '골키퍼(goalkeeper)의 바른 외래어 표기는?', opts: ['골키퍼', '골키포', '골키페', '고키퍼'], tip: '외래어 표기법: 골키퍼' },
      { q: '아마추어(amateur)의 바른 외래어 표기는?', opts: ['아마추어', '아마츄어', '아마추워', '아마춰'], tip: '외래어 표기법: 아마추어' },
      { q: '프레젠테이션(presentation)의 바른 외래어 표기는?', opts: ['프레젠테이션', '프리젠테이션', '프레젠테이숀', '프리젠테이숀'], tip: '외래어 표기법: 프레젠테이션' },
      { q: '리모컨(remote control)의 바른 외래어 표기는?', opts: ['리모컨', '리모콘', '리모컨트', '리모콘트'], tip: '외래어 표기법: 리모컨' },
      { q: '‘사슴을 가리키며 말이라고 한다’는 뜻으로, 사실을 왜곡해 남을 속임을 이르는 사자성어는?', opts: ['지록위마', '지녹위마', '지록위말', '지녹위말'], tip: '指鹿爲馬' },
      { q: '‘입술이 없으면 이가 시리다’는 뜻으로, 서로 도움을 주고받는 관계를 이르는 사자성어는?', opts: ['순망치한', '순망치안', '순망치간', '순망치함'], tip: '脣亡齒寒' },
      { q: '‘그루터기를 지키며 토끼를 다시 잡으려 함’을 뜻하는 사자성어는?', opts: ['수주대토', '각주구검', '망양보뢰', '수어지교'], tip: '守株待兔' },
      { q: '‘은혜를 배반하고 덕을 잊음’을 뜻하는 사자성어는?', opts: ['배은망덕', '배은망도', '패은망덕', '배은망옥'], tip: '背恩忘德' },
      { q: '‘매듭을 묶은 사람이 풀어야 한다’는 뜻의 사자성어는?', opts: ['결자해지', '결자해기', '결자해치', '열자해지'], tip: '結者解之' },
      { q: '‘옳고 그름을 따지지 않고 그저 닥치는 대로 처리함’을 뜻하는 사자성어는?', opts: ['불문곡직', '불원천리', '불구대천', '불문가지'], tip: '不問曲直' },
      { q: '‘물건을 보면 갖고 싶은 마음이 생김’을 뜻하는 사자성어는?', opts: ['견물생심', '견물생신', '건물생심', '견물성심'], tip: '見物生心' },
      { q: '‘가난할 때 함께 고생한 아내’를 뜻하는 사자성어는?', opts: ['조강지처', '조강지쳐', '조강지취', '조강지서'], tip: '糟糠之妻' },
      { q: '‘잘못을 고치고 착하게 됨’을 뜻하는 사자성어는?', opts: ['개과천선', '개과처선', '개화천선', '개과전선'], tip: '改過遷善' },
      { q: '‘짙은 안개 속처럼 갈피를 잡을 수 없는 상태’를 뜻하는 사자성어는?', opts: ['오리무중', '오리안개', '오리지중', '오리무종'], tip: '五里霧中' },
      { q: '‘모래 위에 지은 누각’처럼 기초가 튼튼하지 못한 것을 뜻하는 사자성어는?', opts: ['사상누각', '사상루각', '상상누각', '사공누각'], tip: '沙上樓閣' },
      { q: '‘섶에 누워 쓸개를 맛본다’는 뜻으로, 원수를 갚기 위해 고생을 참음은?', opts: ['와신상담', '와신상심', '와신담상', '화신상담'], tip: '臥薪嘗膽' },
      { q: '‘여러 사람의 입을 막기 어렵다’는 뜻의 사자성어는?', opts: ['중구난방', '중구난설', '중구난변', '다구난방'], tip: '衆口難防' },
      { q: '‘많으면 많을수록 더 좋음’을 뜻하는 사자성어는?', opts: ['다다익선', '다다익손', '다다익금', '다다익상'], tip: '多多益善' },
      { q: '‘찾아오는 사람이 많아 집 앞이 시장처럼 된다’는 뜻의 사자성어는?', opts: ['문전성시', '문전성사', '문전시장', '문전성씨'], tip: '門前成市' },
      { q: '‘전에는 들어본 적이 없는 신기한 일’을 뜻하는 사자성어는?', opts: ['전대미문', '전대문미', '전무후무', '미문전대'], tip: '前代未聞' },
      { q: '‘한결같은 정성’을 뜻하는 사자성어는?', opts: ['일편단심', '일편단성', '일편담심', '일편단신'], tip: '一片丹心' },
      { q: '‘임금의 자손이나 매우 귀여운 자손’을 뜻하는 사자성어는?', opts: ['금지옥엽', '금지옥업', '금지옥섭', '금자옥엽'], tip: '金枝玉葉' },
      { q: '‘개똥벌레 빛과 눈빛으로 공부한 노력’을 뜻하는 사자성어는?', opts: ['형설지공', '형설지고', '형설지강', '형성지공'], tip: '螢雪之功' },
      { q: '‘꾸준히 하면 이룰 수 있다’는 뜻으로, 태산을 옮긴 노인 이야기에서 나온 사자성어는?', opts: ['우공이산', '우공이수', '우공산이', '이산우공'], tip: '愚公移山' },
      { q: '‘적을 알고 나를 알면 백 번 싸워도 위태롭지 않다’는 뜻의 사자성어는?', opts: ['지피지기', '지기지피', '지피지적', '지피지아'], tip: '知彼知己' },
      { q: '‘맹자의 어머니가 교육 환경을 위해 세 번 이사했다’는 데서 나온 사자성어는?', opts: ['맹모삼천', '맹모삼선', '맹모이천', '맹모삼천지교'], tip: '孟母三遷' },
      { q: '‘원수 같은 사람이 한 배를 탔다’는 뜻의 사자성어는?', opts: ['오월동주', '오월동선', '오월동차', '월오동주'], tip: '吳越同舟' },
      { q: '‘물과 물고기처럼 떼려야 뗄 수 없는 사이’를 뜻하는 사자성어는?', opts: ['수어지교', '수어지우', '수어지심', '수어지향'], tip: '水魚之交' },
      { q: '‘아침에 내린 명령을 저녁에 바꾼다’는 뜻의 사자성어는?', opts: ['조령모개', '조령석개', '조령모해', '조령모변'], tip: '朝令暮改' },
      { q: '‘세 번 초가집을 찾아갔다’는 뜻으로, 인재를 정성껏 모심을 이르는 사자성어는?', opts: ['삼고초려', '삼고초가', '삼고초당', '삼고초옥'], tip: '三顧草廬' },
      { q: '‘자나 깨나 잊지 못함’을 뜻하는 사자성어는?', opts: ['오매불망', '오매불만', '오매불방', '오매불상'], tip: '寤寐不忘' },
      { q: '‘여러 사람이 입은 달라도 한 목소리로 말함’을 뜻하는 사자성어는?', opts: ['이구동성', '이구동명', '이구동의', '이구동심'], tip: '異口同聲' },
      { q: '‘너무 놀라 얼굴빛이 변함’을 뜻하는 사자성어는?', opts: ['아연실색', '아연실상', '아연색실', '아연망색'], tip: '啞然失色' },
      { q: '‘남을 업신여겨 조금도 꺼리지 않음’을 뜻하는 사자성어는?', opts: ['안하무인', '안하무적', '안하유인', '안하무례'], tip: '眼下無人' }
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
    mid: [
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
    ],
    hard: [
      { q: '고려 태조 왕건이 후대 왕들이 지켜야 할 지침으로 남긴 10개의 유훈은?', opts: ['훈요10조', '시무28조', '정계', '계백료서'], tip: '왕건이 남긴 훈요10조' },
      { q: '고려 광종이 호족 세력을 약화시키기 위해 노비를 양인으로 편입한 제도는?', opts: ['노비안검법', '노비법', '직전법', '전민변정도감'], tip: '956년 광종의 노비안검법' },
      { q: '조선 태종이 왕권 강화를 위해 6조가 국왕에게 직접 보고하게 한 제도는?', opts: ['6조 직계제', '의정부 서사제', '3사 간언제', '현량과'], tip: '태종 때 실시한 6조 직계제' },
      { q: '조선 중종 때 조광조가 건의하여 천거로 인재를 뽑게 한 제도는?', opts: ['현량과', '별시', '알성시', '초집'], tip: '1519년 현량과' },
      { q: '1597년 정유재란 때 명량해협에서 대승을 거둔 장군은?', opts: ['이순신', '권율', '김시민', '곽재우'], tip: '정유재란 명량대첩(1597)' },
      { q: '1636년 병자호란을 일으킨 청 태종에게 조선이 1637년 항복을 한 곳은?', opts: ['삼전도', '강화도', '남한산성', '봉황대'], tip: '1637년 삼전도 항복' },
      { q: '고구려 장수왕이 427년 도읍을 옮긴 곳은?', opts: ['평양', '국내성', '졸본', '한성'], tip: '427년 평양 천도' },
      { q: '475년 고구려의 공격으로 한성이 함락된 뒤 백제가 도읍을 옮긴 곳은?', opts: ['웅진(공주)', '사비(부여)', '익산', '나주'], tip: '475년 문주왕의 웅진 천도' },
      { q: '대조영이 698년에 세운 나라가 국호를 ‘발해’로 바꾼 해는?', opts: ['713년', '698년', '726년', '755년'], tip: '698년 진 건국 → 713년 발해로 개칭' },
      { q: '고려 때 몽골의 침입에 맞서 1232년 강화도로 천도를 단행한 권력자는?', opts: ['최우', '최충헌', '김준', '임연'], tip: '1232년 최우의 강화 천도' },
      { q: '조선 효종 때 청을 정벌하려는 북벌을 주도한 대표적 인물은?', opts: ['송시열', '김육', '채제공', '정약용'], tip: '효종의 북벌을 주도한 송시열' },
      { q: '1894년 동학농민군이 전주성에서 정부군과 맺은 합의는?', opts: ['전주화약', '강화도조약', '제물포조약', '을사늑약'], tip: '1894년 전주화약' },
      { q: '1910년 8월 대한제국이 일본에 국권을 빼앗긴 조약은?', opts: ['한일병합조약', '을사늑약', '정미7조약', '기유각서'], tip: '1910년 한일병합조약' },
      { q: '1940년대 일제가 조선인에게 일본식 성과 이름을 쓰게 한 정책은?', opts: ['창씨개명', '황국신민화', '조선교육령', '산미증식계획'], tip: '1940년 시행된 창씨개명' },
      { q: '일제가 1919년 3·1 운동 이후 무단통치를 대신해 내세운 통치 방식은?', opts: ['문화통치', '무단통치', '헌병통치', '산미증식'], tip: '1920년대 문화통치' },
      { q: '1953년 체결되어 1954년 발효된, 한미 간의 상호 방위 조약은?', opts: ['한미상호방위조약', '한미행정협정', '한미FTA', '한미원자력협정'], tip: '1953년 체결, 1954년 발효' },
      { q: '1972년 박정희 정부가 장기 집권을 위해 개정한 헌법은?', opts: ['유신헌법', '발췌개헌', '3공화국 헌법', '5공화국 헌법'], tip: '1972년 유신헌법' },
      { q: '1270년 강화도에서 출발해 진도·제주로 옮겨가며 몽골에 항전한 부대를 이끈 인물은?', opts: ['배중손', '김통정', '최영', '서희'], tip: '삼별초 항쟁을 이끈 배중손' },
      { q: '미국 《독립선언문》의 초안을 주로 작성한 인물은?', opts: ['토머스 제퍼슨', '조지 워싱턴', '벤저민 프랭클린', '존 애덤스'], tip: '제퍼슨이 초안 작성' },
      { q: '1789년 프랑스 혁명이 시작된 사건은?', opts: ['바스티유 감옥 습격', '루이16세 처형', '나폴레옹 쿠데타', '전국 3부 회의'], tip: '1789년 7월 14일 바스티유 습격' },
      { q: '1914년 제1차 세계대전의 직접적 발단이 된 사건은?', opts: ['사라예보 사건', '베르사유 조약', '뮌헨 협정', '대공황'], tip: '1914년 사라예보 사건' },
      { q: '제2차 세계대전 뒤 유럽 부흥을 위해 미국이 추진한 원조 계획은?', opts: ['마셜 플랜', '트루먼 독트린', '브레턴우즈 체제', '플라자 합의'], tip: '1947년 마셜 플랜' },
      { q: '1991년 소련 해체 뒤 러시아의 초대 대통령이 된 인물은?', opts: ['보리스 옐친', '미하일 고르바초프', '블라디미르 푸틴', '레오니드 브레즈네프'], tip: '보리스 옐친' },
      { q: '2020년 유럽연합(EU)에서 탈퇴한 국가는?', opts: ['영국', '프랑스', '덴마크', '헝가리'], tip: '2020년 브렉시트(영국)' },
      { q: '아프리카 대륙에서 면적이 가장 넓은 나라는?', opts: ['알제리', '콩고민주공화국', '수단', '리비아'], tip: '알제리(약 238만 km²)' },
      { q: '남아메리카에서 면적이 가장 넓은 나라는?', opts: ['브라질', '아르헨티나', '페루', '콜롬비아'], tip: '브라질' },
      { q: '세계에서 가장 깊은 바다(해구)는?', opts: ['마리아나 해구', '푸에르토리코 해구', '자바 해구', '통가 해구'], tip: '마리아나 해구(약 1만 m)' },
      { q: '세계에서 가장 큰 섬은?', opts: ['그린란드', '뉴기니', '보르네오', '마다가스카르'], tip: '그린란드' },
      { q: '세계에서 가장 건조한 사막으로 알려진 곳은?', opts: ['아타카마 사막', '사하라 사막', '고비 사막', '칼라하리 사막'], tip: '남미 아타카마 사막' },
      { q: '유엔(UN)이 세계 인권 선언을 채택한 해는?', opts: ['1948년', '1945년', '1950년', '1966년'], tip: '1948년 12월 10일 채택' },
      { q: '실질 GDP가 2분기 연속 감소하는 경기 침체를 부르는 용어는?', opts: ['기술적 침체', '스태그플레이션', '디플레이션', '리플레이션'], tip: '기술적 침체(Technical Recession)' },
      { q: '회계에서 ‘자산 = 부채 + ___’의 빈칸에 들어가는 것은?', opts: ['자본', '수익', '비용', '매출'], tip: '자산 = 부채 + 자본' },
      { q: '중앙은행이 기준금리를 내려 경기를 부양하는 정책은?', opts: ['확장적 통화정책', '긴축적 통화정책', '확장적 재정정책', '긴축적 재정정책'], tip: '금리 인하·통화량 확대' },
      { q: '한 나라의 수출액에서 수입액을 뺀 값을 뜻하는 용어는?', opts: ['무역수지', '경상수지', '재정수지', '소비자물가지수'], tip: '무역수지 = 수출 − 수입' },
      { q: '화폐 가치가 상승해 물가가 지속적으로 하락하는 현상은?', opts: ['디플레이션', '인플레이션', '스태그플레이션', '리플레이션'], tip: '디플레이션(Deflation)' },
      { q: '기업이 은행을 거치지 않고 자금을 조달하는 직접금융의 대표적 방법은?', opts: ['주식·채권 발행', '예금 예치', '은행 대출', '보험 가입'], tip: '직접금융 = 주식·채권 발행' },
      { q: '한국거래소의 코스닥 시장이 출범한 해는?', opts: ['1996년', '1988년', '1992년', '2000년'], tip: '1996년 코스닥 출범' },
      { q: '국제통화기금(IMF)의 특별인출권(SDR) 통화 바스켓에 포함되지 않는 통화는?', opts: ['한국 원', '미국 달러', '유로', '중국 위안'], tip: 'SDR = 달러·유로·위안·엔·파운드' },
      { q: '명목 GDP에서 물가 변동의 영향을 제거한 지표는?', opts: ['실질 GDP', '잠재 GDP', '명목 GNI', '1인당 GDP'], tip: '실질 GDP' },
      { q: '전류의 세기를 나타내는 국제단위는?', opts: ['암페어(A)', '볼트(V)', '옴(Ω)', '와트(W)'], tip: '전류의 단위는 암페어' },
      { q: '전기 저항의 단위는?', opts: ['옴(Ω)', '암페어(A)', '쿨롬(C)', '헤르츠(Hz)'], tip: '저항의 단위는 옴' },
      { q: '원자핵의 존재를 밝혀낸 실험은?', opts: ['러더퍼드의 알파 입자 산란 실험', '톰슨의 음극선 실험', '밀리컨의 기름방울 실험', '채드윅의 중성자 발견'], tip: '1911년 러더퍼드 알파 산란 실험' },
      { q: 'DNA의 이중나선 구조를 밝힌 두 과학자는?', opts: ['왓슨과 크릭', '멘델과 다윈', '파스퇴르와 코흐', '퀴리와 아인슈타인'], tip: '1953년 왓슨과 크릭' },
      { q: '원소 주기율표를 처음 만든 과학자는?', opts: ['드미트리 멘델레예프', '존 돌턴', '닐스 보어', '어니스트 러더퍼드'], tip: '1869년 멘델레예프' },
      { q: '태양계 행성 중 자전축이 거의 눕혀져 옆으로 자전하는 행성은?', opts: ['천왕성', '해왕성', '토성', '화성'], tip: '천왕성 자전축 기울기 약 98°' },
      { q: '2025년 기준 태양계에서 확인된 위성이 가장 많은 행성은?', opts: ['토성', '목성', '천왕성', '해왕성'], tip: '토성이 가장 많은 위성을 보유' },
      { q: '지구 대기에서 약 0.04%를 차지하는 온실가스는?', opts: ['이산화탄소', '메테인', '아르곤', '오존'], tip: '이산화탄소 약 420ppm' },
      { q: '세계에서 면적이 가장 큰 호수는?', opts: ['카스피해', '슈피리어호', '빅토리아호', '아랍호'], tip: '카스피해(약 37만 km²)' },
      { q: '세계에서 가장 깊은 호수는?', opts: ['바이칼호', '탕가니카호', '슈피리어호', '빅토리아호'], tip: '바이칼호(최대 수심 약 1,642m)' },
      { q: '전자의 전하량을 처음 정밀하게 측정한 실험은?', opts: ['밀리컨의 기름방울 실험', '러더퍼드 산란 실험', '톰슨의 음극선 실험', '광전효과 실험'], tip: '밀리컨 기름방울 실험' },
      { q: 'RGB 색상 모드에서 R·G·B 각 채널이 8비트일 때 표현 가능한 색 수는?', opts: ['약 1,677만 가지', '약 6만 5천 가지', '약 256가지', '약 4,096가지'], tip: '256³ = 16,777,216가지' },
      { q: '인터넷 프로토콜 IPv4 주소는 몇 비트로 구성되는가?', opts: ['32비트', '64비트', '128비트', '16비트'], tip: 'IPv4 = 32비트, IPv6 = 128비트' },
      { q: 'CPU와 주기억장치의 속도 차이를 줄이기 위해 쓰는 고속 임시 메모리는?', opts: ['캐시 메모리', 'ROM', 'SSD', 'GPU'], tip: '캐시 메모리(Cache Memory)' },
      { q: '‘반도체 집적도가 약 2년마다 두 배가 된다’는 법칙은?', opts: ['무어의 법칙', '메칼프의 법칙', '암달의 법칙', '무어의 역설'], tip: '무어의 법칙(Moore’s Law)' },
      { q: '2024년 노벨 물리학상을 받은, 인공신경망·머신러닝 연구의 두 과학자는?', opts: ['존 홉필드와 제프리 힌턴', '알버트 아인슈타인과 닐스 보어', '팀 버너스리와 빈트 서프', '제임스 왓슨과 프랜시스 크릭'], tip: '2024년 노벨 물리학상: 홉필드·힌턴' },
      { q: '2024년 노벨 화학상을 받은 단백질 구조 예측 연구를 이끈, AI 기업 딥마인드의 최고경영자는?', opts: ['데미스 허사비스', '제프리 힌턴', '샘 올트먼', '일리야 수츠케버'], tip: '2024년 노벨 화학상: 데미스 허사비스' },
      { q: '중국 전한 시대에 《사기》를 지은 역사가는?', opts: ['사마천', '사마광', '공자', '반고'], tip: '사마천 《사기》' },
      { q: '소크라테스의 제자로 《국가》를 저술한 그리스 철학자는?', opts: ['플라톤', '아리스토텔레스', '피타고라스', '헤라클레이토스'], tip: '플라톤 《국가》' },
      { q: '《햄릿》 《맥베스》 등을 쓴 영국 극작가는?', opts: ['셰익스피어', '찰스 디킨스', '바이런', '버지니아 울프'], tip: '윌리엄 셰익스피어' },
      { q: '《이방인》 《페스트》를 쓴 프랑스 작가이자 1957년 노벨 문학상 수상자는?', opts: ['알베르 카뮈', '장폴 사르트르', '마르셀 프루스트', '빅토르 위고'], tip: '알베르 카뮈' },
      { q: '인상주의 화가로 《수련》 연작을 남긴 프랑스 화가는?', opts: ['클로드 모네', '폴 세잔', '앙리 마티스', '에드가 드가'], tip: '클로드 모네' },
      { q: '베토벤 제9번 교향곡의 마지막 합창 가사에 쓰인 시는?', opts: ['실러의 《환희의 송가》', '괴테의 《파우스트》', '하이네의 시', '니체의 시'], tip: '실러 《환희의 송가》' },
      { q: '조선 후기 풍속화로 《씨름》 《단오풍정》을 그린 화가는?', opts: ['김홍도', '신윤복', '장승업', '정선'], tip: '김홍도' },
      { q: '《양반전》 《허생전》을 쓴 조선 후기 실학자 겸 소설가는?', opts: ['박지원', '박제가', '홍대용', '이익'], tip: '연암 박지원' },
      { q: '고대 그리스의 의학을 집대성해 ‘의학의 아버지’로 불리는 인물은?', opts: ['히포크라테스', '갈레노스', '아리스토텔레스', '플라톤'], tip: '히포크라테스' },
      { q: '지동설을 주장한 폴란드 천문학자는?', opts: ['코페르니쿠스', '갈릴레오 갈릴레이', '요하네스 케플러', '조르다노 브루노'], tip: '니콜라우스 코페르니쿠스' }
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
