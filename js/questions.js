/* =========================================================
   대학점령 문제 은행 — 10초 3문제, 4개 장르 혼합
   1) 초스피드 암산 (무한 생성)
   2) 순발력 뇌지컬 퍼즐 (스트룹·다른 글자 찾기·화살표 방향, 무한 생성)
   3) 초단문 맞춤법·어휘 (2지선다) 30+
   4) 초단문 상식 퀴즈 (4지선다) 40+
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

  /* ---------------- 1. 초스피드 암산 ---------------- */
  function makeArithOptions(ans, spread) {
    var set = [ans];
    var guard = 0;
    while (set.length < 4 && guard++ < 60) {
      var delta = pick([1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 15, 18, 20, 21, 24, 25, 30, 40]);
      if (Math.random() < 0.5) delta = -delta;
      var v = ans + delta;
      if (v < 0 || set.indexOf(v) >= 0) continue;
      if (spread && Math.abs(v - ans) > spread) continue;
      set.push(v);
    }
    while (set.length < 4) set.push(ans + set.length * 7);
    var opts = shuffle(set);
    return { options: opts.map(fmt), answer: opts.indexOf(ans), answerNum: ans };
  }

  function makeArith(diff) {
    var a, b, c, ans, prompt, spread;
    if (diff === 'easy') {
      var t = rint(1, 4);
      if (t === 1) { a = rint(12, 48); b = rint(11, 39); ans = a + b; prompt = a + ' + ' + b + ' = ?'; spread = 12; }
      else if (t === 2) { a = rint(30, 95); b = rint(11, a - 10); ans = a - b; prompt = a + ' − ' + b + ' = ?'; spread = 12; }
      else if (t === 3) { a = rint(2, 9); b = rint(2, 9); ans = a * b; prompt = a + ' × ' + b + ' = ?'; spread = 14; }
      else { var p = pick([10, 20, 25, 50]); var base = pick([20, 40, 60, 80, 100, 120, 200]); ans = Math.round(base * p / 100); prompt = base + '의 ' + p + '% = ?'; spread = Math.max(6, Math.round(ans * 0.5)); }
    } else if (diff === 'mid') {
      var t2 = rint(1, 4);
      if (t2 === 1) { a = rint(27, 88); b = rint(18, 79); ans = a + b; prompt = a + ' + ' + b + ' = ?'; spread = 12; }
      else if (t2 === 2) { a = rint(120, 480); b = rint(35, 99); ans = a - b; prompt = a + ' − ' + b + ' = ?'; spread = 15; }
      else if (t2 === 3) { a = rint(12, 29); b = rint(3, 9); ans = a * b; prompt = a + ' × ' + b + ' = ?'; spread = 16; }
      else { var p2 = pick([15, 20, 25, 30, 40]); var base2 = pick([60, 80, 120, 150, 160, 200, 240]); ans = Math.round(base2 * p2 / 100); prompt = base2 + '의 ' + p2 + '% = ?'; spread = Math.max(8, Math.round(ans * 0.45)); }
    } else {
      var t3 = rint(1, 5);
      if (t3 === 1) { a = rint(12, 29); b = rint(12, 19); ans = a * b; prompt = a + ' × ' + b + ' = ?'; spread = 24; }
      else if (t3 === 2) { a = rint(13, 39); b = rint(6, 9); c = rint(11, 45); ans = a * b + c; prompt = a + ' × ' + b + ' + ' + c + ' = ?'; spread = 22; }
      else if (t3 === 3) { b = rint(11, 25); c = rint(4, 12); ans = b * c; prompt = ans + ' ÷ ' + b + ' = ?'; spread = 8; }
      else if (t3 === 4) { var p3 = pick([12, 15, 18, 24, 35, 45]); var base3 = pick([120, 150, 180, 200, 240, 250, 320]); ans = Math.round(base3 * p3 / 100); prompt = base3 + '의 ' + p3 + '% = ?'; spread = Math.max(12, Math.round(ans * 0.4)); }
      else { a = rint(101, 189); b = rint(12, 49); ans = a - b * 2; prompt = a + ' − ' + b + ' × 2 = ?'; spread = 18; }
    }
    var o = makeArithOptions(ans, spread);
    return {
      genre: 'arith', genreLabel: '🧮 초스피드 암산', type: 'choice',
      prompt: prompt, sub: '정답을 골라라!', options: o.options, answer: o.answer,
      tip: '정답은 ' + fmt(ans)
    };
  }

  /* ---------------- 2. 순발력 뇌지컬 퍼즐 ---------------- */
  var STROOP_COLORS = [
    { label: '빨강', hex: '#ff4d5e' },
    { label: '파랑', hex: '#3b82f6' },
    { label: '초록', hex: '#22c55e' },
    { label: '노랑', hex: '#ffd23f' }
  ];
  function makeStroop() {
    var wordC = pick(STROOP_COLORS);
    var inkC = pick(STROOP_COLORS);
    if (Math.random() < 0.86) { while (inkC.label === wordC.label) inkC = pick(STROOP_COLORS); }
    var order = shuffle(STROOP_COLORS);
    var answer = order.findIndex(function (c) { return c.label === inkC.label; });
    return {
      genre: 'puzzle', genreLabel: '⚡ 뇌지컬 퍼즐', type: 'stroop',
      prompt: '글자의 <b>색깔</b>은?', sub: '글자 내용에 속지 마라!',
      word: wordC.label, wordHex: wordC.hex,
      options: order.map(function (c) { return { label: c.label, hex: c.hex }; }),
      answer: answer, tip: '글자색은 ' + inkC.label
    };
  }
  var ODD_PAIRS = [
    ['8', 'B'], ['5', 'S'], ['2', 'Z'], ['0', 'O'], ['6', 'G'], ['9', 'g'],
    ['E', 'F'], ['K', 'X'], ['M', 'N'], ['P', 'R'], ['U', 'V'], ['C', 'G'], ['Q', 'O']
  ];
  function makeOdd() {
    var pair = pick(ODD_PAIRS);
    var flip = Math.random() < 0.5;
    var same = flip ? pair[1] : pair[0];
    var odd = flip ? pair[0] : pair[1];
    var idx = rint(0, 8);
    var cells = [];
    for (var i = 0; i < 9; i++) cells.push(i === idx ? odd : same);
    return {
      genre: 'puzzle', genreLabel: '⚡ 뇌지컬 퍼즐', type: 'grid',
      prompt: '다른 것 <b>하나</b>를 찾아라!', sub: '3×3 안에서 1개만 다르다',
      cells: cells, answer: idx, tip: '정답은 ' + odd
    };
  }
  var ARROWS = [
    { ch: '⬆', name: '위' }, { ch: '⬇', name: '아래' }, { ch: '⬅', name: '왼쪽' }, { ch: '➡', name: '오른쪽' }
  ];
  function makeArrow() {
    var target = pick(ARROWS);
    var order = shuffle(ARROWS);
    return {
      genre: 'puzzle', genreLabel: '⚡ 뇌지컬 퍼즐', type: 'choice', big: target.ch,
      prompt: '화살표가 가리키는 방향은?', sub: '빠르게!',
      options: order.map(function (a) { return a.ch; }),
      answer: order.findIndex(function (a) { return a.ch === target.ch; }),
      tip: '정답은 ' + target.name
    };
  }
  function makePuzzle() {
    var t = rint(1, 3);
    if (t === 1) return makeStroop();
    if (t === 2) return makeOdd();
    return makeArrow();
  }

  /* ---------------- 3. 초단문 맞춤법·어휘 (2지선다) ---------------- */
  var SPELLING = [
    { q: '___ 참아 줘.', opts: ['웬만하면', '왠만하면'], ans: 0, tip: "'웬만'이 바른 표현" },
    { q: '이제 가도 ___?', opts: ['돼요', '되요'], ans: 0, tip: "'되어요'의 준말은 '돼요'" },
    { q: '그 소식 듣고 ___ 놀랐다.', opts: ['금세', '금새'], ans: 0, tip: "'금시에'가 줄어 '금세'" },
    { q: '시험까지 ___ 남았어.', opts: ['며칠', '몇 일'], ans: 0, tip: "'며칠'이 바른 표기" },
    { q: '그러면 ___!', opts: ['안 돼', '안 되'], ans: 0, tip: "용언은 '돼'로 적는다" },
    { q: '내가 ___ .', opts: ['도와줄게', '도와줄께'], ans: 0, tip: "'-ㄹ게'로 적는다" },
    { q: '내 ___ 은 반장이다.', opts: ['역할', '역활'], ans: 0, tip: "한자어 '역할(役割)'" },
    { q: '___ 와서 반가워.', opts: ['오랜만에', '오랫만에'], ans: 0, tip: "'오랜만'이 바른 표기" },
    { q: '밥 먹고 ___ 좀 해.', opts: ['설거지', '설겆이'], ans: 0, tip: "'설거지'가 바른 표기" },
    { q: '사과 ___ 가 몇 개니?', opts: ['개수', '갯수'], ans: 0, tip: "한자어 사이는 '개수'" },
    { q: '라면 ___ 로 주세요.', opts: ['곱빼기', '곱배기'], ans: 0, tip: "'곱빼기'가 바른 표기" },
    { q: '___ 그런 말을 했어?', opts: ['왠지', '웬지'], ans: 0, tip: "'왜인지'가 줄어 '왠지'" },
    { q: '난 ___ 아.', opts: ['괜찮아', '괜찬아'], ans: 0, tip: "'괜찮아'가 바른 표기" },
    { q: '그건 네 ___ 야.', opts: ['핑계', '핑게'], ans: 0, tip: "'핑계'가 바른 표기" },
    { q: '___ 일이 생겼어.', opts: ['웬일', '왠일'], ans: 0, tip: "'웬일'이 바른 표기" },
    { q: '손가락으로 ___ .', opts: ['가리키다', '가르키다'], ans: 0, tip: "'가리키다'가 바른 표기" },
    { q: '편지를 ___ .', opts: ['부치다', '붙이다'], ans: 0, tip: "우편물은 '부치다'" },
    { q: '감기가 다 ___ .', opts: ['나았다', '낳았다'], ans: 0, tip: "병이 고쳐지면 '나았다'" },
    { q: '시간을 ___ .', opts: ['재다', '제다'], ans: 0, tip: "시간·몸무게는 '재다'" },
    { q: '신발 끈을 ___ .', opts: ['매다', '메다'], ans: 0, tip: "끈은 '매다'" },
    { q: '손을 ___ .', opts: ['데었다', '대었다'], ans: 0, tip: "불·뜨거움은 '데다'" },
    { q: '하나하나 ___ 확인해.', opts: ['일일이', '일일히'], ans: 0, tip: "'일일이'가 바른 표기" },
    { q: '___ 도착했다.', opts: ['일찍이', '일찌기'], ans: 0, tip: "'일찍이'가 바른 표기" },
    { q: '방이 ___ 정리됐다.', opts: ['깨끗이', '깨끗히'], ans: 0, tip: "'깨끗이'가 바른 표기" },
    { q: '___ 챙겼어.', opts: ['꼼꼼히', '꼼꼼이'], ans: 0, tip: "'꼼꼼히'가 바른 표기" },
    { q: '___ 해야 한다.', opts: ['반드시', '반듯이'], ans: 0, tip: "'반드시'가 바른 표기" },
    { q: '___ 만났다.', opts: ['우연히', '우연이'], ans: 0, tip: "'우연히'가 바른 표기" },
    { q: '기대에 ___ .', opts: ['부응했다', '부흥했다'], ans: 0, tip: "기대에는 '부응'" },
    { q: '그는 ___ 떠났다.', opts: ['함부로', '함부러'], ans: 0, tip: "'함부로'가 바른 표기" },
    { q: '산 ___ 로 넘어갔다.', opts: ['너머', '너무'], ans: 0, tip: "공간의 저쪽은 '너머'" },
    { q: '그녀는 ___ 웃었다.', opts: ['해맑게', '해말게'], ans: 0, tip: "'해맑게'가 바른 표기" },
    { q: '자주 보면 ___ 이 난다.', opts: ['싫증', '실증'], ans: 0, tip: "지겨움은 '싫증'" },
    { q: "'곳간'의 뜻은?", opts: ['물건을 보관하는 창고', '마을 한가운데 우물'], ans: 0, tip: "곳간=창고" },
    { q: "'해거름'의 뜻은?", opts: ['해가 질 무렵', '해가 뜰 무렵'], ans: 0, tip: "해거름=해 질 녘" },
    { q: "'애먼'의 뜻은?", opts: ['엉뚱한', '다정한'], ans: 0, tip: "애먼=엉뚱한" },
    { q: "'소담하다'의 뜻은?", opts: ['넉넉하고 탐스럽다', '야위고 초라하다'], ans: 0, tip: "소담하다=탐스럽다" },
    { q: "'얼핏'의 뜻은?", opts: ['대강 보아', '정확히 보아'], ans: 0, tip: "얼핏=대강" }
  ];
  function makeSpelling(used) {
    var item = pick(SPELLING);
    var guard = 0;
    while (used && used.indexOf(item.q) >= 0 && guard++ < 30) item = pick(SPELLING);
    if (used) used.push(item.q);
    var order = Math.random() < 0.5 ? [0, 1] : [1, 0];
    return {
      genre: 'spelling', genreLabel: '✏️ 맞춤법·어휘', type: 'choice', two: true,
      prompt: item.q, sub: '올바른 표현을 골라라!',
      options: order.map(function (i) { return item.opts[i]; }),
      answer: order.indexOf(item.ans), tip: item.tip
    };
  }

  /* ---------------- 4. 초단문 상식 퀴즈 (4지선다) ---------------- */
  var TRIVIA = [
    { q: '대한민국의 수도는?', opts: ['서울', '부산', '인천', '세종'], tip: '서울' },
    { q: '호주의 수도는?', opts: ['캔버라', '시드니', '멜버른', '브리즈번'], tip: '캔버라' },
    { q: '캐나다의 수도는?', opts: ['오타와', '토론토', '밴쿠버', '몬트리올'], tip: '오타와' },
    { q: '브라질의 수도는?', opts: ['브라질리아', '리우데자네이루', '상파울루', '살바도르'], tip: '브라질리아' },
    { q: '튀르키예의 수도는?', opts: ['앙카라', '이스탄불', '이즈미르', '부르사'], tip: '앙카라' },
    { q: '물의 화학식은?', opts: ['H₂O', 'CO₂', 'O₂', 'H₂O₂'], tip: 'H₂O' },
    { q: '태양계에서 가장 큰 행성은?', opts: ['목성', '토성', '지구', '해왕성'], tip: '목성' },
    { q: '태양계에서 가장 뜨거운 행성은?', opts: ['금성', '수성', '화성', '목성'], tip: '금성' },
    { q: '1년은 약 몇 주일까?', opts: ['52주', '48주', '56주', '60주'], tip: '52주' },
    { q: '대한민국의 국화는?', opts: ['무궁화', '진달래', '개나리', '벚꽃'], tip: '무궁화' },
    { q: '한글을 창제한 왕은?', opts: ['세종대왕', '태조', '정조', '영조'], tip: '세종대왕' },
    { q: '임진왜란은 몇 년에 일어났나?', opts: ['1592년', '1492년', '1692년', '1792년'], tip: '1592년' },
    { q: '3·1 운동이 일어난 해는?', opts: ['1919년', '1909년', '1929년', '1939년'], tip: '1919년' },
    { q: '광복을 맞이한 해는?', opts: ['1945년', '1943년', '1948년', '1950년'], tip: '1945년' },
    { q: '조선이 건국된 해는?', opts: ['1392년', '1292년', '1492년', '1592년'], tip: '1392년' },
    { q: '6·25 전쟁이 일어난 해는?', opts: ['1950년', '1945년', '1948년', '1953년'], tip: '1950년' },
    { q: '가장 작은 소수는?', opts: ['2', '1', '3', '0'], tip: '2' },
    { q: '원주율(π)의 근삿값은?', opts: ['3.14', '2.72', '1.41', '3.41'], tip: '3.14' },
    { q: '가장 가벼운 원소는?', opts: ['수소', '헬륨', '산소', '탄소'], tip: '수소' },
    { q: '인체에서 가장 큰 기관은?', opts: ['피부', '간', '폐', '뇌'], tip: '피부' },
    { q: '세계에서 가장 높은 산은?', opts: ['에베레스트', 'K2', '한라산', '킬리만자로'], tip: '에베레스트' },
    { q: '하계 올림픽은 몇 년마다 열릴까?', opts: ['4년', '2년', '3년', '5년'], tip: '4년' },
    { q: 'FIFA 월드컵은 몇 년마다 열릴까?', opts: ['4년', '2년', '3년', '5년'], tip: '4년' },
    { q: 'UN(국제연합) 본부가 있는 도시는?', opts: ['뉴욕', '제네바', '파리', '런던'], tip: '뉴욕' },
    { q: '대한민국 인구는 약 얼마일까?', opts: ['5,100만 명', '3,200만 명', '7,300만 명', '9,000만 명'], tip: '약 5,100만 명' },
    { q: '서울을 가로지르는 가장 큰 강은?', opts: ['한강', '낙동강', '금강', '영산강'], tip: '한강' },
    { q: '1킬로미터는 몇 미터일까?', opts: ['1,000m', '100m', '10,000m', '500m'], tip: '1,000m' },
    { q: '1시간은 몇 초일까?', opts: ['3,600초', '3,000초', '600초', '60초'], tip: '3,600초' },
    { q: "동사 'go'의 과거형은?", opts: ['went', 'goed', 'gone', 'going'], tip: 'went' },
    { q: '세계에서 면적이 가장 큰 나라는?', opts: ['러시아', '캐나다', '중국', '미국'], tip: '러시아' },
    { q: '인구가 가장 많은 나라는?', opts: ['인도', '중국', '미국', '인도네시아'], tip: '인도(2023년 이후)' },
    { q: '만유인력의 법칙을 밝힌 과학자는?', opts: ['뉴턴', '아인슈타인', '갈릴레오', '케플러'], tip: '뉴턴' },
    { q: '상대성 이론을 발표한 과학자는?', opts: ['아인슈타인', '뉴턴', '보어', '퀴리'], tip: '아인슈타인' },
    { q: '2024년 노벨 문학상을 받은 한국 작가는?', opts: ['한강', '김초엽', '박경리', '황석영'], tip: '한강' },
    { q: '무지개는 몇 가지 색일까?', opts: ['7가지', '5가지', '6가지', '9가지'], tip: '7가지' },
    { q: '31일이 없는 달은?', opts: ['4월', '1월', '7월', '12월'], tip: '4월(30일)' },
    { q: '인구가 가장 많은 대륙은?', opts: ['아시아', '유럽', '아프리카', '북아메리카'], tip: '아시아' },
    { q: '서울특별시의 자치구는 모두 몇 개?', opts: ['25개', '20개', '30개', '15개'], tip: '25개' },
    { q: '1조 원은 몇억 원일까?', opts: ['10,000억 원', '1,000억 원', '100억 원', '100,000억 원'], tip: '10,000억 원' },
    { q: '태양계에서 지구는 몇 번째 행성일까?', opts: ['3번째', '1번째', '5번째', '7번째'], tip: '3번째' },
    { q: '대한민국의 화폐 단위는?', opts: ['원', '엔', '위안', '달러'], tip: '원' },
    { q: '피아노의 건반 수는?', opts: ['88개', '76개', '64개', '92개'], tip: '88개' }
  ];
  function makeTrivia(used) {
    var item = pick(TRIVIA);
    var guard = 0;
    while (used && used.indexOf(item.q) >= 0 && guard++ < 30) item = pick(TRIVIA);
    if (used) used.push(item.q);
    var correct = item.opts[0];
    var order = shuffle(item.opts);
    return {
      genre: 'trivia', genreLabel: '🌍 초단문 상식', type: 'choice',
      prompt: item.q, sub: '정답을 골라라!',
      options: order, answer: order.indexOf(correct), tip: '정답은 ' + item.tip
    };
  }

  var GENRES = ['arith', 'puzzle', 'spelling', 'trivia'];

  function makeQuestion(diff, genre, used) {
    if (genre === 'arith') return makeArith(diff);
    if (genre === 'puzzle') return makePuzzle();
    if (genre === 'spelling') return makeSpelling(used);
    return makeTrivia(used);
  }

  // 3문제 라운드: 장르를 섞어 최소 2개 이상 장르가 나오게 구성
  function makeRound(diff) {
    var order = shuffle(GENRES).slice(0, 3);
    var used = [];
    var qs = order.map(function (g) { return makeQuestion(diff, g, used); });
    return { diff: diff, questions: qs };
  }

  return {
    DIFF: DIFF,
    makeRound: makeRound,
    makeQuestion: makeQuestion,
    pools: { spelling: SPELLING.length, trivia: TRIVIA.length }
  };
})();
