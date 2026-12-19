/* =========================================================
   대학점령 문제 은행 (고난도 리뉴얼) — 10초 3문제, 4개 장르 혼합
   - 전 장르 4지선다 기본 · 그럴듯한 함정 오답 선지 구성
   - 하(10P): 기존 중~상 수준 / 중(20P)·상(30P): 대학생도 10초 안에 아슬아슬한 수준
   1) 고난도 암산 (복합 사칙연산 · 나눗셈 결합 · 퍼센트 역산 · 제곱차, 무한 생성)
   2) 수열·논리 함정 (계차·교대·다항 수열 무한 생성 + 고난도 논리·확률 함정)
   3) 극악 한국어 어문 규정 (맞춤법 · 혼동 어휘 · 사이시옷 · 외래어 표기법, 난이도별 4지선다)
   4) 심화 시사·경제·역사·과학 상식 (난이도별 4지선다)
   ========================================================= */
window.QuizBank = (function () {
  'use strict';

  var DIFF = {
    hard: { key: 'hard', name: '상', icon: '🔥', points: 30 },
    mid: { key: 'mid', name: '중', icon: '⚡', points: 20 },
    easy: { key: 'easy', name: '하', icon: '🌱', points: 10 }
  };

  function rint(a, b) { return Math.floor(Math.random() * (b - a + 1)) + a; }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  /* ---------------- 1. 고난도 암산 (4지선다 · 일의 자리 함정 포함) ---------------- */
  function makeNumOptions(ans, traps, suffix) {
    suffix = suffix || '';
    var set = [ans];
    var cand = (traps || []).slice();
    // 끝자리가 같은 ±10, ±20, ±30 함정을 우선 섞어 찍기·일의 자리 소거 방지
    var mag = Math.abs(ans) >= 5000 ? 1000 : (Math.abs(ans) >= 500 ? 10 : 10);
    if (Math.abs(ans) >= 10000) {
      cand.push(ans + 2000, ans - 2000, ans + 5000, ans - 5000, ans + 4000, ans - 4000, ans + 1000, ans - 1000);
    } else if (Math.abs(ans) >= 1000) {
      cand.push(ans + 100, ans - 100, ans + 200, ans - 200, ans + 10, ans - 10, ans + 20, ans - 20);
    } else {
      cand.push(ans + 10, ans - 10, ans + 20, ans - 20, ans + 2, ans - 2, ans + 4, ans - 4, ans + 1, ans - 1, ans + 12, ans - 12);
    }
    cand = shuffle(cand);
    for (var i = 0; i < cand.length && set.length < 4; i++) {
      var v = Math.round(cand[i]);
      if (!isFinite(v) || v < 0 || set.indexOf(v) >= 0) continue;
      set.push(v);
    }
    var step = Math.abs(ans) >= 10000 ? 3000 : mag;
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

  function makeArith(diff) {
    var a, b, c, d, ans, prompt, traps = [], suffix = '';
    if (diff === 'easy') {
      // 하(10P): 기존 중~상 수준 (복합 2단계 연산 · 두 자리 곱셈 · 퍼센트)
      var t = rint(1, 4);
      if (t === 1) {
        a = rint(16, 38); b = rint(6, 9); c = rint(17, 68);
        ans = a * b + c;
        prompt = '(' + a + ' × ' + b + ') + ' + c + ' = ?';
        traps = [a * b - c, (a + 1) * b + c, a * b + c + 10, a * b + c - 10];
      } else if (t === 2) {
        a = rint(13, 24); b = rint(12, 19);
        ans = a * b;
        prompt = a + ' × ' + b + ' = ?';
        traps = [ans + 10, ans - 10, ans + a, ans - b, ans + 20];
      } else if (t === 3) {
        d = rint(6, 12); b = rint(14, 34); c = rint(18, 59);
        a = d * b;
        ans = b + c;
        prompt = a + ' ÷ ' + d + ' + ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, ans + 4];
      } else {
        var p = pick([15, 25, 35, 45, 65]);
        var base = pick([120, 160, 240, 280, 320, 360, 440]);
        ans = Math.round(base * p / 100);
        prompt = fmt(base) + '의 ' + p + '% = ?';
        traps = [ans + 10, ans - 10, Math.round(base * (p + 5) / 100), Math.round(base * (p - 5) / 100)];
      }
    } else if (diff === 'mid') {
      // 중(20P): 큰 수 복합 사칙연산 · 두 자리 나눗셈 결합 · 퍼센트 역산
      var t2 = rint(1, 4);
      if (t2 === 1) {
        a = rint(21, 39); b = rint(13, 19); c = rint(85, 210);
        ans = a * b - c;
        prompt = '(' + a + ' × ' + b + ') − ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 20, ans - 20, a * b - c + 2, a * b - c - 2];
      } else if (t2 === 2) {
        d = rint(11, 18); b = rint(22, 48); c = rint(24, 78);
        a = d * b;
        ans = b + c;
        prompt = fmt(a) + ' ÷ ' + d + ' + ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, ans + 12, ans - 12];
      } else if (t2 === 3) {
        // 퍼센트 역산 (할인 후 가격 -> 원가)
        var disc = pick([20, 25, 30, 40]);
        var unit = (disc === 25) ? 4000 : (disc === 20 ? 5000 : 10000);
        var orig = unit * rint(4, 14);
        var sale = Math.round(orig * (100 - disc) / 100);
        ans = orig;
        suffix = '원';
        prompt = disc + '% 할인 후 ' + fmt(sale) + '원일 때 원가는?';
        traps = [
          Math.round(sale * (100 + disc) / 100), // 대표 함정: 할인가에 +disc%
          orig + 5000, orig - 5000, orig + 4000, orig - 4000, orig + 10000
        ];
      } else {
        a = rint(380, 690); b = rint(14, 24); c = rint(11, 16);
        // 결과가 양수가 되도록 보정
        while (a - b * c < 40) a += 100;
        ans = a - b * c;
        prompt = a + ' − ' + b + ' × ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 20, ans - 20, ans + 4, ans - 4];
      }
    } else {
      // 상(30P): 극악 10초 암산 — 큰 수 복합 · 두 자리 나눗셈 · 까다로운 역산 · 제곱차
      var t3 = rint(1, 4);
      if (t3 === 1) {
        a = rint(27, 49); b = rint(14, 26); c = rint(120, 320);
        while (a * b - c < 80) a += 5;
        ans = a * b - c;
        prompt = '(' + a + ' × ' + b + ') − ' + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 20, ans - 20, ans + 100, ans - 100, ans + 4, ans - 4];
      } else if (t3 === 2) {
        d = rint(13, 24); b = rint(31, 64); c = rint(29, 89);
        a = d * b;
        var minus = Math.random() < 0.4 && b > c + 10;
        ans = minus ? (b - c) : (b + c);
        prompt = fmt(a) + ' ÷ ' + d + (minus ? ' − ' : ' + ') + c + ' = ?';
        traps = [ans + 10, ans - 10, ans + 2, ans - 2, ans + 4, ans - 4, ans + 12];
      } else if (t3 === 3) {
        // 까다로운 퍼센트 역산 (할인 또는 인상 후 원가)
        var inc = Math.random() < 0.4;
        if (inc) {
          var pInc = pick([20, 25, 50]);
          var origI = pick([24000, 32000, 36000, 40000, 48000, 56000, 64000, 72000]);
          var afterI = Math.round(origI * (100 + pInc) / 100);
          ans = origI;
          suffix = '원';
          prompt = pInc + '% 인상 후 ' + fmt(afterI) + '원일 때 원가는?';
          traps = [
            Math.round(afterI * (100 - pInc) / 100), // 대표 함정
            origI + 4000, origI - 4000, origI + 6000, origI - 6000
          ];
        } else {
          var pDec = pick([15, 25, 30, 35]);
          var origD = (pDec === 15 || pDec === 35)
            ? pick([20000, 40000, 60000, 80000])
            : pick([32000, 40000, 48000, 56000, 60000, 72000, 80000]);
          var saleD = Math.round(origD * (100 - pDec) / 100);
          ans = origD;
          suffix = '원';
          prompt = pDec + '% 할인 후 ' + fmt(saleD) + '원일 때 원가는?';
          traps = [
            Math.round(saleD * (100 + pDec) / 100),
            origD + 4000, origD - 4000, origD + 5000, origD - 5000, origD + 8000
          ];
        }
      } else {
        // 제곱차 a² - b² = (a-b)(a+b)
        b = rint(13, 24);
        var gap = rint(4, 11);
        a = b + gap;
        ans = a * a - b * b;
        prompt = a + '² − ' + b + '² = ?';
        traps = [gap * gap, ans + 10, ans - 10, ans + 20, ans - 20, (a + b) * (gap + 1)];
      }
    }
    var o = makeNumOptions(ans, traps, suffix);
    return {
      genre: 'arith', genreLabel: '🧮 고난도 암산', type: 'choice',
      prompt: prompt, sub: '10초 안에 정확히 계산하라!',
      options: o.options, answer: o.answer,
      tip: '정답은 ' + fmt(ans) + suffix
    };
  }

  /* ---------------- 2. 수열·논리 함정 (4지선다 · 난이도별) ---------------- */
  function makeSequence(diff) {
    var seq = [], ans, tip, traps = [];
    if (diff === 'easy') {
      var kind = rint(1, 3);
      if (kind === 1) {
        // 계차수열 (차가 등차)
        var s0 = rint(2, 9), d0 = rint(2, 5), dd = rint(2, 3);
        var cur = s0;
        for (var i = 0; i < 5; i++) { seq.push(cur); cur += d0 + i * dd; }
        ans = cur;
        tip = '계차 +' + d0 + ', +' + (d0 + dd) + '… → ' + ans;
        traps = [ans - dd, ans + dd, ans - 2, ans + 2, ans + 4];
      } else if (kind === 2) {
        // ×2 + k 수열
        var k = rint(1, 3), v = rint(2, 4);
        for (var i2 = 0; i2 < 5; i2++) { seq.push(v); v = v * 2 + k; }
        ans = v;
        tip = '이전 수×2+' + k + ' → ' + ans;
        traps = [ans - k, ans + k, ans - 2, ans + 4, ans - 10];
      } else {
        // 제곱수 ± k
        var n0 = rint(2, 5), off = pick([-2, -1, 1, 2, 3]);
        for (var i3 = 0; i3 < 5; i3++) seq.push((n0 + i3) * (n0 + i3) + off);
        ans = (n0 + 5) * (n0 + 5) + off;
        tip = 'n²' + (off >= 0 ? '+' + off : off) + ' → ' + ans;
        traps = [ans - 2, ans + 2, ans - 4, ans + 4, ans - off];
      }
    } else if (diff === 'mid') {
      var kind2 = rint(1, 3);
      if (kind2 === 1) {
        // 피보나치형 (앞 두 항 합 + k)
        var f1 = rint(2, 5), f2 = rint(3, 7), fk = pick([0, 1, -1]);
        seq = [f1, f2];
        for (var j = 2; j < 6; j++) seq.push(seq[j - 1] + seq[j - 2] + fk);
        ans = seq[5] + seq[4] + fk;
        tip = '앞 두 수 합' + (fk === 0 ? '' : (fk > 0 ? '+' + fk : fk)) + ' → ' + ans;
        traps = [ans + 1, ans - 1, ans + 2, ans - 2, ans + 4];
      } else if (kind2 === 2) {
        // 교대 수열 (홀수항·짝수항 별도 규칙)
        var a0 = rint(3, 9), da = rint(3, 6);
        var b0 = rint(18, 28), db = rint(3, 5);
        seq = [a0, b0, a0 + da, b0 - db, a0 + 2 * da, b0 - 2 * db];
        ans = a0 + 3 * da;
        tip = '홀수 번째 +' + da + '씩 증가 → ' + ans;
        traps = [b0 - 3 * db, ans + da, ans - da, ans + 2, ans - 2];
      } else {
        // ×2 − n 규칙
        var x = rint(5, 9);
        for (var j3 = 1; j3 <= 5; j3++) { seq.push(x); x = x * 2 - j3; }
        ans = x;
        tip = '×2−1, ×2−2, … → ' + ans;
        traps = [ans + 1, ans - 1, ans + 2, ans - 2, ans + 5];
      }
    } else {
      var kind3 = rint(1, 3);
      if (kind3 === 1) {
        // n³ − n 또는 n³ + n
        var s3 = rint(1, 3), sign = pick([-1, 1]);
        for (var m = 0; m < 5; m++) { var n = s3 + m; seq.push(n * n * n + sign * n); }
        var nf = s3 + 5;
        ans = nf * nf * nf + sign * nf;
        tip = 'n³' + (sign > 0 ? '+n' : '−n') + ' → ' + ans;
        traps = [nf * nf * nf, ans + 6, ans - 6, ans + 10, ans - 10];
      } else if (kind3 === 2) {
        // 교대 연산: ×2, +k 반복
        var v3 = rint(2, 5), addK = rint(3, 7);
        seq.push(v3);
        for (var m2 = 0; m2 < 5; m2++) {
          v3 = (m2 % 2 === 0) ? (v3 * 2) : (v3 + addK);
          seq.push(v3);
        }
        ans = v3 * 2;
        tip = '×2, +' + addK + ' 교대 반복 → ' + ans;
        traps = [v3 + addK, ans + addK, ans - addK, ans + 2, ans - 2];
      } else {
        // 계차가 등비 (×2씩 커지는 차)
        var u0 = rint(2, 7), g0 = rint(2, 4);
        var cur3 = u0;
        for (var m3 = 0; m3 < 5; m3++) { seq.push(cur3); cur3 += g0 * Math.pow(2, m3); }
        ans = cur3;
        tip = '계차가 2배씩 증가 → ' + ans;
        traps = [ans - g0, ans + g0, ans - 4, ans + 8, ans - 16];
      }
    }
    var o = makeNumOptions(ans, traps, '');
    return {
      genre: 'puzzle', genreLabel: '🧠 수열·논리 함정', type: 'choice',
      prompt: seq.join(', ') + ', ?', sub: '규칙을 찾아 빈칸의 수를 골라라!',
      options: o.options, answer: o.answer, tip: tip
    };
  }

  var LOGIC = {
    easy: [
      { q: '달리기에서 2등을 추월하면 나는 몇 등일까?', opts: ['2등', '1등', '3등', '4등'], tip: '2등 자리를 차지하므로 2등' },
      { q: '100m 직선 길 한쪽에 10m 간격으로(양 끝 포함) 나무를 심으면?', opts: ['11그루', '10그루', '9그루', '12그루'], tip: '100÷10+1 = 11그루' },
      { q: '연못 수련이 매일 2배로 커져 20일째 가득 찬다면, 절반을 덮는 날은?', opts: ['19일째', '10일째', '15일째', '18일째'], tip: '하루 전인 19일째에 절반' },
      { q: '기계 5대가 5분에 물건 5개를 만들면, 100대가 100개를 만드는 시간은?', opts: ['5분', '100분', '20분', '1분'], tip: '기계 1대당 5분에 1개 → 5분' },
      { q: '방망이와 공 합쳐 11,000원, 방망이가 공보다 10,000원 비싸면 공은?', opts: ['500원', '1,000원', '1,500원', '2,000원'], tip: '500원 + 10,500원 = 11,000원' },
      { q: '양초 10개가 켜져 있는데 3개를 껐다. 마지막에 남는 양초는 몇 개?', opts: ['3개', '7개', '10개', '0개'], tip: '켜진 7개는 다 녹아 없어지고 끈 3개만 남는다' },
      { q: '30을 1/2로 나누고 10을 더하면?', opts: ['70', '25', '40', '65'], tip: '30÷0.5+10 = 60+10 = 70' },
      { q: '1부터 100까지 자연수 중 숫자 9는 총 몇 번 쓰일까?', opts: ['20번', '19번', '10번', '18번'], tip: '일의 자리 10번 + 십의 자리 10번 = 20번' }
    ],
    mid: [
      { q: '시속 60km로 갔다가 시속 40km로 돌아올 때 왕복 평균 속력은?', opts: ['시속 48km', '시속 50km', '시속 45km', '시속 52km'], tip: '조화평균 2×60×40/(60+40)=48' },
      { q: '정가에서 20% 올린 뒤 다시 20% 내리면 원래 정가 대비 변화는?', opts: ['4% 하락', '변동 없음', '2% 하락', '4% 상승'], tip: '1.2×0.8=0.96 → 4% 하락' },
      { q: '3시 30분일 때 시침과 분침이 이루는 작은 각도는?', opts: ['75도', '90도', '60도', '80도'], tip: '|105°−180°| = 75도' },
      { q: '정가 20% 할인 후 쿠폰으로 10% 추가 할인하면 총 할인율은?', opts: ['28%', '30%', '26%', '32%'], tip: '1−0.8×0.9 = 28%' },
      { q: '두 주사위를 동시에 던져 눈의 합이 7이 될 확률은?', opts: ['1/6', '1/7', '1/12', '5/36'], tip: '6/36 = 1/6' },
      { q: 'A는 6시간, B는 3시간 걸리는 일을 함께 하면 몇 시간?', opts: ['2시간', '4.5시간', '1.5시간', '2.5시간'], tip: '1/(1/6+1/3) = 2시간' },
      { q: '연속한 세 자연수의 합이 111일 때 가장 큰 수는?', opts: ['38', '37', '39', '41'], tip: '36+37+38=111 → 38' },
      { q: '정육면체 한 모서리를 2배로 늘리면 부피는 몇 배가 될까?', opts: ['8배', '4배', '6배', '16배'], tip: '2³ = 8배' }
    ],
    hard: [
      { q: '10% 소금물 200g에 물 50g을 더 넣으면 농도는 몇 %?', opts: ['8%', '7.5%', '8.5%', '6%'], tip: '소금 20g ÷ 250g = 8%' },
      { q: '2시 20분일 때 시침과 분침이 이루는 작은 각도는?', opts: ['50도', '60도', '40도', '45도'], tip: '|(60+10)°−120°| = 50도' },
      { q: '3명이 가위바위보를 한 번 해 비길 확률은?', opts: ['1/3', '1/9', '2/9', '1/2'], tip: '(모두 같음 3 + 모두 다름 6)/27 = 1/3' },
      { q: '10명 중 대표 2명을 뽑는 경우의 수는?', opts: ['45가지', '90가지', '20가지', '55가지'], tip: '₁₀C₂ = 10×9/2 = 45' },
      { q: '2¹⁰에서 2⁹을 빼면 얼마일까?', opts: ['512', '2', '256', '1,022'], tip: '1024−512 = 512 (=2⁹)' },
      { q: '1~20 정수 중 2의 배수도 3의 배수도 아닌 수의 개수는?', opts: ['7개', '6개', '8개', '9개'], tip: '1,5,7,11,13,17,19 → 7개' },
      { q: '시속 3km로 등산하고 같은 길을 시속 6km로 하산할 때 평균 속력은?', opts: ['시속 4km', '시속 4.5km', '시속 5km', '시속 3.5km'], tip: '2×3×6/(3+6) = 4km/h' },
      { q: '원가에 25% 이익을 붙여 정가를 매긴 뒤 20% 할인해 팔면 손익은?', opts: ['본전(0%)', '5% 이익', '5% 손해', '4% 손해'], tip: '1.25×0.8 = 1.00 (본전)' }
    ]
  };

  function makePuzzle(diff, used) {
    // 수열 55% / 논리 함정 45%
    if (Math.random() < 0.55) return makeSequence(diff);
    var pool = LOGIC[diff] || LOGIC.mid;
    var item = pick(pool);
    var guard = 0;
    while (used && used.indexOf(item.q) >= 0 && guard++ < 20) item = pick(pool);
    if (used) used.push(item.q);
    var correct = item.opts[0];
    var order = shuffle(item.opts);
    return {
      genre: 'puzzle', genreLabel: '🧠 수열·논리 함정', type: 'choice',
      prompt: item.q, sub: '함정에 속지 말고 정확히 골라라!',
      options: order, answer: order.indexOf(correct), tip: item.tip
    };
  }

  /* ---------------- 3. 극악 한국어 어문 규정 (4지선다 · 난이도별) ---------------- */
  var SPELLING = {
    easy: [
      { q: '잠재된 슬기나 재능을 일깨워 줄 때 쓰는 말은?', opts: ['계발', '개발', '개괄', '계도'], tip: '자기 계발(啓發), 토지 개발(開發)' },
      { q: '안건을 검토해 최종 승인하는 것을 뜻하는 말은?', opts: ['결재', '결제', '결산', '결의'], tip: '서류 승인은 결재(決裁), 대금 지급은 결제(決濟)' },
      { q: '더 높은 단계로 오르기 위해 어떤 행동을 피함은?', opts: ['지양', '지향', '배양', '소양'], tip: '피함은 지양(止揚), 목표로 향함은 지향(志向)' },
      { q: '‘소식을 듣고 ___ 놀랐다.’ 빈칸에 바른 표기는?', opts: ['금세', '금새', '금쇠', '금쇄'], tip: "'금시에'가 줄어 '금세'" },
      { q: '‘___ 참아 줘.’ 빈칸에 바른 표기는?', opts: ['웬만하면', '왠만하면', '왬만하면', '웬만하먄'], tip: "'웬만하면'이 바른 표기" },
      { q: '‘___ 만나서 반가워.’ 빈칸에 바른 표기는?', opts: ['오랜만에', '오랫만에', '오랜먄에', '오랫먄에'], tip: "'오래간만에'의 준말은 '오랜만에'" },
      { q: '‘시험까지 ___ 남았어.’ 빈칸에 바른 표기는?', opts: ['며칠', '몇 일', '몇칠', '며찔'], tip: "'며칠'만 표준 표기" },
      { q: '‘밥 먹고 ___를 했다.’ 빈칸에 바른 표기는?', opts: ['설거지', '설겆이', '설것이', '설거치'], tip: "'설거지'가 바른 표기" },
      { q: '‘라면 ___로 주세요.’ 빈칸에 바른 표기는?', opts: ['곱빼기', '곱배기', '곱백이', '곱빼키'], tip: "'곱빼기'가 바른 표기" },
      { q: "'어떤 자격이나 지위'를 나타내는 조사는?", opts: ['으로서', '으로써', '으로써서', '으로서의'], tip: '자격은 -(으)로서, 수단은 -(으)로써' },
      { q: "'과녁에 화살을 적중시키다'의 바른 표기는?", opts: ['맞히다', '맞추다', '마추다', '마치다'], tip: '정답·과녁 적중은 맞히다' },
      { q: "'우편물을 보내다'의 바른 표기는?", opts: ['부치다', '붙이다', '부티다', '붙히다'], tip: '편지·택배 발송은 부치다' },
      { q: "‘사과 ___가 몇 개니?’ 빈칸에 바른 표기는?", opts: ['개수', '갯수', '개쑤', '갯쑤'], tip: '한자어 사이는 사이시옷 없이 개수' },
      { q: '‘하나하나 ___ 확인했다.’ 빈칸에 바른 표기는?', opts: ['일일이', '일일히', '일일니', '일일끼'], tip: "'일일이'가 바른 표기" },
      { q: '‘___ 약속을 지켜야 한다.’(꼭) 바른 표기는?', opts: ['반드시', '반듯이', '반듯히', '반드이'], tip: "'꼭'의 뜻은 반드시, '바르게'는 반듯이" }
    ],
    mid: [
      { q: '달걀을 부치는 조리기구(frying pan)의 바른 외래어 표기는?', opts: ['프라이팬', '후라이팬', '프라이펜', '후라이펜'], tip: '외래어 표기법: 프라이팬' },
      { q: '카카오로 만든 과자(chocolate)의 바른 외래어 표기는?', opts: ['초콜릿', '초콜렛', '쵸콜릿', '초코렛'], tip: '외래어 표기법: 초콜릿' },
      { q: '장신구(accessory)의 바른 외래어 표기는?', opts: ['액세서리', '악세사리', '악세서리', '액세사리'], tip: '외래어 표기법: 액세서리' },
      { q: '전달하는 말(message)의 바른 외래어 표기는?', opts: ['메시지', '메세지', '매시지', '매세지'], tip: '외래어 표기법: 메시지' },
      { q: '공동 연수회(workshop)의 바른 외래어 표기는?', opts: ['워크숍', '워크샵', '워크샾', '워커숍'], tip: '외래어 표기법: 워크숍' },
      { q: '지도력(leadership)의 바른 외래어 표기는?', opts: ['리더십', '리더쉽', '리더씹', '리터십'], tip: '외래어 표기법: 리더십 (-ship→십)' },
      { q: '야외 숯불구이(barbecue)의 바른 외래어 표기는?', opts: ['바비큐', '바베큐', '바비큐어', '바베큐어'], tip: '외래어 표기법: 바비큐' },
      { q: '수학에서 ‘가장 큰 값’의 바른 한글 맞춤법은?', opts: ['최댓값', '최대값', '최댁값', '최댇값'], tip: '한자어+고유어 합성어: 최댓값' },
      { q: '쇠고기를 넣고 얼큰하게 끓인 국의 바른 표기는?', opts: ['육개장', '육계장', '육게장', '륙개장'], tip: "'육개장'이 바른 표기" },
      { q: '넘어져도 다시 일어나는 인형의 바른 표기는?', opts: ['오뚝이', '오뚜기', '오똑이', '오또기'], tip: "'오뚝이'가 바른 표기" },
      { q: '‘마음이 들떠서 두근거림’의 바른 명사형 표기는?', opts: ['설렘', '설레임', '설램', '설래임'], tip: "기본형 '설레다' → 명사형 '설렘'" },
      { q: '‘너무 엄청나서 기가 막히다’의 바른 표기는?', opts: ['어이없다', '어의없다', '어히없다', '어외없다'], tip: "'어이없다'만 표준어" },
      { q: '‘시험을 ___’ 빈칸에 들어갈 동사의 바른 기본형은?', opts: ['치르다', '치루다', '치르르다', '치루우다'], tip: "'치르다(치러/치렀다)'가 바른 표기" },
      { q: '‘위험을 ___’ 빈칸에 바른 표기는?', opts: ['무릅쓰다', '무릎쓰다', '무릅스다', '무릎스다'], tip: "'무릅쓰다'가 바른 표기" },
      { q: '‘행사의 시작을 알리는 ___’ 빈칸에 바른 표기는?', opts: ['인사말', '인삿말', '인사먈', '인산말'], tip: "'인사말·머리말·예사말'은 사이시옷 X" }
    ],
    hard: [
      { q: '안내 소책자(pamphlet)의 바른 외래어 표기는?', opts: ['팸플릿', '팜플렛', '팸플렛', '팜플릿'], tip: '외래어 표기법: 팸플릿(pamphlet)' },
      { q: '설문조사(enquête)의 바른 외래어 표기는?', opts: ['앙케트', '앙케이트', '앙퀘트', '앙퀘이트'], tip: '외래어 표기법: 앙케트(enquête)' },
      { q: '터무니없는 말(nonsense)의 바른 외래어 표기는?', opts: ['난센스', '넌센스', '넌쎈스', '난쎈스'], tip: '외래어 표기법: 난센스(nonsense)' },
      { q: '연주·공연 목록(repertory)의 바른 외래어 표기는?', opts: ['레퍼토리', '레파토리', '레퍼터리', '레파터리'], tip: '외래어 표기법: 레퍼토리(repertory)' },
      { q: '여러 음식을 차려 놓고 덜어 먹는 식당(buffet)의 바른 표기는?', opts: ['뷔페', '부페', '뷔폐', '부폐'], tip: '외래어 표기법: 뷔페(buffet)' },
      { q: '다음 중 사이시옷을 적는 한자어(예외 6어 중 하나)는?', opts: ['횟수', '개수', '대가', '초점'], tip: '한자어 사이시옷 6어: 곳간·셋방·숫자·찻간·툇간·횟수' },
      { q: '다음 중 사이시옷을 적지 않는 말은?', opts: ['초점', '촛불', '찻잔', '예삿일'], tip: '초점(焦點)은 한자어라 사이시옷 X' },
      { q: '‘다른 것으로 대신함’을 뜻하는 바른 표기는?', opts: ['갈음', '가름', '가늠', '거름'], tip: '대신함은 갈음, 나눔은 가름' },
      { q: '‘보통 있는 흔한 일’의 바른 표기는?', opts: ['예삿일', '예사일', '옛삿일', '예삿닐'], tip: "한자어+고유어 합성어: '예삿일'" },
      { q: '귀밑에서 턱까지 잇따라 난 수염의 바른 표기는?', opts: ['구레나룻', '구렛나루', '구레나루', '구렛나룻'], tip: "'구레나룻'이 바른 표기" },
      { q: '천둥과 번개를 뜻하는 표준어 표기는?', opts: ['우레', '우뢰', '우리', '우래'], tip: "천둥을 뜻하는 표준어는 '우레'" },
      { q: '‘꽤 넓다’의 뜻을 지닌 형용사의 바른 표기는?', opts: ['널따랗다', '넓따랗다', '널다랗다', '넓다랗다'], tip: "된소리 표기: '널따랗다'" },
      { q: '‘일이나 살림이 아주 망가짐’을 뜻하는 말은?', opts: ['결딴', '결단', '절딴', '결탄'], tip: "망가짐은 '결딴(나다)', 결정은 '결단'" },
      { q: '다음 중 ‘율/률’ 표기가 틀린 것은?', opts: ['합격율', '성공률', '백분율', '실패율'], tip: '받침(ㄴ 제외) 뒤는 률 → 합격률' },
      { q: '봄철 해산물(문어과 연체동물)의 바른 표준어 표기는?', opts: ['주꾸미', '쭈꾸미', '주꼬미', '쭈꼬미'], tip: "표준어는 '주꾸미'" },
      { q: '‘한쪽으로 치우치지 않은 상태’의 바른 표기는?', opts: ['어중간하다', '어중깐하다', '어증간하다', '어중간허다'], tip: "'어중간하다'가 바른 표기" },
      { q: '‘고통이나 슬픔이 뼈에 ___’ 빈칸에 바른 표기는?', opts: ['사무치다', '사뭇치다', '사무티다', '사뭇히다'], tip: "'사무치다'가 바른 표기" },
      { q: '‘매우 드물고 신기하다’의 바른 표기는?', opts: ['희한하다', '희안하다', '히한하다', '히안하다'], tip: "한자어 稀罕 → '희한하다'" }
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
      genre: 'spelling', genreLabel: '✏️ 극악 어문 규정', type: 'choice',
      prompt: item.q, sub: '표준어·맞춤법·외래어 표기!',
      options: order, answer: order.indexOf(correct), tip: item.tip
    };
  }

  /* ---------------- 4. 심화 시사·경제·역사·과학 상식 (4지선다 · 난이도별) ---------------- */
  var TRIVIA = {
    easy: [
      { q: '지구 대기에서 가장 큰 비중(약 78%)을 차지하는 기체는?', opts: ['질소', '산소', '아르곤', '이산화탄소'], tip: '질소 약 78%, 산소 약 21%' },
      { q: '스위스의 실질적 수도(연방정부 소재지)는?', opts: ['베른', '취리히', '제네바', '바젤'], tip: '스위스 수도는 베른' },
      { q: '훈민정음이 공식 반포된 해는?', opts: ['1446년', '1443년', '1450년', '1438년'], tip: '1443년 창제, 1446년 반포' },
      { q: '갑오개혁이 단행된 해는?', opts: ['1894년', '1884년', '1897년', '1905년'], tip: '1894년 갑오개혁' },
      { q: '조선의 기본 법전 《경국대전》을 완성·반포한 왕은?', opts: ['성종', '세조', '세종', '태종'], tip: '세조 편찬 시작 → 성종 완성(1485)' },
      { q: '신라가 당나라를 몰아내고 삼국통일을 완성한 해는?', opts: ['676년', '660년', '668년', '681년'], tip: '660 백제, 668 고구려, 676 통일 완성' },
      { q: '한국은행 기준금리를 최종 결정하는 기구는?', opts: ['금융통화위원회', '금융위원회', '금융감독원', '기획재정부'], tip: '한국은행 금융통화위원회' },
      { q: '노벨상 시상 분야에 포함되지 않는 학문은?', opts: ['수학', '경제학', '생리의학', '문학'], tip: '수학은 필즈상·아벨상 (노벨상 X)' },
      { q: '진공에서 빛의 속력은 초속 약 얼마일까?', opts: ['30만 km', '3만 km', '300만 km', '15만 km'], tip: '초속 약 299,792km (약 30만 km)' },
      { q: 'DNA 이중나선에서 아데닌(A)과 상보적으로 결합하는 염기는?', opts: ['티민(T)', '구아닌(G)', '사이토신(C)', '우라실(U)'], tip: 'DNA: A-T, G-C 결합' },
      { q: 'UN 안전보장이사회 상임이사국은 모두 몇 개국?', opts: ['5개국', '7개국', '10개국', '15개국'], tip: '미·영·프·중·러 5개국' },
      { q: '인플레이션이 지속될 때 화폐의 실질 구매력은?', opts: ['하락한다', '상승한다', '변함없다', '2배가 된다'], tip: '물가 상승 → 화폐 실질가치 하락' },
      { q: 'ABO식 혈액형을 발견한 오스트리아 의학자는?', opts: ['란트슈타이너', '파스퇴르', '플레밍', '코흐'], tip: '카를 란트슈타이너(1901)' },
      { q: '호주의 수도는?', opts: ['캔버라', '시드니', '멜버른', '퍼스'], tip: '호주 수도는 캔버라' },
      { q: '튀르키예의 수도는?', opts: ['앙카라', '이스탄불', '이즈미르', '안탈리아'], tip: '튀르키예 수도는 앙카라' },
      { q: '인체에서 인슐린을 분비해 혈당을 조절하는 기관은?', opts: ['이자(췌장)', '간', '콩팥', '지라'], tip: '이자(췌장) 랑게르한스섬 베타세포' }
    ],
    mid: [
      { q: '경기 침체와 물가 상승이 동시에 나타나는 현상은?', opts: ['스태그플레이션', '디플레이션', '애그플레이션', '리플레이션'], tip: 'Stagnation + Inflation' },
      { q: '중앙은행이 국채 등을 매입해 시중에 유동성을 푸는 정책은?', opts: ['양적완화(QE)', '긴축정책', '지급준비율 인상', '공개시장매각'], tip: '양적완화(Quantitative Easing)' },
      { q: '기업의 시가총액을 당기순이익으로 나눈 주가 배수는?', opts: ['PER', 'PBR', 'ROE', 'EPS'], tip: 'PER(주가수익비율) = 시가총액÷순이익' },
      { q: '소득 분배의 불평등 정도를 0~1로 나타내는 지표는?', opts: ['지니계수', '엥겔계수', '빅맥지수', '실효세율'], tip: '지니계수(1에 가까울수록 불평등)' },
      { q: '조선 영조 때 군포 부담을 1필로 줄여준 세제 개혁은?', opts: ['균역법', '대동법', '영정법', '직전법'], tip: '1750년 영조 균역법' },
      { q: '1897년 고종이 환구단에서 선포한 국호는?', opts: ['대한제국', '대조선국', '대한민국', '광무제국'], tip: '1897년 대한제국 선포' },
      { q: '고려 무신정권 최충헌이 설치한 최고 권력 기구는?', opts: ['교정도감', '도병마사', '정방', '중방'], tip: '최충헌=교정도감, 최우=정방' },
      { q: '신라 법흥왕 때 불교 공인의 계기가 된 순교자는?', opts: ['이차돈', '원효', '의상', '혜초'], tip: '527년 이차돈의 순교' },
      { q: '원자번호 79번, 원소기호 Au인 금속은?', opts: ['금', '은', '백금', '수은'], tip: 'Au(Aurum) = 금, Ag = 은' },
      { q: '절대영도(0 K)를 섭씨온도로 나타내면 약 몇 도?', opts: ['-273.15℃', '-173.15℃', '-373.15℃', '-273.15℉'], tip: '0 K = -273.15℃' },
      { q: '멀어지는 은하의 빛이 긴 파장으로 치우치는 우주 팽창 증거는?', opts: ['적색편이', '청색편이', '회절현상', '편광현상'], tip: '허블 법칙과 적색편이' },
      { q: '국제통화기금(IMF) 본부가 있는 도시는?', opts: ['워싱턴 D.C.', '뉴욕', '제네바', '런던'], tip: 'IMF·세계은행 본부는 워싱턴 D.C.' },
      { q: '유럽연합(EU) 집행위원회 본부가 위치한 도시는?', opts: ['브뤼셀', '프랑크푸르트', '제네바', '파리'], tip: 'EU 본부는 벨기에 브뤼셀' },
      { q: '수요의 가격탄력성이 비탄력적일 때 가격을 올리면 총수입은?', opts: ['증가한다', '감소한다', '변함없다', '절반이 된다'], tip: '비탄력적 수요: 가격↑ → 총수입↑' },
      { q: '가계 소비지출 중 식료품비가 차지하는 비율을 뜻하는 지표는?', opts: ['엥겔계수', '지니계수', '슈바베지수', '소비자물가지수'], tip: '엥겔계수(식료품비÷총소비지출)' },
      { q: '지구의 자전 때문에 북반구에서 운동 방향이 오른쪽으로 휘는 힘은?', opts: ['코리올리 힘(전향력)', '원심력', '만유인력', '로런츠 힘'], tip: '지구 자전에 의한 전향력(코리올리 힘)' }
    ],
    hard: [
      { q: '이미 지출해 회수할 수 없어 합리적 선택에서 배제해야 할 비용은?', opts: ['매몰비용', '한계비용', '기회비용', '거래비용'], tip: '매몰비용(Sunk Cost)' },
      { q: '시가총액을 순자산(자본총계)으로 나눈 투자 지표는?', opts: ['PBR', 'PER', 'ROE', 'ROA'], tip: 'PBR(주가순자산비율) = 시가총액÷순자산' },
      { q: '정보 비대칭으로 거래 전 시장에 저품질 상품만 남는 현상은?', opts: ['역선택', '도덕적 해이', '무임승차', '구축효과'], tip: '거래 전=역선택(레몬 시장), 거래 후=도덕적 해이' },
      { q: '물가상승률과 실업률 사이의 반비례 관계를 나타낸 곡선은?', opts: ['필립스 곡선', '로렌츠 곡선', '래퍼 곡선', '쿠즈네츠 곡선'], tip: '필립스 곡선(인플레이션↔실업률)' },
      { q: '세율과 조세수입의 역U자 관계를 설명하는 경제학 곡선은?', opts: ['래퍼 곡선', '필립스 곡선', '로렌츠 곡선', '엥겔 곡선'], tip: '래퍼 곡선(Laffer Curve)' },
      { q: '정부 재정지출 확대가 금리를 올려 민간투자를 위축시키는 현상은?', opts: ['구축효과', '승수효과', '낙수효과', '베블런 효과'], tip: '구축효과(Crowding-out Effect)' },
      { q: '1944년 미 달러를 기축통화로 정한 국제 통화 체제는?', opts: ['브레턴우즈 체제', '킹스턴 체제', '플라자 합의', '스미소니언 협정'], tip: '1944년 브레턴우즈 체제(금 1온스=35달러)' },
      { q: '1985년 G5가 달러 약세·엔화 강세에 합의한 국제 합의는?', opts: ['플라자 합의', '루브르 합의', '브레턴우즈 협정', '마스트리흐트 조약'], tip: '1985년 뉴욕 플라자 합의' },
      { q: '조선 시대 왕명의 출납을 담당했던 국왕 직속 비서 기관은?', opts: ['승정원', '사헌부', '사간원', '홍문관'], tip: '승정원(도승지 등 6승지)' },
      { q: '고려 숙종 때 만든 고액 화폐 ‘은병’의 별칭은?', opts: ['활구', '건원중보', '해동통보', '상평통보'], tip: '은병 = 활구(闊口)' },
      { q: '1919년 김원봉이 만주 길림에서 조직한 항일 비밀결사는?', opts: ['의열단', '한인애국단', '신민회', '대한광복회'], tip: '1919.11 김원봉 의열단' },
      { q: '1907년 헤이그 특사 파견을 구실로 일제가 강제 체결한 조약은?', opts: ['한일신협약(정미7조약)', '을사늑약', '한일의정서', '기유각서'], tip: '1907년 정미7조약(차관정치·군대해산)' },
      { q: '열역학 제2법칙에서 고립계의 무질서도를 나타내는 물리량은?', opts: ['엔트로피', '엔탈피', '내부에너지', '일함수'], tip: '엔트로피(Entropy) 증가의 법칙' },
      { q: '자기선속의 시간 변화가 유도기전력을 만든다는 전자기학 법칙은?', opts: ['패러데이 법칙', '쿨롱 법칙', '옴의 법칙', '가우스 법칙'], tip: '패러데이 전자기 유도 법칙' },
      { q: '진핵세포에서 세포호흡으로 ATP를 주로 합성하는 소기관은?', opts: ['미토콘드리아', '리보솜', '골지체', '리소좀'], tip: '미토콘드리아(세포의 발전소)' },
      { q: '아인슈타인이 1921년 노벨 물리학상을 수상한 직접적 업적은?', opts: ['광전효과 규명', '일반상대성 이론', '특수상대성 이론', '브라운 운동'], tip: '광전효과 법칙 발견으로 노벨상 수상' },
      { q: '물질 1몰(mol)에 들어 있는 입자 수(아보가드로 수)는 약 얼마?', opts: ['6.02×10²³', '6.02×10²²', '3.01×10²³', '6.63×10⁻³⁴'], tip: '아보가드로 수 ≈ 6.02×10²³' },
      { q: '혈액 응고 인자 합성에 필수적인 지용성 비타민은?', opts: ['비타민 K', '비타민 A', '비타민 D', '비타민 B12'], tip: '비타민 K(혈액 응고 필수)' }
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
      genre: 'trivia', genreLabel: '🌍 심화 상식', type: 'choice',
      prompt: item.q, sub: '정확한 답을 골라라!',
      options: order, answer: order.indexOf(correct), tip: item.tip
    };
  }

  var GENRES = ['arith', 'puzzle', 'spelling', 'trivia'];

  function makeQuestion(diff, genre, used) {
    diff = DIFF[diff] ? diff : 'mid';
    if (genre === 'arith') return makeArith(diff);
    if (genre === 'puzzle') return makePuzzle(diff, used);
    if (genre === 'spelling') return makeSpelling(diff, used);
    return makeTrivia(diff, used);
  }

  // 3문제 라운드: 장르를 섞어 서로 다른 3개 장르 출제
  function makeRound(diff) {
    diff = DIFF[diff] ? diff : 'mid';
    var order = shuffle(GENRES).slice(0, 3);
    var used = [];
    var qs = order.map(function (g) { return makeQuestion(diff, g, used); });
    return { diff: diff, questions: qs };
  }

  return {
    DIFF: DIFF,
    makeRound: makeRound,
    makeQuestion: makeQuestion,
    pools: {
      spelling: SPELLING.easy.length + SPELLING.mid.length + SPELLING.hard.length,
      trivia: TRIVIA.easy.length + TRIVIA.mid.length + TRIVIA.hard.length,
      logic: LOGIC.easy.length + LOGIC.mid.length + LOGIC.hard.length
    },
    _raw: { SPELLING: SPELLING, TRIVIA: TRIVIA, LOGIC: LOGIC }
  };
})();
