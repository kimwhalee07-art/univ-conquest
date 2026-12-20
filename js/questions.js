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

  var RECENT_KEY = 'univ_conquest_recent_q_v1';
  var RECENT_MAX = 60;
  var recentPrompts = [];
  var lastGenre = null;
  var lastSubType = null;

  function loadRecent() {
    try {
      var raw = localStorage.getItem(RECENT_KEY);
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) recentPrompts = arr.slice(-RECENT_MAX);
      }
    } catch (e) { /* ignore */ }
  }
  function saveRecent() {
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(recentPrompts.slice(-RECENT_MAX))); } catch (e) { /* ignore */ }
  }
  function recordPrompt(p) {
    if (!p) return;
    var idx = recentPrompts.indexOf(p);
    if (idx >= 0) recentPrompts.splice(idx, 1);
    recentPrompts.push(p);
    if (recentPrompts.length > RECENT_MAX) recentPrompts = recentPrompts.slice(-RECENT_MAX);
    saveRecent();
  }
  loadRecent();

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
        a = rint(12, 68); b = rint(11, 59);
        ans = a + b; prompt = a + ' + ' + b + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, ans + 1, ans - 1];
      } else if (t === 2) {
        a = rint(41, 98); b = rint(11, Math.min(39, a - 10));
        ans = a - b; prompt = a + ' − ' + b + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, ans + 1, ans - 1];
      } else if (t === 3) {
        a = rint(11, 24); b = rint(3, 8);
        ans = a * b; prompt = a + ' × ' + b + ' = ?';
        traps = [ans + b, ans - b, ans + 10, ans - 10, ans + 2];
      } else if (t === 4) {
        d = rint(3, 9); b = rint(6, 22); a = d * b;
        ans = b; prompt = a + ' ÷ ' + d + ' = ?';
        traps = [ans + 1, ans - 1, ans + 2, ans - 2, ans + 3, ans + 10];
      } else if (t === 5) {
        var p = pick([10, 20, 25, 50]);
        var base = pick([20, 40, 60, 80, 100, 120, 160, 200, 240, 280, 320, 360, 400]);
        ans = Math.round(base * p / 100);
        prompt = fmt(base) + '의 ' + p + '% = ?';
        traps = [ans + 10, ans - 10, ans + 5, ans - 5, ans * 2];
      } else if (t === 6) {
        a = pick([30, 40, 50, 60, 70, 80, 90, 100]); b = rint(2, 6);
        ans = a * b; suffix = 'km';
        prompt = '시속 ' + a + 'km로 ' + b + '시간 이동한 거리는?';
        traps = [ans + a, ans - a, ans + 20, ans - 20, ans + 10];
      } else {
        a = rint(4, 18); b = rint(3, 14);
        if (Math.random() < 0.5) {
          ans = a * b;
          prompt = '가로 ' + a + ', 세로 ' + b + '인 직사각형의 넓이는?';
          traps = [(a + b) * 2, ans + a, ans - b, ans + 4, ans - 4];
        } else {
          ans = (a + b) * 2;
          prompt = '가로 ' + a + ', 세로 ' + b + '인 직사각형의 둘레는?';
          traps = [a + b, a * b, ans + 2, ans - 2, ans + 4];
        }
      }
    } else if (diff === 'mid') {
      // 중(20P): 집중해야 풀리는 2단계 복합 연산 · 두 자리 곱셈 · 나눗셈 결합 · 할인 역산 · 도형
      var t2 = rint(1, 8);
      if (t2 === 1) {
        a = rint(11, 26); b = rint(4, 8); c = rint(12, 48);
        ans = a * b + c; prompt = '(' + a + ' × ' + b + ') + ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, a * b - c];
      } else if (t2 === 2) {
        a = rint(13, 28); b = rint(5, 9); c = rint(14, 52);
        while (a * b - c < 20) a += 2;
        ans = a * b - c; prompt = '(' + a + ' × ' + b + ') − ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, ans + 20];
      } else if (t2 === 3) {
        a = rint(12, 22); b = rint(11, 16);
        ans = a * b; prompt = a + ' × ' + b + ' = ?';
        traps = [ans + 10, ans - 10, ans + a, ans - b, ans + 20];
      } else if (t2 === 4) {
        d = rint(6, 13); b = rint(12, 29); c = rint(11, 44); a = d * b;
        ans = b + c; prompt = fmt(a) + ' ÷ ' + d + ' + ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, ans + 4];
      } else if (t2 === 5) {
        var p2 = pick([15, 25, 30, 35, 40, 45]);
        var base2 = pick([120, 140, 160, 180, 200, 220, 240, 260, 280, 320, 360, 400]);
        ans = Math.round(base2 * p2 / 100);
        prompt = fmt(base2) + '의 ' + p2 + '% = ?';
        traps = [ans + 10, ans - 10, ans + 5, ans - 5, Math.round(base2 * (p2 + 5) / 100)];
      } else if (t2 === 6) {
        var disc = pick([20, 25, 50]);
        var unit = disc === 25 ? 4000 : (disc === 20 ? 5000 : 2000);
        var orig = unit * rint(3, 14);
        var sale = Math.round(orig * (100 - disc) / 100);
        ans = orig; suffix = '원';
        prompt = disc + '% 할인 후 ' + fmt(sale) + '원일 때 원가는?';
        traps = [Math.round(sale * (100 + disc) / 100), orig + 4000, orig - 4000, orig + 5000, orig - 5000];
      } else if (t2 === 7) {
        a = rint(6, 24) * 2; b = rint(5, 19);
        ans = Math.round(a * b / 2);
        prompt = '밑변 ' + a + ', 높이 ' + b + '인 삼각형의 넓이는?';
        traps = [a * b, ans + a, ans - b, ans + 4, ans - 4];
      } else {
        var spd = pick([40, 50, 60, 80, 90, 100, 120]);
        var mins = pick([30, 45, 90, 120, 150, 180]);
        var dist = Math.round(spd * mins / 60);
        // 정확한 정수 거리 보장
        while ((spd * mins) % 60 !== 0) mins = pick([30, 60, 90, 120, 150, 180]);
        dist = (spd * mins) / 60;
        ans = dist; suffix = 'km';
        prompt = '시속 ' + spd + 'km로 ' + mins + '분 이동한 거리는?';
        traps = [ans + 10, ans - 10, ans + 15, ans - 15, ans + 20];
      }
    } else {
      // 상(30P): 10초 변별력 고난도 — 복합 사칙 · 두 자리 나눗셈 · 역산 · 제곱차 · 중복 할인 · 조합
      var t3 = rint(1, 7);
      if (t3 === 1) {
        a = rint(17, 34); b = rint(12, 18); c = rint(55, 175);
        while (a * b - c < 50) a += 4;
        ans = a * b - c; prompt = '(' + a + ' × ' + b + ') − ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 20, ans - 20, ans + 4, ans - 4];
      } else if (t3 === 2) {
        a = rint(240, 520); b = rint(11, 19); c = rint(8, 14);
        while (a - b * c < 30) a += 60;
        ans = a - b * c; prompt = a + ' − ' + b + ' × ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 20, ans - 20, ans + 4, ans - 4];
      } else if (t3 === 3) {
        d = rint(11, 18); b = rint(18, 42); c = rint(17, 58); a = d * b;
        var minus = Math.random() < 0.35 && b > c + 8;
        ans = minus ? (b - c) : (b + c);
        prompt = fmt(a) + ' ÷ ' + d + (minus ? ' − ' : ' + ') + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, ans + 4, ans - 4];
      } else if (t3 === 4) {
        var inc = Math.random() < 0.35;
        if (inc) {
          var pInc = pick([20, 25]);
          var origI = pick([20000, 24000, 32000, 36000, 40000, 48000, 56000, 60000, 72000]);
          var afterI = Math.round(origI * (100 + pInc) / 100);
          ans = origI; suffix = '원';
          prompt = pInc + '% 인상 후 ' + fmt(afterI) + '원일 때 원가는?';
          traps = [Math.round(afterI * (100 - pInc) / 100), origI + 4000, origI - 4000, origI + 6000];
        } else {
          var pDec = pick([20, 25, 30, 40]);
          var origD = pick([20000, 30000, 40000, 50000, 60000, 70000, 80000, 90000]);
          var saleD = Math.round(origD * (100 - pDec) / 100);
          ans = origD; suffix = '원';
          prompt = pDec + '% 할인 후 ' + fmt(saleD) + '원일 때 원가는?';
          traps = [Math.round(saleD * (100 + pDec) / 100), origD + 4000, origD - 4000, origD + 5000, origD - 5000];
        }
      } else if (t3 === 5) {
        b = rint(11, 35); var gap = rint(2, 12); a = b + gap;
        ans = a * a - b * b; prompt = a + '² − ' + b + '² = ?';
        traps = [gap * gap, ans + 10, ans - 10, ans + 20, ans - 20];
      } else if (t3 === 6) {
        // 연속한 세 자연수의 합 → 가장 큰 수
        var midN = rint(15, 195);
        var sum3 = midN * 3;
        ans = midN + 1;
        prompt = '연속한 세 자연수의 합이 ' + sum3 + '일 때 가장 큰 수는?';
        traps = [midN, midN + 2, midN - 1, midN + 3];
      } else {
        var n = rint(6, 25);
        ans = Math.round(n * (n - 1) / 2); suffix = '가지';
        prompt = n + '명 중 대표 2명을 뽑는 경우의 수는?';
        traps = [n * (n - 1), ans + n, ans - 2, ans + 3, n * 2];
      }
    }
    var o = makeNumOptions(ans, traps, suffix);
    return {
      genre: 'arith', genreLabel: '🧮 수리·암산', type: 'choice',
      prompt: prompt, sub: sub,
      options: o.options, answer: o.answer,
      tip: '정답은 ' + fmt(ans) + suffix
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
      { q: '30을 1/2로 나누고 10을 더하면?', opts: ['70', '25', '40', '65'], tip: '30÷0.5+10 = 70' }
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
      { q: '서로 다른 동전 3개를 던져 앞면이 정확히 2개 나올 확률은?', opts: ['3/8', '1/4', '1/2', '1/8'], tip: '₃C₂ / 8 = 3/8' }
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
      { q: '5명이 원탁에 둘러앉는 경우의 수는? (회전 일치)', opts: ['24가지', '120가지', '60가지', '12가지'], tip: '원순열 (5−1)! = 24' }
    ]
  };

  function makePuzzle(diff, used) {
    if (diff === 'easy') {
      var k = rint(1, 5);
      if (k === 1) {
        // 등차수열
        var s0 = rint(2, 30), d0 = rint(2, 12), seq = [];
        for (var i = 0; i < 5; i++) seq.push(s0 + i * d0);
        var ans = s0 + 5 * d0;
        var o = makeNumOptions(ans, [ans + d0, ans - d0, ans + 2, ans - 2]);
        return { genre: 'puzzle', genreLabel: '🧠 수열·추론', type: 'choice', prompt: seq.join(', ') + ', ?', sub: '규칙을 찾아 빈칸의 수를 골라라!', options: o.options, answer: o.answer, tip: '+' + d0 + '씩 증가 → ' + ans };
      } else if (k === 2) {
        // 요일 추론
        var dIdx = rint(0, 6), add = rint(8, 45);
        var ansDay = DAYS[(dIdx + add) % 7];
        var pool = shuffle(DAYS.filter(function (x) { return x !== ansDay; })).slice(0, 3);
        var opts = shuffle([ansDay].concat(pool));
        return { genre: 'puzzle', genreLabel: '🧠 수열·추론', type: 'choice', prompt: '오늘이 ' + DAYS[dIdx] + '이면 ' + add + '일 뒤는 무슨 요일?', sub: '7로 나눈 나머지를 활용하라!', options: opts, answer: opts.indexOf(ansDay), tip: add + ' = 7×' + Math.floor(add / 7) + '+' + (add % 7) + ' → ' + ansDay };
      } else if (k === 3) {
        // 알파벳 규칙
        var st = rint(0, 12), step = rint(1, 3), arr = [];
        for (var j = 0; j < 4; j++) arr.push(ALPHA[st + j * step]);
        var ansCh = ALPHA[st + 4 * step];
        var cands = [ALPHA[st + 4 * step + 1], ALPHA[st + 4 * step - 1], ALPHA[st + 4 * step + 2]].filter(function (c) { return c && c !== ansCh; });
        while (cands.length < 3) { var rc = ALPHA[rint(0, 25)]; if (rc !== ansCh && cands.indexOf(rc) < 0) cands.push(rc); }
        var optsA = shuffle([ansCh].concat(cands.slice(0, 3)));
        return { genre: 'puzzle', genreLabel: '🧠 수열·추론', type: 'choice', prompt: arr.join(', ') + ', ?', sub: '다음에 올 알파벳은?', options: optsA, answer: optsA.indexOf(ansCh), tip: '+' + step + '칸씩 이동 → ' + ansCh };
      } else if (k === 4) {
        // 시간 더하기
        var hh = rint(1, 10), mm = pick([10, 15, 20, 25, 30, 35, 40, 45, 50]), plus = pick([25, 35, 40, 45, 50, 55, 75, 80, 95]);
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
        return { genre: 'puzzle', genreLabel: '🧠 수열·추론', type: 'choice', prompt: hh + '시 ' + mm + '분에서 ' + plus + '분 뒤 시각은?', sub: '정확한 시각을 골라라!', options: optsT, answer: optsT.indexOf(ansT), tip: '정답은 ' + ansT };
      } else {
        var it = pick(LOGIC.easy);
        var cor = it.opts[0], ord = shuffle(it.opts);
        return { genre: 'puzzle', genreLabel: '🧠 수열·추론', type: 'choice', prompt: it.q, sub: '가볍게 생각해 보자!', options: ord, answer: ord.indexOf(cor), tip: it.tip };
      }
    } else if (diff === 'mid') {
      var k2 = rint(1, 5);
      if (k2 === 1) {
        // 계차수열
        var a0 = rint(2, 16), d1 = rint(2, 6), dd = rint(1, 4), seq2 = [], cur = a0;
        for (var i2 = 0; i2 < 5; i2++) { seq2.push(cur); cur += d1 + i2 * dd; }
        var o2 = makeNumOptions(cur, [cur - dd, cur + dd, cur + 2, cur - 2]);
        return { genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: seq2.join(', ') + ', ?', sub: '계차 규칙을 찾아라!', options: o2.options, answer: o2.answer, tip: '계차 +' + d1 + ', +' + (d1 + dd) + '… → ' + cur };
      } else if (k2 === 2) {
        // 교대 수열
        var x0 = rint(2, 14), dx = rint(2, 6), y0 = rint(18, 36), dy = rint(2, 5);
        var seq3 = [x0, y0, x0 + dx, y0 - dy, x0 + 2 * dx, y0 - 2 * dy];
        var ans3 = x0 + 3 * dx;
        var o3 = makeNumOptions(ans3, [y0 - 3 * dy, ans3 + dx, ans3 - dx, ans3 + 2]);
        return { genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: seq3.join(', ') + ', ?', sub: '홀수·짝수 번째를 나눠 보라!', options: o3.options, answer: o3.answer, tip: '홀수항 +' + dx + ' → ' + ans3 };
      } else if (k2 === 3) {
        // 시침·분침 각도 (H시 30분)
        var hr = rint(1, 11);
        var hAng = hr * 30 + 15, mAng = 180;
        var diffA = Math.abs(hAng - mAng);
        var ansA = Math.min(diffA, 360 - diffA);
        var oA = makeNumOptions(ansA, [ansA + 15, Math.max(5, ansA - 15), ansA + 10, Math.max(5, ansA - 10)], '도');
        return { genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: hr + '시 30분일 때 시침과 분침이 이루는 작은 각도는?', sub: '시침도 30분만큼 움직인다!', options: oA.options, answer: oA.answer, tip: '|' + hAng + '°−180°| → ' + ansA + '도' };
      } else if (k2 === 4) {
        // n² ± k 수열
        var n0 = rint(2, 8), off = pick([-3, -2, -1, 1, 2, 3, 4]), seq4 = [];
        for (var i4 = 0; i4 < 5; i4++) seq4.push((n0 + i4) * (n0 + i4) + off);
        var ans4 = (n0 + 5) * (n0 + 5) + off;
        var o4 = makeNumOptions(ans4, [ans4 - off, ans4 + 2, ans4 - 2, ans4 + 4]);
        return { genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: seq4.join(', ') + ', ?', sub: '제곱수 규칙을 찾아라!', options: o4.options, answer: o4.answer, tip: 'n²' + (off >= 0 ? '+' + off : off) + ' → ' + ans4 };
      } else {
        var it2 = pick(LOGIC.mid);
        var cor2 = it2.opts[0], ord2 = shuffle(it2.opts);
        return { genre: 'puzzle', genreLabel: '🧠 수열·논리', type: 'choice', prompt: it2.q, sub: '함정에 속지 마라!', options: ord2, answer: ord2.indexOf(cor2), tip: it2.tip };
      }
    } else {
      var k3 = rint(1, 5);
      if (k3 === 1) {
        // 피보나치 변형
        var f1 = rint(2, 14), f2 = rint(3, 16), fk = pick([-2, -1, 0, 1, 2, 3]);
        var sq = [f1, f2];
        for (var j2 = 2; j2 < 6; j2++) sq.push(sq[j2 - 1] + sq[j2 - 2] + fk);
        var ansF = sq[5] + sq[4] + fk;
        var oF = makeNumOptions(ansF, [ansF + 1, ansF - 1, ansF + 2, ansF - 2, ansF + 4]);
        return { genre: 'puzzle', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: sq.join(', ') + ', ?', sub: '앞 두 항의 관계를 파악하라!', options: oF.options, answer: oF.answer, tip: '앞 두 수 합' + (fk === 0 ? '' : (fk > 0 ? '+' + fk : fk)) + ' → ' + ansF };
      } else if (k3 === 2) {
        // 교대 연산: ×2, +k 반복 (sq2: v0, ×2, +k, ×2, +k, ×2 → 다음 7번째 항은 +k 차례!)
        var v3 = rint(2, 24), addK = rint(2, 15), sq2 = [v3];
        for (var m = 0; m < 5; m++) {
          v3 = (m % 2 === 0) ? (v3 * 2) : (v3 + addK);
          sq2.push(v3);
        }
        var ansC = v3 + addK;
        var oC = makeNumOptions(ansC, [v3 * 2, ansC + addK, Math.max(1, ansC - addK), ansC + 2, Math.max(1, ansC - 2)]);
        return { genre: 'puzzle', subType: 'puzzle-hard-alt', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: sq2.join(', ') + ', ?', sub: '×2와 덧셈 교대 규칙을 찾아라!', options: oC.options, answer: oC.answer, tip: '×2, +' + addK + ' 교대 (다음은 +' + addK + ') → ' + ansC };
      } else if (k3 === 3) {
        // 계차가 등비 (×2씩 커지는 차)
        var u0 = rint(2, 45), g0 = rint(2, 9), sq3 = [], cur3 = u0;
        for (var m3 = 0; m3 < 5; m3++) { sq3.push(cur3); cur3 += g0 * Math.pow(2, m3); }
        var oA3 = makeNumOptions(cur3, [cur3 - g0, cur3 + g0, cur3 - 4, cur3 + 8]);
        return { genre: 'puzzle', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: sq3.join(', ') + ', ?', sub: '계차가 2배씩 커지는 수열!', options: oA3.options, answer: oA3.answer, tip: '계차 2배 증가 → ' + cur3 };
      } else if (k3 === 4) {
        // 배수 포함·배제 개수 (1~N 중 p 또는 q의 배수 개수)
        var N = rint(25, 180);
        var pM = pick([2, 3, 4]), qM = pM === 2 ? pick([3, 5, 7]) : (pM === 3 ? pick([4, 5, 7]) : pick([5, 7]));
        var lcm = pM * qM;
        var cnt = Math.floor(N / pM) + Math.floor(N / qM) - Math.floor(N / lcm);
        var oM = makeNumOptions(cnt, [cnt + 1, cnt - 1, cnt + Math.floor(N / lcm), cnt + 2]);
        return { genre: 'puzzle', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: '1부터 ' + N + '까지 자연수 중 ' + pM + ' 또는 ' + qM + '의 배수는 몇 개?', sub: '공배수 중복을 빼라!', options: oM.options, answer: oM.answer, tip: '포함·배제 원리 → ' + cnt + '개' };
      } else {
        var it3 = pick(LOGIC.hard);
        var cor3 = it3.opts[0], ord3 = shuffle(it3.opts);
        return { genre: 'puzzle', genreLabel: '🧠 고난도 추론', type: 'choice', prompt: it3.q, sub: '논리 함정을 피해라!', options: ord3, answer: ord3.indexOf(cor3), tip: it3.tip };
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
      { q: '‘눈 위에 서리가 덮이듯 어려운 일이 겹침’을 뜻하는 사자성어는?', opts: ['설상가상', '금상첨화', '전화위복', '새옹지마'], tip: '雪上加霜' }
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
      { q: '‘위험을 ___’ 빈칸에 바른 표기는?', opts: ['무릅쓰다', '무릎쓰다', '무릅스다', '무릎스다'], tip: "'무릅쓰다'가 바른 표기" }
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
      { q: '‘쇠고기를 넣고 얼큰하게 끓인 국’의 바른 표기는?', opts: ['육개장', '육계장', '육게장', '륙개장'], tip: "'육개장'이 바른 표기" }
    ]
  };

  function makeSpelling(diff, used) {
    var pool = SPELLING[diff] || SPELLING.mid;
    var item = pick(pool);
    var guard = 0;
    while (used && used.indexOf(item.q) >= 0 && guard++ < 30) item = pick(pool);
    if (used) used.push(item.q);
    var correct = item.opts[0];
    var order = shuffle(item.opts);
    return {
      genre: 'spelling', genreLabel: '✏️ 어문·맞춤법', type: 'choice',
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
      { q: '태양계에서 가장 뜨거운 행성은?', opts: ['금성', '수성', '화성', '목성'], tip: '두꺼운 CO₂ 온실효과로 금성이 최고온' }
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
      { q: 'HTTP에서 ‘요청한 페이지를 찾을 수 없음’ 상태 코드는?', opts: ['404', '200', '301', '500'], tip: '404 Not Found' }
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
      { q: '수요의 가격탄력성이 비탄력적일 때 가격을 올리면 총수입은?', opts: ['증가한다', '감소한다', '변함없다', '절반이 된다'], tip: '비탄력적 수요: 가격↑ → 총수입↑' }
    ]
  };

  function makeTrivia(diff, used) {
    var pool = TRIVIA[diff] || TRIVIA.mid;
    var item = pick(pool);
    var guard = 0;
    while (used && used.indexOf(item.q) >= 0 && guard++ < 30) item = pick(pool);
    if (used) used.push(item.q);
    var correct = item.opts[0];
    var order = shuffle(item.opts);
    return {
      genre: 'trivia', genreLabel: '🌍 시사·상식', type: 'choice',
      prompt: item.q, sub: '정확한 답을 골라라!',
      options: order, answer: order.indexOf(correct), tip: item.tip
    };
  }

  var GENRES = ['arith', 'puzzle', 'spelling', 'trivia'];

  function makeQuestionRaw(diff, genre, used) {
    diff = DIFF[diff] ? diff : 'mid';
    if (genre === 'arith') return makeArith(diff);
    if (genre === 'puzzle') return makePuzzle(diff, used);
    if (genre === 'spelling') return makeSpelling(diff, used);
    return makeTrivia(diff, used);
  }

  function makeQuestion(diff, genre, used, opts) {
    diff = DIFF[diff] ? diff : 'mid';
    var trackHistory = !(opts && opts.skipHistory);
    var q = null;
    for (var attempt = 0; attempt < 36; attempt++) {
      var cand = makeQuestionRaw(diff, genre, used);
      var dupUsed = used && used.indexOf(cand.prompt) >= 0;
      var dupRecent = trackHistory && recentPrompts.indexOf(cand.prompt) >= 0;
      var sameSub = trackHistory && cand.subType && cand.subType === lastSubType && attempt < 18;
      q = cand;
      if (!dupUsed && !dupRecent && !sameSub) break;
    }
    if (used && q) used.push(q.prompt);
    if (trackHistory && q) {
      recordPrompt(q.prompt);
      lastGenre = q.genre;
      lastSubType = q.subType || (q.genre + ':' + diff);
    }
    return q;
  }

  function makeRound(diff) {
    diff = DIFF[diff] ? diff : 'mid';
    // 직전 라운드 마지막 장르와 같은 장르로 바로 시작하지 않도록 회전
    var order = shuffle(GENRES).slice(0, 3);
    if (lastGenre && order[0] === lastGenre) {
      var swapped = order.shift();
      order.push(swapped);
    }
    var used = [];
    var qs = order.map(function (g) { return makeQuestion(diff, g, used); });
    return { diff: diff, questions: qs };
  }

  return {
    DIFF: DIFF,
    makeRound: makeRound,
    makeQuestion: makeQuestion,
    getRecent: function () { return recentPrompts.slice(); },
    clearRecent: function () { recentPrompts = []; saveRecent(); lastGenre = null; lastSubType = null; },
    pools: {
      spelling: SPELLING.easy.length + SPELLING.mid.length + SPELLING.hard.length,
      trivia: TRIVIA.easy.length + TRIVIA.mid.length + TRIVIA.hard.length,
      logic: LOGIC.easy.length + LOGIC.mid.length + LOGIC.hard.length
    },
    _raw: { SPELLING: SPELLING, TRIVIA: TRIVIA, LOGIC: LOGIC }
  };
})();
