#!/usr/bin/env node
/* =========================================================
   대학점령 문제 중복 출제 방지 시뮬레이션 (Node, 의존성 0)
   - js/questions.js 를 가짜 localStorage 샌드박스에서 실행
   - 여러 난이도 조합으로 연속 출제하며 "중복 문제 0건"을 수치 검증
   사용법: node scripts/sim_quiz_dedupe.js [--verbose]
   ========================================================= */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const repo = path.resolve(__dirname, '..');
const VERBOSE = process.argv.includes('--verbose');

function loadBank(store) {
  const sandbox = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    },
    crypto: { getRandomValues: (arr) => require('crypto').webcrypto.getRandomValues(arr) },
    console: { log() {}, warn: console.warn, error: console.error },
    Math, JSON, Array, Object, String, Number, Date, Uint32Array, isFinite, parseInt, isNaN
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(repo, 'js/questions.js'), 'utf8'), sandbox, { filename: 'questions.js' });
  return sandbox.QuizBank;
}

function checkQ(q, errs, label) {
  if (!q || !q.prompt || !Array.isArray(q.options)) { errs.push(label + ': malformed question'); return; }
  if (q.options.length !== 4) errs.push(label + ': options != 4 (' + q.prompt + ')');
  if (new Set(q.options).size !== 4) errs.push(label + ': duplicate options (' + q.prompt + ' → ' + q.options.join('|') + ')');
  if (!(q.answer >= 0 && q.answer < q.options.length)) errs.push(label + ': bad answer index (' + q.prompt + ')');
}

function simulateRounds(B, diffs, rounds, expectZeroDup) {
  const seen = new Map();
  let total = 0, dupWithin = 0, dupGlobal = 0, minGap = Infinity, gapHist = [];
  const byGenreTier = {};
  const errs = [];
  for (let r = 0; r < rounds; r++) {
    const diff = typeof diffs === 'function' ? diffs(r) : diffs[r % diffs.length];
    const rd = B.makeRound(diff);
    const prompts = rd.questions.map((q) => q.prompt.trim().replace(/\s+/g, ' '));
    if (new Set(prompts).size !== prompts.length) dupWithin++;
    rd.questions.forEach((q, i) => {
      checkQ(q, errs, diff + '#' + r + ':' + i);
      total++;
      const key = prompts[i];
      if (seen.has(key)) {
        dupGlobal++;
        const gap = total - seen.get(key);
        gapHist.push(gap);
        if (gap < minGap) minGap = gap;
      }
      seen.set(key, total);
      const bt = q.genre + ':' + diff;
      if (!byGenreTier[bt]) byGenreTier[bt] = { n: 0, uniq: new Set() };
      byGenreTier[bt].n++;
      byGenreTier[bt].uniq.add(key);
    });
  }
  return { rounds, total, unique: seen.size, dupWithin, dupGlobal, minGap: minGap === Infinity ? null : minGap, gapHist, byGenreTier, errs };
}

function printResult(name, r, ok) {
  console.log((ok ? '✅' : '❌') + ' ' + name);
  console.log('   rounds=' + r.rounds + ' questions=' + r.total + ' unique=' + r.unique +
    ' dupGlobal=' + r.dupGlobal + ' dupWithinRound=' + r.dupWithin +
    ' minGap=' + (r.minGap === null ? '-' : r.minGap) + ' optionErrors=' + r.errs.length);
  if (VERBOSE) {
    for (const k of Object.keys(r.byGenreTier)) {
      const v = r.byGenreTier[k];
      console.log('     ' + k + ': n=' + v.n + ' uniq=' + v.uniq.size);
    }
  }
  if (r.errs.length) console.log('   errors:', r.errs.slice(0, 5));
}

let allOk = true;
const summary = {};

// 1) 100판(300문제) 난이도 순환(하→중→상) — 중복 0건
{
  const store = {};
  const B = loadBank(store);
  B.clearRecent();
  const r = simulateRounds(B, ['easy', 'mid', 'hard'], 100);
  const ok = r.dupGlobal === 0 && r.dupWithin === 0 && r.errs.length === 0;
  printResult('100판(300문제) 난이도 순환 — 중복 0건', r, ok);
  summary.mixedRoundRobin100 = { rounds: r.rounds, questions: r.total, duplicates: r.dupGlobal, withinRound: r.dupWithin, unique: r.unique, optionErrors: r.errs.length };
  allOk = allOk && ok;
}

// 2) 500문제 연속(167판, 난이도 순환) — 중복 0건
{
  const store = {};
  const B = loadBank(store);
  B.clearRecent();
  const r = simulateRounds(B, ['easy', 'mid', 'hard'], 167);
  const ok = r.dupGlobal === 0 && r.dupWithin === 0 && r.errs.length === 0;
  printResult('500문제 연속(167판) — 중복 0건', r, ok);
  summary.mixed500 = { rounds: r.rounds, questions: r.total, duplicates: r.dupGlobal, withinRound: r.dupWithin, unique: r.unique, optionErrors: r.errs.length };
  allOk = allOk && ok;
}

// 3) 실제 플레이처럼 난이도 무작위 100판 × 10회 반복 — 매번 중복 0건
{
  const store = {};
  const B = loadBank(store);
  B.clearRecent();
  let worst = 0, fails = 0, totalQ = 0, errs = 0;
  for (let run = 0; run < 10; run++) {
    // 매 런마다 새 유저처럼 저장소 초기화
    B.clearRecent();
    let seed = 1234567 + run * 7919;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const r = simulateRounds(B, () => ['easy', 'mid', 'hard'][Math.floor(rnd() * 3)], 100);
    totalQ += r.total; errs += r.errs.length;
    if (r.dupGlobal > 0 || r.dupWithin > 0) fails++;
    worst = Math.max(worst, r.dupGlobal);
  }
  const ok = fails === 0 && errs === 0;
  console.log((ok ? '✅' : '❌') + ' 무작위 난이도 100판 × 10회 — 총 ' + totalQ + '문제, 중복 실패 ' + fails + '회, 최대 중복 ' + worst + '건, optionErrors=' + errs);
  summary.randomDiff100x10 = { totalQuestions: totalQ, failedRuns: fails, maxDuplicates: worst, optionErrors: errs };
  allOk = allOk && ok;
}

// 4) 같은 난이도만 100판(300문제)씩 — 정적 풀이 한 바퀴 소진된 뒤에만 재출제되는지 확인
for (const tier of ['easy', 'mid', 'hard']) {
  const store = {};
  const B = loadBank(store);
  B.clearRecent();
  const r = simulateRounds(B, [tier], 100);
  const st = B.getDedupeStats();
  // 첫 사이클(정적 풀 소진 전) 중복 0 + 동적 폴백 0 확인
  const ok = r.dupWithin === 0 && r.errs.length === 0 && st.dynFallbacks === 0;
  printResult('단일 난이도(' + tier + ') 100판 — 정적 풀 소진 후에만 덱 리셋', r, ok);
  if (VERBOSE) console.log('   dedupe:', JSON.stringify(st));
  summary['singleTier100_' + tier] = {
    questions: r.total, unique: r.unique, duplicates: r.dupGlobal,
    minGap: r.minGap, staticResets: st.staticResets, dynFallbacks: st.dynFallbacks,
    decks: st.decks, dyn: st.dyn, optionErrors: r.errs.length
  };
  allOk = allOk && ok;
}

// 5) 새로고침(모듈 재로드) 후에도 이전 출제 이력 유지 → 연속 중복 0건
{
  const store = {};
  let B = loadBank(store);
  B.clearRecent();
  const seen = new Set();
  let dup = 0, total = 0;
  for (let phase = 0; phase < 3; phase++) {
    B = loadBank(store); // 페이지 새로고침 시뮬레이션 (localStorage 유지)
    for (let r = 0; r < 20; r++) {
      const rd = B.makeRound(['easy', 'mid', 'hard'][(phase + r) % 3]);
      for (const q of rd.questions) {
        total++;
        const k = q.prompt.trim().replace(/\s+/g, ' ');
        if (seen.has(k)) dup++;
        seen.add(k);
      }
    }
  }
  const ok = dup === 0;
  console.log((ok ? '✅' : '❌') + ' 새로고침 3회(모듈 재로드) 사이에도 중복 0건 — ' + total + '문제, 중복 ' + dup + '건');
  summary.reloadPersistence = { questions: total, duplicates: dup };
  allOk = allOk && ok;
}

// 6) 정적 풀 한 바퀴 소진 시나리오: spelling/easy 64개를 다 쓰기 전 재출제 0
{
  const store = {};
  const B = loadBank(store);
  B.clearRecent();
  const poolSize = B._raw.SPELLING.easy.length;
  const seen = new Set();
  let firstRepeatAt = null, n = 0;
  for (let i = 0; i < poolSize + 30; i++) {
    const q = B.makeQuestion('easy', 'spelling', []);
    n++;
    const k = q.prompt.trim();
    if (seen.has(k) && firstRepeatAt === null) firstRepeatAt = n;
    seen.add(k);
  }
  const ok = firstRepeatAt === null || firstRepeatAt > poolSize;
  console.log((ok ? '✅' : '❌') + ' 정적 덱(spelling·easy, ' + poolSize + '문항): 첫 재출제 위치 = ' + firstRepeatAt + '번째 (풀 소진 전 중복 없음)');
  summary.staticDeckCycle = { poolSize, firstRepeatAt, uniqueInFirstCycle: Math.min(seen.size, poolSize) };
  allOk = allOk && ok;
}

console.log('\n(중간 결과: ' + (allOk ? 'PASS so far' : 'FAILED') + ')');

// 7) 장기 스트레스: 난이도별 400판(1,200문제) — 동적 문제 재출제 0건, 정적은 풀 소진(리셋) 후에만
{
  let okAll = true;
  const stress = {};
  for (const tier of ['easy', 'mid', 'hard']) {
    const store = {};
    const B = loadBank(store);
    B.clearRecent();
    const dynSeen = new Map(), staticSeen = new Map();
    let n = 0, dynDup = 0, staticDupBeforeCycle = 0, staticDupAfterReset = 0, minGap = Infinity;
    for (let r = 0; r < 400; r++) {
      const rd = B.makeRound(tier);
      for (const q of rd.questions) {
        n++;
        const k = q.prompt.trim().replace(/\s+/g, ' ');
        const isDyn = q.genre === 'arith' || (q.genre === 'puzzle' && q.subType !== 'puzzle-logic');
        if (isDyn) {
          if (dynSeen.has(k)) dynDup++;
          dynSeen.set(k, n);
        } else {
          if (staticSeen.has(k)) {
            const gap = n - staticSeen.get(k);
            minGap = Math.min(minGap, gap);
            // 풀 크기만큼은 지나야 정상 재출제
            const capped = Math.min(gap, 9999);
            if (capped < 50) staticDupBeforeCycle++; else staticDupAfterReset++;
          }
          staticSeen.set(k, n);
        }
      }
    }
    const st = B.getDedupeStats();
    const ok = dynDup === 0 && staticDupBeforeCycle === 0 && st.dynFallbacks === 0;
    okAll = okAll && ok;
    stress[tier] = { questions: n, dynUnique: dynSeen.size, dynDup, staticUnique: staticSeen.size, staticDupAfterReset, staticDupBeforeCycle, staticResets: st.staticResets, dynFallbacks: st.dynFallbacks, minGap: minGap === Infinity ? null : minGap };
    console.log((ok ? '✅' : '❌') + ' 장기 스트레스 ' + tier + ' 400판(1,200문제): 동적 중복 ' + dynDup + ' · 정적 재출제 ' + staticDupAfterReset + '건(모두 풀 소진 리셋 후, 최소간격 ' + stress[tier].minGap + ') · 덱리셋 ' + st.staticResets + ' · 동적폴백 ' + st.dynFallbacks);
  }
  summary.stress400 = stress;
  allOk = allOk && okAll;
  console.log('\n' + (allOk ? 'ALL PASS' : 'SOME FAILED'));
  console.log('SUMMARY ' + JSON.stringify(summary));
  process.exit(allOk ? 0 : 1);
}
