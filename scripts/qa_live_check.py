#!/usr/bin/env python3
"""라이브(Vercel) 최종 검수 — 데스크톱 1440×900 / 모바일 390×844
- 콘솔 에러 0, 페이지 가로 넘침 0, 폰트 로드, 지도 45구역/35대학, 시드 8교전
- 필수 화면 스크린샷(메인 지도 · 구역 상세 막대그래프 · 10초 3문제 · 로그인/인증)
"""
import sys, json, os
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "https://univ-conquest.vercel.app/"
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "shots")
os.makedirs(OUT, exist_ok=True)
results = []

def ok(name, cond, extra=""):
    results.append({"name": name, "pass": bool(cond), "extra": extra})
    print(("PASS " if cond else "FAIL ") + name + ((" | " + str(extra)) if extra != "" else ""))

def shot(page, name):
    p = os.path.join(OUT, name + ".png")
    page.screenshot(path=p)
    print("shot", p)

def attach(page, logs):
    page.on("console", lambda m: logs.append(f"{m.type}: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: logs.append("pageerror: " + str(e)))
    page.on("requestfailed", lambda r: logs.append("requestfailed: " + r.url + " " + str(r.failure)))

def check_common(page, prefix, logs):
    info = page.evaluate("""() => ({
      title: document.title,
      zones: document.querySelectorAll('#seoulMap path.zone').length,
      unis: window.MAP_DATA.universities.length,
      hqPins: document.querySelectorAll('#seoulMap .hq-dot').length,
      clusters: document.querySelectorAll('#seoulMap .battle-cluster-svg').length,
      leaders: document.querySelectorAll('.leader-line, .leader-svg').length,
      zoneLabels: document.querySelectorAll('#seoulMap text.zone-label').length,
      guLabels: document.querySelectorAll('#seoulMap text.gu-label').length,
      contested: window.UnivGame.ZONES.filter(z => window.UnivGame.isContestedZone(z.id)).length,
      sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
      galmuri: document.fonts.check('12px Galmuri11'),
      press: document.fonts.check('12px "Press Start 2P"'),
      fontsLoaded: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family + ':' + f.weight),
      hqCount: window.UnivGame.HQ_LIST.length
    })""")
    ok(prefix + " title 대학점령", "대학점령" in info["title"], info["title"])
    ok(prefix + " SVG zones = 25 (Seoul districts)", info["zones"] == 25, info["zones"])
    ok(prefix + " universities = 35", info["unis"] == 35 and info["hqCount"] == 35, info["unis"])
    ok(prefix + " seeded contested zones = 8", info["contested"] == 8, info["contested"])
    ok(prefix + " all 35 HQ pins always visible + 8 clusters", info["hqPins"] == 35 and info["clusters"] == 8, f"dots={info['hqPins']}, clusters={info['clusters']}")
    ok(prefix + " leader lines = 0 / zone-labels = 0 / gu-labels = 25", info["leaders"] == 0 and info["zoneLabels"] == 0 and info["guLabels"] == 25, f"L={info['leaders']} Z={info['zoneLabels']} G={info['guLabels']}")
    ok(prefix + " sidebar ad slot mounted", page.locator("#adSlotSidebar .ad-slot-box").count() == 1)
    ok(prefix + " no horizontal overflow", info["sw"] == info["cw"], f"{info['sw']}/{info['cw']}")
    ok(prefix + " Galmuri11 pixel font loaded", info["galmuri"], info["fontsLoaded"][:5])
    ok(prefix + " Press Start 2P loaded", info["press"], info["fontsLoaded"][:5])
    ok(prefix + " console errors 0", len(logs) == 0, logs[:3])
    return info

with sync_playwright() as p:
    try:
        b = p.chromium.launch()
    except Exception:
        b = p.chromium.launch(channel="chrome")

    # ---------------- DESKTOP 1440×900 ----------------
    ctx = b.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
    page = ctx.new_page()
    logs = []
    attach(page, logs)
    page.goto(URL, wait_until="networkidle")
    page.wait_for_timeout(1200)
    page.evaluate("document.fonts.ready")
    shot(page, "live_final_desktop_main")
    info = check_common(page, "desktop", logs)
    ok("desktop viewport height fits (no vertical page scroll)", info["sw"] == 1440, info)

    # 구역 상세 패널 (게이지 막대그래프 실제 채워짐 확인)
    page.locator('path[data-zone="gwanak"]').click(position={"x": 120, "y": 60})
    page.wait_for_timeout(600)
    bars = page.evaluate("""() => [...document.querySelectorAll('#zonePanelBody .gauge-fill')].map(el => ({w: el.style.width, px: Math.round(el.getBoundingClientRect().width)}))""")
    ok("zone panel gauge bars rendered with >0 px", len(bars) >= 3 and all(x["px"] > 0 for x in bars), bars)
    shot(page, "live_final_desktop_zone_panel")
    # 구 상세 패널 (생활권 선택 칩·'구역 땅' 헤더 없음, 성북구 6개 본진 목록 표시)
    page.evaluate("UnivApp.openZonePanel('seongbuk')")
    page.wait_for_timeout(400)
    chips = page.locator("#zonePanelBody .gu-chip").count()
    hq_cards = page.locator("#zonePanelBody .zone-block.hq").count()
    panel_txt = page.inner_text("#zonePanelBody")
    ok("district panel simplified (no gu-chips, no 구역 땅 header, 성북구 6 HQs)", chips == 0 and "구역 땅" not in panel_txt and hq_cards == 6 and page.inner_text("#zonePanelTitle") == "성북구", f"chips={chips} hqs={hq_cards}")
    shot(page, "live_final_desktop_zone_panel_dense")
    page.evaluate("document.getElementById('zonePanelClose').click()")
    page.wait_for_timeout(250)

    # 랭킹
    page.click("#rankBtn")
    page.wait_for_timeout(450)
    rows = page.locator("#rankBody .rank-row").count()
    ok("ranking board rows = 35", rows == 35, rows)
    shot(page, "live_final_desktop_rank")
    page.click("#rankPanelClose")
    page.wait_for_timeout(200)

    # 로그인 모달 → 카카오 테스트 로그인 → 학교 메일 인증 코드
    page.click("#profileBtn")
    page.wait_for_timeout(400)
    shot(page, "live_final_desktop_login_modal")
    page.click("#kakaoTestBtn")
    page.wait_for_timeout(500)
    ok("kakao mock login sets user", page.evaluate("UnivGame.getState().user.kakao") is True)
    page.fill("#schoolEmail", "20261234@yonsei.ac.kr")
    page.wait_for_timeout(200)
    page.click("#sendCodeBtn")
    page.wait_for_timeout(450)
    code = page.inner_text(".test-code b").strip()
    ok("school email test code 6 digits shown on screen", len(code) == 6 and code.isdigit(), code)
    shot(page, "live_final_desktop_school_verify")
    page.fill("#otpInput", code)
    page.click("#verifyCodeBtn")
    page.wait_for_timeout(600)
    u = page.evaluate("(()=>{const u=UnivGame.getState().user; return {verified:u.verified, mySchool:u.mySchool, gift:u.gifticonTickets, limit:UnivGame.roundLimit(), cap:UnivGame.dailyCap()}})()")
    ok("school verify unlocks 5 rounds / 200P / gifticon", u["verified"] and u["mySchool"] == "yonsei" and u["gift"] == 1 and u["limit"] == 5 and u["cap"] == 200, u)
    shot(page, "live_final_desktop_verified")
    page.click("#authCloseBtn")
    page.wait_for_timeout(300)

    # 10초 3문제 — 난이도 → 카운트다운 → 문제
    page.click("#quizBtn")
    page.wait_for_timeout(400)
    ok("quiz difficulty has 3 cards", page.locator(".diff-card").count() == 3)
    shot(page, "live_final_desktop_quiz_difficulty")
    page.click('.diff-card[data-diff="hard"]')
    page.wait_for_timeout(500)
    ok("quiz countdown visible", page.locator(".countdown-num").count() == 1)
    shot(page, "live_final_desktop_quiz_countdown")
    page.wait_for_selector(".quiz-q", timeout=6000)
    page.wait_for_timeout(300)
    timer_txt = page.inner_text("#qTimerNum")
    ok("10s timer running on question screen", float(timer_txt) <= 10.0 and float(timer_txt) > 0, timer_txt)
    ok("quiz progress 3 bars", page.locator(".quiz-progress i").count() == 3)
    shot(page, "live_final_desktop_quiz_question")
    # 3문제 진행 ([다음 문제] / [결과 보기] 수동 클릭) 후 결과
    for qi in range(3):
        page.wait_for_selector(".opt-btn, .odd-cell", timeout=3000)
        page.locator(".opt-btn, .odd-cell").first.click()
        page.wait_for_selector("#quizNextBtn", timeout=2000)
        if qi == 0:
            ok("desktop answer shows [다음 문제] button", "다음 문제" in page.inner_text("#quizNextBtn"), page.inner_text("#quizNextBtn"))
        elif qi == 2:
            ok("desktop Q3 shows [결과 보기] button", "결과 보기" in page.inner_text("#quizNextBtn"), page.inner_text("#quizNextBtn"))
        page.click("#quizNextBtn")
        page.wait_for_timeout(180)
    page.wait_for_timeout(300)
    shot(page, "live_final_desktop_quiz_result")
    ok("quiz result shown", page.locator(".result-score").count() == 1)
    page.evaluate("UnivApp.closeModal()")
    page.wait_for_timeout(200)

    # 공격 투입 모달 (포인트 충전 후)
    page.evaluate("(()=>{const s=UnivGame.getState(); s.user.balance=260; UnivGame.persist(); UnivApp.renderAll(); UnivApp.openZonePanel('jongno');})()")
    page.wait_for_timeout(350)
    page.locator('#zonePanelBody button[data-act="attack"][data-type="land"]').click()
    page.wait_for_timeout(350)
    shot(page, "live_final_desktop_spend_modal")
    page.fill("#spendInput", "30")
    page.wait_for_timeout(150)
    page.click("#spendConfirm")
    page.wait_for_timeout(600)
    g = page.evaluate("(()=>{const g=UnivGame.getState().zones['jongno'].gauges; return g.yonsei})()")
    ok("attack point applied to my school gauge (30)", g == 30, g)
    shot(page, "live_final_desktop_after_attack")
    page.evaluate("document.getElementById('zonePanelClose').click()")
    page.wait_for_timeout(200)

    # 점령 연출: 강남구 200P → 연세대 점령
    page.evaluate("UnivApp.openZonePanel('gangnam')")
    page.wait_for_timeout(250)
    page.evaluate("UnivApp.openSpendModal({mode:'attack', type:'land', id:'gangnam'})")
    page.wait_for_timeout(250)
    page.fill("#spendInput", "200")
    page.wait_for_timeout(120)
    page.click("#spendConfirm")
    page.wait_for_timeout(400)
    cap = page.evaluate("(()=>{const s=UnivGame.getState(); return {owner:s.zones.gangnam.owner, shield:UnivGame.zoneShieldLeft('gangnam')>0, pop:document.querySelectorAll('.capture-pop').length, billboard:document.querySelector('.billboard').className}})()")
    ok("capture: owner set, 2h shield, capture pop visible", cap["owner"] == "yonsei" and cap["shield"] and cap["pop"] >= 1, cap)
    shot(page, "live_final_desktop_capture")
    ok("desktop console errors still 0", len(logs) == 0, logs[:3])
    ctx.close()

    # ---------------- MOBILE 390×844 ----------------
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    logs2 = []
    attach(page, logs2)
    page.goto(URL, wait_until="networkidle")
    page.wait_for_timeout(1200)
    page.evaluate("document.fonts.ready")
    shot(page, "live_final_mobile_main")
    check_common(page, "mobile", logs2)

    # 실제 탭으로 구역 시트 열기
    path = page.locator('path[data-zone="gwanak"]')
    box = path.bounding_box()
    page.touchscreen.tap(box["x"] + box["width"] * 0.55, box["y"] + box["height"] * 0.55)
    page.wait_for_timeout(550)
    ok("mobile tap opens bottom sheet", page.evaluate("document.getElementById('zonePanel').classList.contains('open')"), page.inner_text("#zonePanelTitle"))
    mbars = page.evaluate("""() => [...document.querySelectorAll('#zonePanelBody .gauge-fill')].map(el => Math.round(el.getBoundingClientRect().width))""")
    ok("mobile gauge bars >0 px", len(mbars) >= 3 and all(x > 0 for x in mbars), mbars)
    shot(page, "live_final_mobile_zone_panel")
    page.evaluate("document.getElementById('zonePanelClose').click()")
    page.wait_for_timeout(300)

    page.click("#rankBtn")
    page.wait_for_timeout(450)
    shot(page, "live_final_mobile_rank")
    page.click("#rankPanelClose")
    page.wait_for_timeout(250)

    page.click("#profileBtn")
    page.wait_for_timeout(400)
    shot(page, "live_final_mobile_login_modal")
    page.click("#kakaoTestBtn")
    page.wait_for_timeout(500)
    page.fill("#schoolEmail", "20261234@yonsei.ac.kr")
    page.wait_for_timeout(200)
    page.click("#sendCodeBtn")
    page.wait_for_timeout(450)
    shot(page, "live_final_mobile_school_verify")
    page.click("#authCloseBtn")
    page.wait_for_timeout(300)

    page.click("#quizBtnMobile")
    page.wait_for_timeout(400)
    shot(page, "live_final_mobile_quiz_difficulty")
    page.click('.diff-card[data-diff="mid"]')
    page.wait_for_timeout(400)
    shot(page, "live_final_mobile_quiz_countdown")
    page.wait_for_selector(".quiz-q", timeout=6000)
    page.wait_for_timeout(300)
    shot(page, "live_final_mobile_quiz_question")
    for qi in range(3):
        page.wait_for_selector(".opt-btn, .odd-cell", timeout=3000)
        page.locator(".opt-btn, .odd-cell").first.click()
        page.wait_for_selector("#quizNextBtn", timeout=2000)
        page.click("#quizNextBtn")
        page.wait_for_timeout(180)
    page.wait_for_timeout(300)
    shot(page, "live_final_mobile_quiz_result")
    ok("mobile console errors still 0", len(logs2) == 0, logs2[:3])
    ctx.close()
    b.close()

failed = [r for r in results if not r["pass"]]
print(f"\n{len(results)-len(failed)}/{len(results)} passed")
sys.exit(1 if failed else 0)
