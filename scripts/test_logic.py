#!/usr/bin/env python3
"""대학점령 게임 로직 자동 검증 (Playwright page.evaluate)"""
import sys, json
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/index.html"

JS = r"""
async () => {
  const out = [];
  const ok = (name, cond, extra) => out.push({ name, pass: !!cond, extra: extra === undefined ? '' : extra });
  const G = window.UnivGame;
  const A = window.UnivAuth;

  // 0) 리셋
  G.resetDemo();
  let s = G.getState();

  // 1) 시드 상태 (45구역 복구 · 35개 대학 본진 · 8개 구역 교전)
  ok('seed zones=45', G.ZONES.length === 45, G.ZONES.length);
  ok('seed unis=35', G.SCHOOL_LIST.length === 35, G.SCHOOL_LIST.length);
  ok('seed contested=8', G.ZONES.filter(z => G.isContestedZone(z.id)).length === 8, G.ZONES.filter(z => G.isContestedZone(z.id)).length);
  ok('landTarget empty=100', G.landTarget('gangnam') === 100, G.landTarget('gangnam'));
  ok('landTarget owned=200', G.landTarget('gwanak') === 200, G.landTarget('gwanak'));
  ok('hq target enemy=2000', G.hqTargetFor(s.hqs['hq-korea'], 'yonsei') === 2000);
  ok('hq target recapture=300', G.hqTargetFor(s.hqs['hq-sungshin'], 'sungshin') === 300);
  ok('hq target non-original=2000 on stolen', G.hqTargetFor(s.hqs['hq-sungshin'], 'yonsei') === 2000);
  ok('hq hp seed 2000-top', G.hqHp(s.hqs['hq-korea']) === 1380, G.hqHp(s.hqs['hq-korea']));
  ok('shield active seed', G.zoneShieldLeft('mapo-sogang') > 0, Math.round(G.zoneShieldLeft('mapo-sogang')/60000) + 'min');

  // 2) 무제한 판수 기본값(ROUND_LIMIT_ENABLED=false) → 4판 이상 연속 가능, 토글(true) 시 3/3/5 제한 복원
  ok('round limit default disabled (unlimited)', G.RULES.ROUND_LIMIT_ENABLED === false && !G.isRoundLimited() && G.roundsLeft() === Infinity);
  ok('unlimited trial 1', G.startRound().ok);
  ok('trial complete', G.completeRound(30).pending === 30);
  ok('unlimited trial 2', G.startRound().ok); G.completeRound(30);
  ok('unlimited trial 3', G.startRound().ok); G.completeRound(30);
  ok('unlimited trial 4+ allowed', G.startRound().ok && G.startRound().ok, G.getState().user.anonTrialUsed);
  G.RULES.ROUND_LIMIT_ENABLED = true;
  ok('toggle ON blocks trial after 3', G.startRound().reason === 'trial_exhausted');
  G.RULES.ROUND_LIMIT_ENABLED = false;
  ok('pending 90', G.getState().user.pendingPoints === 90, G.getState().user.pendingPoints);
  let login = G.loginKakao({ nickname: '테스터' });
  ok('login applies pending', login.applied === 90 && G.getState().user.balance === 90, login);
  ok('roundsLeft unlimited after login', G.roundsLeft() === Infinity, String(G.roundsLeft()));
  ok('cap unverified=300', G.dailyCap() === 300, G.dailyCap());

  // 3) 미인증 카카오: 보유(지갑) 상한 300P + 무제한 모드 4판 이상 가능 + 토글 ON 시 3판 제한
  ok('unverified round1', G.startRound().ok);
  let c1 = G.completeRound(220);
  ok('balance cap 300 → applies 210 (90+210=300), overflow 10', c1.applied === 210 && c1.overflow === 10 && G.getState().user.balance === 300, c1);
  ok('unverified round2', G.startRound().ok);
  let c2 = G.completeRound(90);
  ok('balance 300 full → applies 0 overflow 90', c2.applied === 0 && c2.overflow === 90, c2);
  // 보유(지갑) 상한 방식: 포인트를 써서 잔액이 줄면 그만큼 다시 받을 수 있다
  G.getState().user.balance = 150; G.persist();
  let c2b = G.completeRound(90);
  ok('wallet cap refills after spend (150+90=240)', c2b.applied === 90 && c2b.overflow === 0 && G.getState().user.balance === 240, c2b);
  let c2c = G.completeRound(100);
  ok('wallet cap clamps to 300 (240+100→300, overflow 40)', c2c.applied === 60 && c2c.overflow === 40 && G.getState().user.balance === 300, c2c);
  ok('unverified round3', G.startRound().ok); G.completeRound(30);
  ok('unverified round4 allowed when unlimited', G.startRound().ok);
  G.RULES.ROUND_LIMIT_ENABLED = true;
  ok('toggle ON blocks daily after 3', G.startRound().reason === 'daily_exhausted');
  G.RULES.ROUND_LIMIT_ENABLED = false;

  // 4) 학교 메일 도메인 매칭
  ok('domain yonsei', A.matchSchool('x@yonsei.ac.kr').schoolId === 'yonsei');
  ok('domain skku.edu', A.matchSchool('x@skku.edu').schoolId === 'skku');
  ok('domain dongguk.edu', A.matchSchool('x@dongguk.edu').schoolId === 'dongguk');
  ok('domain snu.ac.kr', A.matchSchool('x@snu.ac.kr').schoolId === 'snu');
  ok('domain wildcard ac.kr', A.matchSchool('x@abc.ac.kr').valid === true && A.matchSchool('x@abc.ac.kr').schoolId === null);
  ok('domain sub yonsei', A.matchSchool('x@mail.yonsei.ac.kr').schoolId === 'yonsei');
  ok('domain gmail invalid', A.matchSchool('x@gmail.com').valid === false);
  ok('domain naver invalid', A.matchSchool('x@naver.com').valid === false);

  // 인증 플로우
  let bad = await G.sendSchoolCode('x@gmail.com');
  ok('send gmail rejected', bad.ok === false, bad.error);
  let sent = await G.sendSchoolCode('20261234@yonsei.ac.kr');
  ok('send code test mode', sent.ok && /^\d{6}$/.test(sent.testCode), sent.testCode);
  let wrong = await G.verifySchoolCode('20261234@yonsei.ac.kr', '000000');
  ok('wrong code rejected', wrong.ok === false, wrong.error);
  let good = await G.verifySchoolCode('20261234@yonsei.ac.kr', sent.testCode);
  ok('verify ok', good.ok === true, good.match);
  s = G.getState();
  ok('verified boosts (cap 400)', s.user.verified && G.roundLimit() === 5 && G.dailyCap() === 400 && s.user.mySchool === 'yonsei', [G.roundLimit(), G.dailyCap(), s.user.mySchool]);
  s.user.balance = 300; G.persist();
  let vc1 = G.completeRound(150);
  ok('verified wallet cap 400 (300+150→400, overflow 50)', vc1.applied === 100 && vc1.overflow === 50 && G.getState().user.balance === 400, vc1);
  s = G.getState(); s.user.balance = 250; G.persist();
  let vc2 = G.completeRound(100);
  ok('verified wallet cap refills after spend (250+100=350)', vc2.applied === 100 && G.getState().user.balance === 350, vc2);
  ok('gifticon ticket granted', s.user.gifticonTickets === 1, s.user.gifticonTickets);
  let gift = G.enterGifticon();
  ok('gifticon enter', gift.ok && G.getState().user.gifticonTickets === 0);
  ok('gifticon second blocked', G.enterGifticon().ok === false);

  // 5) 공격: 빈 땅 100P → 점령 (+1, 보호막 2h, 게이지 초기화)
  s = G.getState();
  s.user.balance = 1000;
  const rpBefore = s.schools.yonsei.rankPoints;
  let a1 = G.attack({ type: 'land', id: 'gangnam' }, 60);
  ok('attack partial 60/100', a1.ok && !a1.captured && a1.gauge === 60 && G.getState().user.balance === 940, a1);
  let a2 = G.attack({ type: 'land', id: 'gangnam' }, 40);
  ok('attack capture empty +1', a2.ok && a2.captured && G.getState().zones.gangnam.owner === 'yonsei' && G.getState().schools.yonsei.rankPoints === rpBefore + 1, a2.capture);
  ok('capture resets gauges & sets 2h shield', Object.keys(G.getState().zones.gangnam.gauges).length === 0 && G.zoneShieldLeft('gangnam') > 119 * 60 * 1000 && G.zoneShieldLeft('gangnam') <= 120 * 60 * 1000);
  let a4 = G.attack({ type: 'land', id: 'gangnam' }, 10);
  ok('own land blocked', a4.ok === false && /우리 학교 땅/.test(a4.message), a4.message);
  G.getState().user.mySchool = 'korea';
  let a3 = G.attack({ type: 'land', id: 'gangnam' }, 10);
  ok('shield blocks other school attack', a3.ok === false && /보호막/.test(a3.message), a3.message);

  // 6) 소유된 일반 땅 뺏기 + 점령 필요 포인트 1.5배(일의 자리 버림) 누적 검증: 100→200→300→450→670→1000
  s = G.getState();
  s.schools.yonsei.rankPoints = 17; s.user.mySchool = 'yonsei'; s.user.balance = 500;
  let b0 = G.attack({ type: 'land', id: 'gwangjin-konkuk' }, 150);
  ok('steal partial 150/200 (독립 게이지 · 잔액 즉시 차감)', b0.ok && !b0.captured && b0.gauge === 150 && G.getState().user.balance === 350 && G.getState().zones['gwangjin-konkuk'].owner === 'konkuk', b0);
  let b1 = G.attack({ type: 'land', id: 'gwangjin-konkuk' }, 50);
  ok('steal owned land +3 & next target 300', b1.ok && b1.captured && G.getState().zones['gwangjin-konkuk'].owner === 'yonsei' && G.getState().schools.yonsei.rankPoints === 20 && G.landTarget('gwangjin-konkuk') === 300, { target: G.landTarget('gwangjin-konkuk'), cap: b1.capture });
  ok('other gauge reset on capture', Object.keys(G.getState().zones['gwangjin-konkuk'].gauges).length === 0);

  // 6b) 100 → 200 → 300 → 450 → 670 → 1000 연쇄 점령 산식 전수 검증
  const seqTargets = [G.landTarget('songpa')]; // 빈 땅 100
  const attackers = ['yonsei', 'korea', 'snu', 'skku', 'cau'];
  for (let idx = 0; idx < attackers.length; idx++) {
    const need = G.landTarget('songpa');
    G.getState().zones['songpa'].shieldUntil = null;
    G.getState().user.mySchool = attackers[idx];
    G.getState().user.balance = need + 50;
    const r = G.attack({ type: 'land', id: 'songpa' }, need);
    if (!r.ok || !r.captured || G.getState().user.balance !== 50) break;
    seqTargets.push(G.landTarget('songpa'));
  }
  ok('land target 1.5x floor10 progression 100->200->300->450->670->1000',
     JSON.stringify(seqTargets) === JSON.stringify([100, 200, 300, 450, 670, 1000]), seqTargets);

  // 6c) 보유 포인트 일부/전액/부족 차감 & localStorage 즉시 반영 검증
  s = G.getState();
  s.zones['gangdong'].owner = null; s.zones['gangdong'].gauges = {}; s.zones['gangdong'].shieldUntil = null; s.zones['gangdong'].target = 100;
  s.user.mySchool = 'yonsei'; s.user.balance = 100;
  const pPart = G.attack({ type: 'land', id: 'gangdong' }, 30);
  const persistedAfter30 = JSON.parse(localStorage.getItem('univ_conquest_state_v6')).user.balance;
  ok('partial attack 30P deducts balance 100->70 & persists', pPart.ok && s.user.balance === 70 && persistedAfter30 === 70 && s.zones['gangdong'].gauges.yonsei === 30, { bal: s.user.balance, persisted: persistedAfter30 });
  const pOver = G.attack({ type: 'land', id: 'gangdong' }, 80);
  ok('insufficient balance (80 > 70) blocked with no deduction', !pOver.ok && s.user.balance === 70, pOver.message);
  const pAll = G.attack({ type: 'land', id: 'gangdong' }, 70);
  ok('full spend remaining 70P -> balance 0 & captures', pAll.ok && pAll.captured && s.user.balance === 0 && G.landTarget('gangdong') === 200, { bal: s.user.balance, target: G.landTarget('gangdong') });
  const pZero = G.attack({ type: 'land', id: 'seocho-catholic' }, 10);
  ok('zero balance blocked', !pZero.ok && s.user.balance === 0, pZero.message);

  // 7) 본진 점령 2000 (+10 + 전광판) → 재탈환 300 (HP 2000 회복)
  s = G.getState();
  s.user.mySchool = 'yonsei'; s.user.balance = 5000;
  const rpHqBefore = s.schools.yonsei.rankPoints;
  const bbBefore = G.getState().billboard.length;
  let h0 = G.attack({ type: 'hq', id: 'hq-sungshin' }, 1500);
  ok('hq partial 1500/2000', h0.ok && !h0.captured && h0.gauge === 1500 && G.getState().hqs['hq-sungshin'].owner === 'korea', h0);
  let h1 = G.attack({ type: 'hq', id: 'hq-sungshin' }, 500);
  ok('hq steal 2000 +10', h1.ok && h1.captured && G.getState().hqs['hq-sungshin'].owner === 'yonsei' && G.getState().schools.yonsei.rankPoints === rpHqBefore + 10 && G.getState().billboard.length > bbBefore, h1.capture);
  ok('billboard mentions 본진', /본진/.test(G.getState().billboard[0].text), G.getState().billboard[0].text);
  ok('hq stolen gauges reset & shield', Object.keys(G.getState().hqs['hq-sungshin'].gauges).length === 0 && G.hqShieldLeft('hq-sungshin') > 0);
  // 재탈환은 원래 주인(성신여대)만 300
  G.getState().user.mySchool = 'sungshin';
  G.getState().user.balance = 1000;
  G.getState().hqs['hq-sungshin'].shieldUntil = null; // 쿨타임 데모용 해제
  ok('recapture target 300', G.hqTargetFor(G.getState().hqs['hq-sungshin'], 'sungshin') === 300);
  let rc0 = G.attack({ type: 'hq', id: 'hq-sungshin' }, 200);
  ok('recapture partial 200/300', rc0.ok && !rc0.captured && rc0.target === 300 && rc0.gauge === 200, rc0);
  let rc = G.attack({ type: 'hq', id: 'hq-sungshin' }, 100);
  ok('recapture restores owner & HP 2000 +5', rc.ok && rc.captured && G.getState().hqs['hq-sungshin'].owner === 'sungshin' && G.hqHp(G.getState().hqs['hq-sungshin']) === 2000 && G.getState().schools.sungshin.rankPoints === 7, rc.capture);

  // 8) 방어: 신촌·연세권 (고려 140, 서강 60) → 연세가 100 방어 → 1위 고려 40
  G.getState().user.mySchool = 'yonsei';
  G.getState().user.balance = 500;
  let d1 = G.defend({ type: 'land', id: 'seodaemun-yonsei' }, 100);
  let gd1 = JSON.parse(JSON.stringify(G.getState().zones['seodaemun-yonsei'].gauges));
  ok('defend top attacker -100', d1.ok && gd1.korea === 40 && gd1.sogang === 60, gd1);
  let d2 = G.defend({ type: 'land', id: 'seodaemun-yonsei' }, 80); // 이제 1위 서강 60 → 0, 남은 20은 고려 40 → 20
  let gd2 = JSON.parse(JSON.stringify(G.getState().zones['seodaemun-yonsei'].gauges));
  ok('defend carries to next attacker (1위 우선)', d2.ok && gd2.korea === 20 && gd2.sogang === undefined, gd2);
  let d3 = G.defend({ type: 'land', id: 'gwanak' }, 10); // 주인 아님 (서울대 땅)
  ok('non-owner defend blocked', d3.ok === false && /주인 학교만/.test(d3.message), d3.message);
  let d4 = G.defend({ type: 'hq', id: 'hq-korea' }, 50); // 주인 아님
  ok('non-owner hq defend blocked', d4.ok === false, d4.message);

  // 9) 랭킹 보드
  const rk = G.ranking();
  ok('ranking sorted desc', rk[0].rankPoints >= rk[1].rankPoints && rk.length === 35, rk.slice(0, 3).map(r => r.name + ':' + r.rankPoints));

  // 10) 전 구역 점령 → 72시간 카운트다운, 종료 시 시즌 리셋
  s = G.getState();
  Object.keys(s.zones).forEach(zid => { if (zid !== 'gangnam') { s.zones[zid].owner = 'korea'; s.zones[zid].shieldUntil = null; } });
  s.zones.gangnam.owner = null; s.zones.gangnam.gauges = {}; s.zones.gangnam.shieldUntil = null; s.zones.gangnam.target = 100;
  s.user.mySchool = 'yonsei'; s.user.balance = 200;
  let fin = G.attack({ type: 'land', id: 'gangnam' }, 100);
  ok('all captured -> dominion 72h', fin.ok && fin.captured && G.getState().season.dominionAt && G.getState().season.endsAt - G.getState().season.dominionAt === 72 * 3600 * 1000, G.getState().season);
  G.getState().season.endsAt = Date.now() - 10;
  let t = G.seasonTick();
  ok('season reset restores zones & targets to 100', t === true && G.getState().season.id === 2 && Object.values(G.getState().zones).every(z => z.owner === null && z.target === 100) && G.getState().hqs['hq-sungshin'].owner === 'sungshin');

  // 11) 문제 은행: 하<중<상 4지선다 · 각 단계별 고유 문제 2,000개 이상 검증
  const pools = window.QuizBank.pools;
  ok('pools spelling>=60 trivia>=60 logic>=30', pools.spelling >= 60 && pools.trivia >= 60 && pools.logic >= 30, pools);
  let allQ = { ok: true, kinds: new Set(), types: new Set(), unique: {} };
  for (const d of ['easy', 'mid', 'hard']) {
    const seen = new Set();
    for (let i = 0; i < 12000; i++) {
      const g = ['arith', 'puzzle', 'spelling', 'trivia'][i % 4];
      const q = window.QuizBank.makeQuestion(d, g, []);
      if (i < 60) { allQ.kinds.add(q.genre); allQ.types.add(q.type); }
      if (!q.options || q.options.length !== 4 || new Set(q.options).size !== 4 || q.options[q.answer] === undefined) allQ.ok = false;
      seen.add(q.prompt);
    }
    allQ.unique[d] = seen.size;
  }
  ok('quiz unique >= 2000 per tier (easy/mid/hard)', allQ.ok && allQ.unique.easy >= 2000 && allQ.unique.mid >= 2000 && allQ.unique.hard >= 2000, allQ.unique);

  // 11b) 교대 수열(×2, +k) 정답 검산 + 최근 출제 이력(60개) localStorage 유지 + 연속 중복 방지
  window.QuizBank.clearRecent();
  let altChecked = 0, altBad = 0;
  for (let i = 0; i < 400; i++) {
    const q = window.QuizBank.makeQuestion('hard', 'puzzle', []);
    if (q.tip && /×2, \+\d+ 교대/.test(q.tip)) {
      altChecked++;
      const m = q.prompt.match(/(\d+(?:,\s*\d+)+),\s*\?/);
      const km = q.tip.match(/\+(\d+)\s*교대/);
      if (m && km) {
        const nums = m[1].split(',').map(x => Number(x.trim()));
        const addK = Number(km[1]);
        const expected = nums[nums.length - 1] + addK;
        if (Number(q.options[q.answer]) !== expected) altBad++;
      }
    }
  }
  ok('alternating sequence (x2, +k) math 100% accurate', altChecked > 0 && altBad === 0, { checked: altChecked, bad: altBad });
  window.QuizBank.clearRecent();
  const rA = window.QuizBank.makeRound('mid');
  const rB = window.QuizBank.makeRound('mid');
  const prompts6 = [...rA.questions, ...rB.questions].map(q => q.prompt);
  const recentSaved = JSON.parse(localStorage.getItem('univ_conquest_recent_q_v1') || '[]');
  ok('recent quiz history persisted & no duplicate across 2 rounds', new Set(prompts6).size === 6 && recentSaved.length >= 6, { unique: new Set(prompts6).size, saved: recentSaved.length });

  // 11b-2) 난이도별 200라운드(600문제) 연속 추출 시 최근 50문제 이내 동일 prompt 재출제 0건(min_gap > 50)
  const gapReport = {};
  let gapAllOk = true;
  for (const tier of ['easy', 'mid', 'hard']) {
    window.QuizBank.clearRecent();
    const lastIdx = new Map();
    let minGap = Infinity, within50 = 0, within60 = 0;
    const seen = new Set();
    for (let r = 0; r < 200; r++) {
      const rd = window.QuizBank.makeRound(tier);
      for (const q of rd.questions) {
        const idx = r * 3 + rd.questions.indexOf(q);
        if (lastIdx.has(q.prompt)) {
          const g = idx - lastIdx.get(q.prompt);
          if (g < minGap) minGap = g;
          if (g <= 50) within50++;
          if (g <= 60) within60++;
        }
        lastIdx.set(q.prompt, idx);
        seen.add(q.prompt);
      }
    }
    gapReport[tier] = { unique: seen.size, minGap: minGap === Infinity ? 999 : minGap, within50, within60 };
    if (within50 > 0 || minGap <= 50) gapAllOk = false;
  }
  ok('200 rounds per tier: 0 repeats within 50 questions (min_gap > 50)', gapAllOk, gapReport);

  // 11c) localStorage v4/v5 -> v6 마이그레이션(진행상황 보존) 검증
  localStorage.removeItem('univ_conquest_state_v6');
  localStorage.removeItem('univ_conquest_state_v5');
  localStorage.setItem('univ_conquest_state_v4', JSON.stringify({
    version: 4,
    user: { kakao: true, nickname: '마이그유저', verified: true, mySchool: 'yonsei', balance: 275, pendingPoints: 0 },
    zones: { gangnam: { owner: 'yonsei', gauges: {}, shieldUntil: null, target: 200 } }
  }));
  G.load();
  const mig4 = G.getState();
  ok('v4->v6 migration preserves user & zones', mig4.user.kakao && mig4.user.nickname === '마이그유저' && mig4.user.balance === 275 && mig4.user.mySchool === 'yonsei' && mig4.zones.gangnam.owner === 'yonsei', { bal: mig4.user.balance, owner: mig4.zones.gangnam.owner });

  localStorage.removeItem('univ_conquest_state_v6');
  localStorage.removeItem('univ_conquest_state_v4');
  localStorage.setItem('univ_conquest_state_v5', JSON.stringify({
    version: 5,
    user: { kakao: true, nickname: '브이5유저', verified: false, mySchool: 'korea', balance: 180, pendingPoints: 20 },
    zones: { seodaemun: { owner: 'korea', gauges: {}, shieldUntil: null, target: 300 } }
  }));
  G.load();
  const mig5 = G.getState();
  ok('v5->v6 migration preserves user & maps gu slug', mig5.user.kakao && mig5.user.balance === 180 && mig5.user.pendingPoints === 20 && mig5.zones['seodaemun-yonsei'].owner === 'korea', { bal: mig5.user.balance, seodaemunOwner: mig5.zones['seodaemun-yonsei'].owner });

  // 12) 데모 초기화
  G.resetDemo();
  ok('reset demo back to seed', G.getState().zones.gangnam.owner === null && G.getState().user.kakao === false);
  return out;
}
"""

with sync_playwright() as p:
    try:
        b = p.chromium.launch()
    except Exception:
        b = p.chromium.launch(channel="chrome")
    ctx = b.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    logs = []
    page.on("pageerror", lambda e: logs.append(str(e)))
    page.goto(URL, wait_until="networkidle")
    page.wait_for_timeout(600)
    page.evaluate("localStorage.clear()")
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(600)
    results = page.evaluate(JS)
    passed = sum(1 for r in results if r["pass"])
    for r in results:
        print(("PASS " if r["pass"] else "FAIL ") + r["name"] + (" | " + json.dumps(r["extra"], ensure_ascii=False) if r["extra"] not in ("", None) else ""))
    print(f"\n{passed}/{len(results)} passed; pageerrors={logs}")
    b.close()
    sys.exit(0 if passed == len(results) and not logs else 1)
