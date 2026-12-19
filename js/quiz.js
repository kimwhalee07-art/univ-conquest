/* =========================================================
   대학점령 문제당 10초 · 3문제 엔진 (UI 포함)
   - 난이도 1회 선택(상 30 / 중 20 / 하 10점)
   - 3·2·1 카운트다운(3초) → 문제당 10초 타이머 · 3문제
   - 보기 선택 또는 시간 초과 시 피드백 표시 후 [다음 문제]/[결과 보기] 클릭으로 이동
   - 장르 혼합(암산·수열/논리·어문·상식)
   ========================================================= */
window.UnivQuiz = (function () {
  'use strict';

  var BANK = window.QuizBank;
  var DIFF = BANK.DIFF;
  var timers = [];
  var raf = null;
  var alive = false;

  function clearTimers() {
    timers.forEach(function (t) { clearTimeout(t); });
    timers = [];
    if (raf) { cancelAnimationFrame(raf); raf = null; }
  }
  function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }

  function abort() {
    alive = false;
    clearTimers();
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function renderDiff(container, opts) {
    var left = opts.roundsLeft();
    var unlimited = !isFinite(left);
    var lead;
    if (unlimited) {
      lead = opts.loggedIn()
        ? '지금은 <b>판수 제한 없이 무제한 테스트 중</b> · 난이도를 고르면 바로 시작!'
        : '지금은 <b>판수 제한 없이 무제한 테스트 중</b> · 로그인하면 점수가 지도에 반영!';
    } else if (opts.loggedIn()) {
      lead = '오늘 남은 판 <b>' + left + '판</b> · 난이도를 고르면 바로 시작!';
    } else {
      lead = '비로그인 체험 <b>' + left + '/3판</b> 남음 · 로그인하면 점수가 지도에 반영!';
    }
    container.innerHTML =
      '<p class="diff-lead">' + lead + '</p>' +
      '<div class="diff-grid">' +
      '<button type="button" class="diff-card hard" data-diff="hard">' +
      '<span class="dc-ico">🔥</span><span class="dc-name">상</span><span class="dc-pt">30점</span>' +
      '<span class="dc-desc">한 문제<br>맞힐 때마다</span></button>' +
      '<button type="button" class="diff-card mid" data-diff="mid">' +
      '<span class="dc-ico">⚡</span><span class="dc-name">중</span><span class="dc-pt">20점</span>' +
      '<span class="dc-desc">한 문제<br>맞힐 때마다</span></button>' +
      '<button type="button" class="diff-card easy" data-diff="easy">' +
      '<span class="dc-ico">🌱</span><span class="dc-name">하</span><span class="dc-pt">10점</span>' +
      '<span class="dc-desc">한 문제<br>맞힐 때마다</span></button>' +
      '</div>' +
      '<div class="quiz-note">⚔️ [난이도 선택] → 3·2·1 카운트다운 → <b>문제당 10초 · 3문제</b>!<br>' +
      '암산 · 수열/논리 · 어문 규정 · 심화 상식이 섞여 나와요.<br>정답 확인 후 [다음 문제]를 누르면 다음 10초가 시작됩니다.</div>';

    container.querySelectorAll('.diff-card').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!alive) return;
        beginRound(container, opts, btn.dataset.diff);
      });
    });
  }

  function beginRound(container, opts, diffKey) {
    var res = opts.onStartRound();
    if (!res.ok) { opts.onBlocked(res.reason); return; }
    clearTimers();
    var round = BANK.makeRound(diffKey);
    var n = 3;
    function countTick() {
      if (!alive) return;
      if (n > 0) {
        container.innerHTML =
          '<div class="countdown-wrap">' +
          '<div class="countdown-label">' + DIFF[diffKey].icon + ' ' + DIFF[diffKey].name + ' 난이도 · 3문제</div>' +
          '<div class="countdown-num" id="cdNum">' + n + '</div>' +
          '<div class="countdown-label">문제당 10초 타이머 · 준비하세요!</div>' +
          '</div>';
        n--;
        later(countTick, 1000);
      } else {
        startQuestions(container, opts, round);
      }
    }
    countTick();
  }

  function startQuestions(container, opts, round) {
    var diff = DIFF[round.diff];
    var QUESTION_MS = 10000;
    var qi = 0;
    var answers = [];
    var locked = false;
    var finished = false;
    var deadline = 0;

    function stopRaf() {
      if (raf) { cancelAnimationFrame(raf); raf = null; }
    }

    function frame() {
      if (locked || finished || !alive) return;
      var left = deadline - performance.now();
      var fill = document.getElementById('qTimerFill');
      var num = document.getElementById('qTimerNum');
      if (fill) {
        var pct = Math.max(0, Math.min(100, left / QUESTION_MS * 100));
        fill.style.width = pct + '%';
        fill.classList.toggle('warn', left < 3500);
      }
      if (num) num.textContent = Math.max(0, left / 1000).toFixed(1);
      if (left <= 0) { onTimeout(); return; }
      raf = requestAnimationFrame(frame);
    }

    function progressHtml() {
      var h = '';
      for (var i = 0; i < 3; i++) {
        h += '<i class="' + (i < qi ? 'done' : (i === qi ? 'now' : '')) + '"></i>';
      }
      return h;
    }

    function showNextBtn() {
      var wrap = document.getElementById('quizNextWrap');
      if (!wrap) return;
      var label = qi < 2 ? '다음 문제 →' : '결과 보기 →';
      wrap.innerHTML = '<button type="button" class="pbtn primary quiz-next-btn" id="quizNextBtn">' + label + '</button>';
      var nextBtn = document.getElementById('quizNextBtn');
      if (nextBtn) {
        nextBtn.addEventListener('click', function () {
          if (finished || !alive) return;
          qi++;
          if (qi >= 3) finish();
          else renderQuestion();
        });
      }
    }

    function renderQuestion() {
      stopRaf();
      var q = round.questions[qi];
      locked = false;
      var body = '';
      if (q.type === 'stroop') {
        body =
          '<div class="quiz-q">' +
          '<div class="quiz-q-text small">' + q.prompt + '</div>' +
          '<div class="stroop-word" style="color:' + q.wordHex + '">' + esc(q.word) + '</div>' +
          '<div class="quiz-q-sub">' + esc(q.sub) + '</div>' +
          '</div>' +
          '<div class="quiz-options">' +
          q.options.map(function (o, i) {
            return '<button type="button" class="opt-btn" data-idx="' + i + '">' +
              '<span class="swatch" style="background:' + o.hex + '"></span>' + esc(o.label) + '</button>';
          }).join('') +
          '</div>';
      } else if (q.type === 'grid') {
        body =
          '<div class="quiz-q">' +
          '<div class="quiz-q-text">' + q.prompt + '</div>' +
          '<div class="quiz-q-sub">' + esc(q.sub) + '</div>' +
          '</div>' +
          '<div class="odd-grid">' +
          q.cells.map(function (c, i) {
            return '<button type="button" class="odd-cell" data-idx="' + i + '">' + esc(c) + '</button>';
          }).join('') +
          '</div>';
      } else {
        var big = q.big ? '<div class="stroop-word" style="color:var(--cyan)">' + q.big + '</div>' : '';
        var optsCls = 'quiz-options' + (q.two ? ' one-col' : '');
        body =
          '<div class="quiz-q">' +
          '<div class="quiz-q-text' + (q.prompt.length > 16 ? ' small' : '') + '">' + q.prompt + '</div>' +
          big +
          '<div class="quiz-q-sub">' + esc(q.sub || '') + '</div>' +
          '</div>' +
          '<div class="' + optsCls + '">' +
          q.options.map(function (o, i) {
            return '<button type="button" class="opt-btn" data-idx="' + i + '">' + esc(o) + '</button>';
          }).join('') +
          '</div>';
      }

      container.innerHTML =
        '<div class="quiz-top">' +
        '<div class="quiz-progress">' + progressHtml() + '</div>' +
        '<div class="quiz-genre">' + q.genreLabel + ' · ' + diff.icon + ' ' + diff.name + '</div>' +
        '</div>' +
        '<div class="quiz-time-row">' +
        '<div class="quiz-timer-track"><div class="quiz-timer-fill" id="qTimerFill"></div></div>' +
        '<div class="quiz-timer-num" id="qTimerNum">10.0</div>' +
        '</div>' +
        body +
        '<div class="quiz-feedback" id="quizFeedback"></div>' +
        '<div class="quiz-next-wrap" id="quizNextWrap"></div>';

      container.querySelectorAll('.opt-btn, .odd-cell').forEach(function (btn) {
        btn.addEventListener('click', function () { answer(parseInt(btn.dataset.idx, 10), btn); });
      });

      // 문제가 화면에 뜨는 순간부터 새 10초 타이머 시작
      deadline = performance.now() + QUESTION_MS;
      raf = requestAnimationFrame(frame);
    }

    function onTimeout() {
      if (locked || finished || !alive) return;
      locked = true;
      stopRaf();
      var q = round.questions[qi];
      answers.push({ q: q, correct: false, chosen: -1, timeout: true });
      var nodes = container.querySelectorAll('.opt-btn, .odd-cell');
      nodes.forEach(function (n) {
        var ni = parseInt(n.dataset.idx, 10);
        if (ni === q.answer) n.classList.add('correct');
        else n.classList.add('dim');
        n.disabled = true;
      });
      var fb = document.getElementById('quizFeedback');
      if (fb) {
        fb.textContent = '⏰ 시간 초과! ' + (q.tip || ('정답은 ' + q.options[q.answer]));
        fb.className = 'quiz-feedback no';
      }
      showNextBtn();
    }

    function answer(idx, btn) {
      if (locked || finished || !alive) return;
      locked = true;
      stopRaf();
      var q = round.questions[qi];
      var ok = idx === q.answer;
      answers.push({ q: q, correct: ok, chosen: idx });
      var nodes = container.querySelectorAll('.opt-btn, .odd-cell');
      nodes.forEach(function (n) {
        var ni = parseInt(n.dataset.idx, 10);
        if (ni === q.answer) n.classList.add('correct');
        else if (n === btn) n.classList.add('wrong');
        else n.classList.add('dim');
        n.disabled = true;
      });
      var fb = document.getElementById('quizFeedback');
      if (fb) {
        fb.textContent = ok
          ? ('⭕ 정답! +' + diff.points + 'P' + (q.tip ? ' · ' + q.tip : ''))
          : ('❌ 땡! ' + (q.tip || ('정답은 ' + q.options[q.answer])));
        fb.className = 'quiz-feedback ' + (ok ? 'ok' : 'no');
      }
      showNextBtn();
    }

    function finish() {
      if (finished) return;
      finished = true;
      clearTimers();
      while (answers.length < 3) {
        answers.push({ q: round.questions[answers.length], correct: false, chosen: -1, timeout: true });
      }
      var correct = answers.filter(function (a) { return a.correct; }).length;
      var points = correct * diff.points;
      var res = opts.onComplete(points, correct, diff);
      renderResult(container, opts, round, answers, points, correct, res);
    }

    renderQuestion();
  }

  function renderResult(container, opts, round, answers, points, correct, res) {
    var diff = DIFF[round.diff];
    var dots = answers.map(function (a) {
      return '<div class="rd ' + (a.correct ? 'ok' : 'no') + '" title="' + esc(a.q.tip || '') + '">' + (a.correct ? '⭕' : '❌') + '</div>';
    }).join('');
    var tips = answers.map(function (a, i) {
      return (a.correct ? '⭕' : '❌') + ' ' + (i + 1) + '번 ' + (a.q.tip || '');
    }).join(' &nbsp;·&nbsp; ');

    var msg = '';
    var actions = '';
    var loggedIn = opts.loggedIn();
    if (!loggedIn) {
      msg = '비로그인 체험 점수는 아직 지도에 반영되지 않아요.<br>' +
        '<b>' + points + 'P</b>를 저장하고 공격에 쓰려면 카카오 로그인!';
      msg += '<br><span style="color:var(--cyan)">누적 체험 점수: ' + res.pending + 'P</span>';
      var left = opts.roundsLeft();
      if (!isFinite(left)) {
        actions += '<button type="button" class="pbtn green" data-qact="again">한 판 더 풀기</button>';
      } else if (left > 0) {
        actions += '<button type="button" class="pbtn green" data-qact="again">한 판 더 (체험 ' + left + '판 남음)</button>';
      }
      actions += '<button type="button" class="pbtn gold" data-qact="login">카카오 로그인하고 점수 반영</button>';
      actions += '<button type="button" class="pbtn ghost" data-qact="close">닫기</button>';
    } else {
      if (res.applied > 0) {
        msg = '<b>+' + res.applied + 'P</b>가 보유 포인트에 반영됐어요! (보유 ' + res.balance + '/' + res.cap + 'P)';
      } else if (res.overflow > 0) {
        msg = '보유 상한(' + res.cap + 'P)에 가득 찼어요.<br>포인트를 써서 보유량을 줄이면 다음 판부터 다시 채울 수 있어요!';
      } else {
        msg = '보유 상한(' + res.cap + 'P)에 도달했어요.';
      }
      if (res.overflow > 0 && res.applied > 0) {
        msg += '<br><span style="color:var(--orange)">보유 상한 초과 ' + res.overflow + 'P는 반영되지 않았어요.</span>';
      }
      var left2 = opts.roundsLeft();
      actions += '<button type="button" class="pbtn primary" data-qact="attack">지도에서 공격하기</button>';
      if (!isFinite(left2)) {
        actions += '<button type="button" class="pbtn green" data-qact="again">한 판 더 풀기</button>';
      } else if (left2 > 0) {
        actions += '<button type="button" class="pbtn green" data-qact="again">또 풀기 (' + left2 + '판 남음)</button>';
      }
      actions += '<button type="button" class="pbtn ghost" data-qact="close">닫기</button>';
    }

    container.innerHTML =
      '<div class="result-wrap">' +
      '<div class="result-label">' + diff.icon + ' ' + diff.name + ' 난이도 · 3문제 중 <b>' + correct + '개 정답</b></div>' +
      '<div class="result-score">+' + points + 'P</div>' +
      '<div class="result-dots">' + dots + '</div>' +
      '<div class="quiz-note" style="margin-top:0; color:var(--muted)">' + tips + '</div>' +
      '<p class="result-msg">' + msg + '</p>' +
      '<div class="result-actions">' + actions + '</div>' +
      '<div class="ad-slot ad-slot-quiz" id="adSlotQuizResult" data-ad-slot="quizResult"></div>' +
      '</div>';

    if (window.UnivAds && typeof window.UnivAds.mount === 'function') {
      window.UnivAds.mount(document.getElementById('adSlotQuizResult'), 'quizResult');
    }

    container.querySelectorAll('[data-qact]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var act = btn.dataset.qact;
        if (act === 'again') renderDiff(container, opts);
        else if (act === 'login') opts.onRequestLogin(points);
        else if (act === 'attack') opts.onGoAttack();
        else if (act === 'close') opts.onClose();
      });
    });
  }

  function render(container, opts) {
    abort();
    alive = true;
    renderDiff(container, opts);
  }

  return { render: render, abort: abort };
})();
