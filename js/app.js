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
    mapBox: $('mapBox'), mapFrame: $('mapFrame'), seoulMap: $('seoulMap'), mapOverlay: $('mapOverlay'), mapFx: $('mapFx'),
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
  var pathEls = {};
  var labelEls = {};

  /* =========================================================
     지도 (SVG) 구성
     ========================================================= */
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function buildMap() {
    G.ZONES.forEach(function (z) {
      var p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', z.path);
      p.setAttribute('class', 'zone');
      p.setAttribute('fill', '#27324e');
      p.dataset.zone = z.id;
      var title = document.createElementNS(SVG_NS, 'title');
      title.textContent = z.name + ' · ' + z.gu;
      p.appendChild(title);
      p.addEventListener('click', function () { openZonePanel(z.id); });
      els.seoulMap.appendChild(p);
      pathEls[z.id] = p;

      // 라벨: 본진 배지가 없는 빈 구역 또는 외자치구 1개교 구역만 표시 (혼잡 방지)
      var guZoneCount = (G.GU_ZONES[z.gu] || []).length;
      var showLabel = z.hqs.length === 0 || (guZoneCount === 1 && z.area >= 700);
      if (showLabel) {
        var t = document.createElementNS(SVG_NS, 'text');
        t.setAttribute('x', z.center[0]);
        t.setAttribute('y', z.center[1] + (z.hqs.length ? 22 : 5));
        t.setAttribute('class', 'zone-label' + (z.area < 700 ? ' tiny' : ''));
        t.textContent = z.gu;
        els.seoulMap.appendChild(t);
        labelEls[z.id] = t;
      }
    });
  }

  function pctX(x) { return (x / MAP.width * 100) + '%'; }
  function pctY(y) { return (y / MAP.height * 100) + '%'; }

  function badgeSpan(schoolId, extraClass) {
    var s = G.SCHOOLS[schoolId];
    return '<span class="badge ' + (extraClass || '') + '" style="background:' + s.color + '">' + s.short + '</span>';
  }

  function makeHqPin(hid) {
    var hq = G.HQS[hid];
    var h = state.hqs[hid];
    var owner = G.SCHOOLS[h.owner];
    var stolen = h.owner !== h.originalOwner;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hq-pin' + (stolen ? ' stolen' : '') + (ui.focusHq === hid ? ' selected' : '');
    btn.style.left = pctX(hq.pos[0]);
    btn.style.top = pctY(hq.pos[1]);
    btn.style.background = owner.color;
    btn.dataset.zone = hq.zoneId;
    btn.dataset.hq = hid;
    btn.title = hq.name + ' · ' + owner.name + (stolen ? '가 점령 중 (원래 주인 ' + G.SCHOOLS[h.originalOwner].name + ')' : '') + ' · 구역을 눌러 전선 상세 보기';
    btn.innerHTML = '<span>' + owner.short + '</span>';
    return btn;
  }

  function makeBattleCluster(z) {
    var st = state.zones[z.id];
    var attackers = G.gaugeList('land', z.id);
    var focusHq = null;
    if (!attackers.length) {
      // 땅 공격은 없고 본진만 교전 중이면 그 본진의 게이지를 표시
      var best = [];
      z.hqs.forEach(function (hid) {
        var list = G.gaugeList('hq', hid);
        if (list.length && (!best.length || list[0].value > best[0].value)) { best = list; focusHq = hid; }
      });
      attackers = best;
    } else if (z.hqs.length) {
      // 교전 중인 본진이 있으면 클릭 시 그 본진으로 포커스
      z.hqs.forEach(function (hid) {
        if (!focusHq && G.gaugeList('hq', hid).length) focusHq = hid;
      });
    }
    var ownerId = st.owner || (z.hqs.length ? state.hqs[z.hqs[0]].owner : null);
    var ownerS = ownerId ? G.SCHOOLS[ownerId] : null;
    var anyShield = G.isShielded(st.shieldUntil) || z.hqs.some(function (hid) { return G.isShielded(state.hqs[hid].shieldUntil); });

    var wrap = document.createElement('div');
    wrap.className = 'battle-cluster';
    wrap.style.left = pctX(z.center[0]);
    wrap.style.top = pctY(z.center[1]);
    wrap.dataset.zone = z.id;
    if (focusHq) wrap.dataset.hq = focusHq;
    wrap.title = z.name + ' 교전 중!';

    var rows = attackers.slice(0, 3).map(function (a) {
      var s = G.SCHOOLS[a.schoolId];
      return '<div class="mg-row"><span class="mg-track"><span class="mg-fill" style="width:' + a.pct + '%;background:' + s.color + '"></span></span></div>';
    }).join('');

    wrap.innerHTML =
      '<span class="clash">⚔️</span>' +
      (ownerS ? '<span class="badge cluster-badge" style="background:' + ownerS.color + '">' + ownerS.short + (anyShield ? ' 🛡' : '') + '</span>' : '') +
      '<div class="mini-gauges">' + rows + '</div>';
    return wrap;
  }

  function makeLandBadge(z, ownerId) {
    var s = G.SCHOOLS[ownerId];
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hq-pin land-badge';
    btn.style.left = pctX(z.center[0]);
    btn.style.top = pctY(z.center[1]);
    btn.style.background = s.color;
    btn.dataset.zone = z.id;
    btn.title = z.name + ' · ' + s.name + ' 점령';
    btn.innerHTML = '<span>' + s.short + '</span>';
    return btn;
  }

  function renderMapState() {
    G.ZONES.forEach(function (z) {
      var st = state.zones[z.id];
      var owner = st.owner ? G.SCHOOLS[st.owner] : null;
      var path = pathEls[z.id];
      path.setAttribute('fill', owner ? owner.color : '#27324e');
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
    G.ZONES.forEach(function (z) {
      var st = state.zones[z.id];
      var contested = G.isContestedZone(z.id);
      if (contested) {
        overlay.appendChild(makeBattleCluster(z));
      } else {
        z.hqs.forEach(function (hid) { overlay.appendChild(makeHqPin(hid)); });
        if (z.hqs.length === 0 && st.owner) overlay.appendChild(makeLandBadge(z, st.owner));
      }
    });
  }

  function fitMap() {
    if (window.innerWidth <= 980) {
      els.mapFrame.style.width = '';
      els.mapFrame.style.height = '';
      return;
    }
    var r = els.mapBox.getBoundingClientRect();
    var availW = Math.max(200, r.width - 4);
    var availH = Math.max(200, r.height - 6);
    var ratio = MAP.width / MAP.height;
    var w = Math.min(availW, availH * ratio);
    var h = w / ratio;
    els.mapFrame.style.width = Math.floor(w) + 'px';
    els.mapFrame.style.height = Math.floor(h) + 'px';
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
        '<div class="me-top"><div class="me-badge" style="background:' + (sc ? sc.color : '#2a3358') + '">' + (sc ? sc.short : '?') + '</div>' +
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
        '<div class="me-badge" style="background:' + (sc ? sc.color : '#2a3358') + '">' + (sc ? sc.short : '?') + '</div>' +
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
          setTimeout(function () { path.classList.remove('flash'); }, 1900);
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

    // 지도 오버레이 (본진 배지 · 교전 클러스터)
    els.mapOverlay.addEventListener('click', function (e) {
      var el = e.target.closest('[data-zone]');
      if (!el) return;
      openZonePanel(el.dataset.zone, el.dataset.hq || null);
    });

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

    window.addEventListener('resize', function () { fitMap(); });
    window.addEventListener('orientationchange', function () { setTimeout(fitMap, 200); });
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
    bindEvents();
    renderAll();
    fitMap();
    // 웹폰트 로드 후 레이아웃 미세 보정
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitMap);
    setTimeout(fitMap, 300);
    setInterval(tick, 1000);

    // 외부(테스트/디버그) 접근용
    window.UnivApp = {
      openZonePanel: openZonePanel,
      openAuthModal: openAuthModal,
      openQuizModal: openQuizModal,
      openRankPanel: openRankPanel,
      openSpendModal: openSpendModal,
      closeModal: closeModal,
      renderAll: renderAll
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
