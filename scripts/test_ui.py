#!/usr/bin/env python3
"""대학점령 UI 플로우 자동 검증 — 체험 3판 소진→카카오 로그인 일괄 반영, 모바일 실제 탭"""
import sys, json
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/index.html"
checks = []
def ok(name, cond, extra=""):
    checks.append((name, bool(cond), extra))
    print(("PASS " if cond else "FAIL ") + name + ((" | " + str(extra)) if extra != "" else ""))

FIXED_ROUND = """
(() => {
  const q = (n) => ({ genre: 'arith', genreLabel: '🧮 테스트', type: 'choice', prompt: '1 + 1 = ?', sub: '테스트', options: ['3','2','4','5'], answer: 1, tip: '정답은 2' });
  window.QuizBank.makeRound = (diff) => ({ diff, questions: [q(1), q(2), q(3)] });
})();
"""

def play_round(page, diff, check_manual=False):
    page.wait_for_selector('.diff-card[data-diff="%s"]' % diff, timeout=3000)
    page.click('.diff-card[data-diff="%s"]' % diff)
    page.wait_for_selector('.quiz-q', timeout=7000)
    for i in range(3):
        page.wait_for_selector('.opt-btn, .odd-cell', timeout=4000)
        if check_manual and i == 0:
            page.wait_for_timeout(1200)
            t1_before = float(page.inner_text('#qTimerNum'))
        if check_manual and i == 1:
            t2_start = float(page.inner_text('#qTimerNum'))
            ok("per-question 10s timer resets on Q2", t2_start > t1_before and t2_start >= 9.0, f"q1={t1_before} -> q2={t2_start}")
        page.locator('.opt-btn, .odd-cell').nth(1).click()
        page.wait_for_selector('#quizNextBtn', timeout=2000)
        if check_manual and i == 0:
            nxt_txt = page.inner_text('#quizNextBtn')
            page.wait_for_timeout(650)
            still_waiting = page.locator('#quizNextBtn').count() == 1 and page.locator('.result-score').count() == 0
            ok("no auto-advance after answer; [다음 문제] button waits", still_waiting and "다음 문제" in nxt_txt, nxt_txt)
        if check_manual and i == 2:
            nxt_txt3 = page.inner_text('#quizNextBtn')
            ok("Q3 shows [결과 보기] button", "결과 보기" in nxt_txt3, nxt_txt3)
        page.click('#quizNextBtn')
        page.wait_for_timeout(120)
    page.wait_for_selector('.result-score', timeout=3000)

with sync_playwright() as p:
    try:
        b = p.chromium.launch()
    except Exception:
        b = p.chromium.launch(channel="chrome")
    # ---------- 데스크톱: 비로그인 3판 → 로그인 일괄 반영 ----------
    ctx = b.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.goto(URL, wait_until="networkidle")
    page.evaluate("localStorage.clear()")
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(600)
    page.evaluate(FIXED_ROUND)

    # 0) 비로그인 1번 문제 풀이 직후 새로고침 → 중간 점수(+10P) 유지 + 이어서 풀기(2/3번) → 총 30P(이중적립 0) 검증
    page.click("#quizBtn")
    page.wait_for_timeout(300)
    page.click('.diff-card[data-diff="easy"]')
    page.wait_for_selector('.quiz-q', timeout=7000)
    page.wait_for_selector('.opt-btn, .odd-cell', timeout=4000)
    page.locator('.opt-btn, .odd-cell').nth(1).click()
    page.wait_for_selector('#quizNextBtn', timeout=2000)
    ok("guest Q1 immediately persists +10P before Q2", page.evaluate("UnivGame.getState().user.pendingPoints") == 10)
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(500)
    page.evaluate(FIXED_ROUND)
    ok("guest Q1 +10P survives page reload", page.evaluate("UnivGame.getState().user.pendingPoints") == 10 and "점수 저장 X" not in page.inner_text("#meCard"))
    page.click("#quizBtn")
    page.wait_for_timeout(300)
    ok("resume button shown for unfinished round (2/3)", page.locator("#quizResumeBtn").count() == 1)
    page.click("#quizResumeBtn")
    page.wait_for_selector('.quiz-q', timeout=4000)
    # 2번·3번 문제 마무리
    for _ in range(2):
        page.wait_for_selector('.opt-btn, .odd-cell', timeout=4000)
        page.locator('.opt-btn, .odd-cell').nth(1).click()
        page.wait_for_selector('#quizNextBtn', timeout=2000)
        page.click('#quizNextBtn')
        page.wait_for_timeout(120)
    page.wait_for_selector('.result-score', timeout=3000)
    txt0 = page.inner_text(".result-score")
    ok("resumed round finishes with exact +30P (no double count)", "+30P" in txt0 and page.evaluate("UnivGame.getState().user.pendingPoints") == 30, txt0)
    page.click('[data-qact="close"]')
    page.wait_for_timeout(200)
    # 기존 1~4판 테스트를 위해 데모 초기화
    page.evaluate("UnivGame.resetDemo(); UnivApp.renderAll();")
    page.wait_for_timeout(150)

    # 1판 (문제당 10초 리셋 · 수동 [다음 문제]/[결과 보기] 검증 포함)
    page.click("#quizBtn")
    page.wait_for_timeout(300)
    play_round(page, "easy", check_manual=True)
    txt = page.inner_text(".result-score")
    ok("trial round1 result +30P", "+30P" in txt, txt)
    ok("trial round1 pending 30", page.evaluate("UnivGame.getState().user.pendingPoints") == 30)
    ok("trial round1 has again button", page.locator('[data-qact="again"]').count() == 1)
    page.click('[data-qact="again"]')
    page.wait_for_timeout(250)
    # 2판
    play_round(page, "easy")
    ok("trial round2 pending 60", page.evaluate("UnivGame.getState().user.pendingPoints") == 60)
    page.click('[data-qact="again"]')
    page.wait_for_timeout(250)
    # 3판
    play_round(page, "easy")
    ok("trial round3 pending 90", page.evaluate("UnivGame.getState().user.pendingPoints") == 90)
    ok("unlimited mode: round3 STILL shows [한 판 더 풀기]", page.locator('[data-qact="again"]').count() == 1)
    ok("quiz result ad slot rendered", page.locator('#adSlotQuizResult .ad-slot-box').count() == 1)
    # 4판 연속 가능 검증 (무제한 테스트 모드)
    page.click('[data-qact="again"]')
    page.wait_for_timeout(250)
    play_round(page, "easy")
    ok("unlimited mode: round4 succeeds (pending 120)", page.evaluate("UnivGame.getState().user.pendingPoints") == 120)
    ok("result modal shows accumulated 120P", "120P" in page.inner_text(".result-msg"))
    page.click('[data-qact="login"]')
    page.wait_for_timeout(300)
    ok("login prompt opens auth modal", page.locator("#kakaoTestBtn").count() == 1)
    ok("login prompt says 일괄 반영 in notice", "일괄 반영" in page.inner_text("#modalBody"))
    page.click("#kakaoTestBtn")
    page.wait_for_timeout(500)
    u = page.evaluate("(()=>{const u=UnivGame.getState().user; return {balance:u.balance,pending:u.pendingPoints,kakao:u.kakao,saved:u.daily.saved}})()")
    ok("after kakao login pending applied 120 (cap 300)", u["balance"] == 120 and u["pending"] == 0 and u["kakao"], u)
    # 내 학교 선택
    page.select_option("#schoolSelect", "yonsei")
    page.wait_for_timeout(200)
    ok("school select sets mySchool", page.evaluate("UnivGame.getState().user.mySchool") == "yonsei")
    page.click("#authCloseBtn")
    page.wait_for_timeout(200)
    # 로그인 후 1판(상 난이도 30×3=90) → 120+90=210 (상한 300 이하 전액 반영)
    page.click("#quizBtn")
    page.wait_for_timeout(300)
    play_round(page, "hard")
    txt = page.inner_text(".result-score")
    ok("logged-in hard round +90P", "+90P" in txt, txt)
    u = page.evaluate("(()=>{const u=UnivGame.getState().user; return {balance:u.balance,saved:u.daily.saved,rounds:u.daily.roundsUsed}})()")
    ok("cap 300 applies full 90 -> balance 210", u["balance"] == 210 and u["saved"] == 210 and u["rounds"] == 1, u)
    page.click('[data-qact="close"]')
    page.wait_for_timeout(200)
    # 미인증 상태에서 학교메일 인증 → 5판/400P
    page.click("#profileBtn")
    page.wait_for_timeout(300)
    page.fill("#schoolEmail", "20261234@yonsei.ac.kr")
    page.wait_for_timeout(150)
    hint = page.inner_text("#domainHint")
    ok("email domain auto-match hint", "연세대학교" in hint and "자동 인식" in hint, hint)
    page.click("#sendCodeBtn")
    page.wait_for_timeout(350)
    code = page.inner_text(".test-code b").strip()
    page.fill("#otpInput", code)
    page.click("#verifyCodeBtn")
    page.wait_for_timeout(500)
    u = page.evaluate("(()=>{const u=UnivGame.getState().user; return {verified:u.verified,gift:u.gifticonTickets,limit:UnivGame.roundLimit(),cap:UnivGame.dailyCap()}})()")
    ok("verified unlocks 400P/gifticon", u["verified"] and u["gift"] == 1 and u["limit"] == 5 and u["cap"] == 400, u)
    ok("verified notice shown (400P)", "400P" in page.inner_text("#modalBody"))
    page.click("#gifticonBtn")
    page.wait_for_timeout(300)
    ok("gifticon entered", page.evaluate("UnivGame.getState().user.gifticonTickets") == 0)
    page.click("#authCloseBtn")
    page.wait_for_timeout(200)
    # 실제 공격 UI: 취소 시 차감 없음 → 일부(30P) 투입 → 잔액 180P → 나머지 70P 투입 → 강남구 점령(잔액 110P, 다음 목표 200P)
    page.evaluate("UnivApp.openZonePanel('gangnam')")
    page.wait_for_timeout(300)
    page.locator('#zonePanelBody button[data-act="attack"][data-type="land"]').click()
    page.wait_for_timeout(250)
    page.fill("#spendInput", "30")
    page.click("#modalClose")
    page.wait_for_timeout(200)
    ok("spend modal cancel deducts 0", page.evaluate("UnivGame.getState().user.balance") == 210)
    page.locator('#zonePanelBody button[data-act="attack"][data-type="land"]').click()
    page.wait_for_timeout(250)
    page.fill("#spendInput", "30")
    page.click("#spendConfirm")
    page.wait_for_timeout(450)
    st_part = page.evaluate("(()=>{const s=UnivGame.getState(); return {bal:s.user.balance, g:s.zones.gangnam.gauges.yonsei, owner:s.zones.gangnam.owner}})()")
    ok("UI partial attack 30P deducts balance 210->180", st_part["bal"] == 180 and st_part["g"] == 30 and st_part["owner"] is None, st_part)
    page.locator('#zonePanelBody button[data-act="attack"][data-type="land"]').click()
    page.wait_for_timeout(250)
    page.fill("#spendInput", "70")
    page.wait_for_timeout(150)
    pv = page.inner_text("#spendPreview")
    ok("spend preview shows capture", "점령!" in pv, pv)
    page.click("#spendConfirm")
    page.wait_for_timeout(600)
    st = page.evaluate("(()=>{const s=UnivGame.getState(); return {owner:s.zones.gangnam.owner, bal:s.user.balance, target:UnivGame.landTarget('gangnam'), shield:UnivGame.zoneShieldLeft('gangnam')>0}})()")
    ok("UI attack captures gangnam & next target=200", st["owner"] == "yonsei" and st["bal"] == 110 and st["target"] == 200 and st["shield"], st)
    ok("capture toast/billboard visible", page.locator(".capture-pop").count() >= 1 or page.locator(".toast").count() >= 1)
    # 새로고침 후 진행상황(보유 포인트·점령·학교) 유지 확인
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(500)
    st_re = page.evaluate("(()=>{const s=UnivGame.getState(); return {owner:s.zones.gangnam.owner, bal:s.user.balance, my:s.user.mySchool}})()")
    ok("reload preserves balance & captured zone", st_re["owner"] == "yonsei" and st_re["bal"] == 110 and st_re["my"] == "yonsei", st_re)
    # 대학 이름 ON/OFF 토글 & 새로고침 유지 확인 (데스크톱)
    ok("desktop uniToggleBtn default ON", page.inner_text("#uniToggleBtn").endswith("ON") and page.evaluate("UnivApp.getShowUniNames() === true"))
    page.click("#uniToggleBtn")
    page.wait_for_timeout(200)
    ok("desktop uniToggleBtn OFF hides badge bands", page.inner_text("#uniToggleBtn").endswith("OFF") and page.evaluate("['bandN','bandS','bandW','bandE'].every(id => document.getElementById(id).style.display === 'none')"))
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(450)
    ok("desktop uniToggleBtn OFF persists after reload", page.evaluate("UnivApp.getShowUniNames() === false") and page.inner_text("#uniToggleBtn").endswith("OFF"))
    page.click("#uniToggleBtn")
    page.wait_for_timeout(200)
    ok("desktop console errors 0", len(errs) == 0, errs[:3])
    ctx.close()

    # ---------- 모바일: 실제 탭으로 구역/퀴즈 열기 ----------
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    errs2 = []
    page.on("pageerror", lambda e: errs2.append(str(e)))
    page.on("console", lambda m: errs2.append(m.text) if m.type == "error" else None)
    page.goto(URL, wait_until="networkidle")
    page.evaluate("localStorage.clear()")
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(700)
    # 지도 SVG 경로 실제 탭 → 2단계 관악구 지도 크게 펼치기 → 칸 탭 → 하단 시트 열기
    path = page.locator('path[data-zone="gwanak"]')
    box = path.bounding_box()
    page.touchscreen.tap(box["x"] + box["width"] * 0.55, box["y"] + box["height"] * 0.55)
    page.wait_for_timeout(450)
    ok("mobile tap unfolds gu focus view", page.evaluate("document.getElementById('guFocusView').classList.contains('open')"), page.inner_text("#guFocusTitle"))
    page.locator('#guFocusSvg path.gu-sub-zone[data-zone="gwanak"]').tap()
    page.wait_for_timeout(450)
    ok("mobile tap on unfolded zone opens sheet", page.evaluate("document.getElementById('zonePanel').classList.contains('open')"), page.inner_text("#zonePanelTitle"))
    page.evaluate("document.getElementById('zonePanelClose').click()")
    page.wait_for_timeout(200)
    page.tap("#guBackBtn")
    page.wait_for_timeout(250)
    # 교전 클러스터(⚔️) 실제 탭 → 2단계 관악구 지도 펼치기
    cluster = page.locator('.battle-cluster-svg[data-zone="gwanak"] .cluster-badge-rect')
    cb = cluster.bounding_box()
    page.touchscreen.tap(cb["x"] + cb["width"] / 2, cb["y"] + cb["height"] / 2)
    page.wait_for_timeout(450)
    ok("mobile tap on clash cluster unfolds gu view", page.evaluate("document.getElementById('guFocusView').classList.contains('open')"), page.inner_text("#guFocusTitle"))
    page.tap("#guBackBtn")
    page.wait_for_timeout(250)
    # 모바일 지도 여백 + touch-action: pan-y + 대학 이름 ON/OFF 버튼 터치 타깃 >= 44px 검증
    mob_map = page.evaluate("""(() => {
      const f = document.getElementById('mapFrame');
      const r = f.getBoundingClientRect();
      const ta = getComputedStyle(f).touchAction;
      const tb = document.getElementById('uniToggleBtn').getBoundingClientRect();
      return { left: r.left, rightGap: window.innerWidth - r.right, touchAction: ta, toggleH: tb.height };
    })()""")
    ok("mobile map has side margins & pan-y touchAction", mob_map["left"] >= 20 and mob_map["rightGap"] >= 20 and "pan-y" in mob_map["touchAction"], mob_map)
    ok("mobile uniToggleBtn touch target >= 44px", mob_map["toggleH"] >= 44, mob_map["toggleH"])
    page.tap("#uniToggleBtn")
    page.wait_for_timeout(250)
    ok("mobile uniToggleBtn toggles OFF & hides badges", page.evaluate("UnivApp.getShowUniNames() === false && document.getElementById('bandN').style.display === 'none'"))
    page.tap("#uniToggleBtn")
    page.wait_for_timeout(250)
    # 모바일 하단 고정 문제풀기 + 정중앙 배치 + 실제 10초 시간 초과 대기 검증
    page.click("#quizBtnMobile")
    page.wait_for_timeout(400)
    ok("mobile quiz modal opens", page.locator(".diff-card").count() == 3)
    m_pos = page.evaluate("""(() => {
      const r = document.getElementById('modal').getBoundingClientRect();
      const cy = r.top + r.height / 2;
      const vcy = window.innerHeight / 2;
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), cy: Math.round(cy), vcy: Math.round(vcy), diff: Math.round(Math.abs(cy - vcy)) };
    })()""")
    ok("mobile quiz modal is dead-center vertically", m_pos["diff"] <= 40, m_pos)
    page.click('.diff-card[data-diff="easy"]')
    page.wait_for_selector('.quiz-q', timeout=7000)
    # 10초 시간 초과까지 대기 → 오답·정답표시·[다음 문제] 대기(자동 넘김 X)
    page.wait_for_selector('#quizNextBtn', timeout=13000)
    fb_to = page.inner_text('#quizFeedback')
    nxt_to = page.inner_text('#quizNextBtn')
    page.wait_for_timeout(700)
    still_to = page.locator('#quizNextBtn').count() == 1 and page.locator('.opt-btn.correct').count() == 1
    ok("mobile 10s timeout shows 시간 초과 + correct answer + waits for [다음 문제]",
       still_to and "시간 초과" in fb_to and "다음 문제" in nxt_to, f"{fb_to} / {nxt_to}")
    page.click('#quizNextBtn')
    page.wait_for_timeout(150)
    t_after_to = float(page.inner_text('#qTimerNum'))
    ok("mobile Q2 timer resets to ~10.0 after timeout next", t_after_to >= 9.0, t_after_to)
    page.evaluate("UnivApp.closeModal()")
    page.wait_for_timeout(200)
    # 모바일: 카카오 테스트 로그인 + 학교 선택 후 새로고침 유지 검증
    page.tap("#profileBtn")
    page.wait_for_timeout(300)
    ok("mobile auth modal has no '점수 저장 X'", "점수 저장 X" not in page.inner_text("#modalBody"))
    page.tap("#kakaoTestBtn")
    page.wait_for_timeout(450)
    page.select_option("#schoolSelect", "yonsei")
    page.wait_for_timeout(200)
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(500)
    mob_u = page.evaluate("(()=>{const u=UnivGame.getState().user; return {kakao:u.kakao, school:u.mySchool}})()")
    ok("mobile kakao login & school survive reload", mob_u["kakao"] is True and mob_u["school"] == "yonsei", mob_u)
    ok("mobile no horizontal overflow", page.evaluate("document.documentElement.scrollWidth === document.documentElement.clientWidth"))
    ok("mobile console errors 0", len(errs2) == 0, errs2[:3])
    ctx.close()
    b.close()

failed = [c for c in checks if not c[1]]
print(f"\n{len(checks)-len(failed)}/{len(checks)} passed")
sys.exit(1 if failed else 0)
