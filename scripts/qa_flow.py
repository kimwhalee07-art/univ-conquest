#!/usr/bin/env python3
"""대학점령 로컬 프리뷰 QA — 주요 화면 스크린샷 + 콘솔 에러/가로 넘침 점검"""
import sys, json, os, time
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/index.html"
TAG = sys.argv[2] if len(sys.argv) > 2 else "local"
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "shots")
os.makedirs(OUT, exist_ok=True)

def attach_logs(page, bucket):
    page.on("console", lambda m: bucket.append((m.type, m.text)) if m.type == "error" else None)
    page.on("pageerror", lambda e: bucket.append(("pageerror", str(e))))

def shot(page, name):
    p = os.path.join(OUT, f"{TAG}_{name}.png")
    page.screenshot(path=p)
    print("shot", p)

def overflow(page):
    return page.evaluate("() => ({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight})")

def desktop_flow(browser):
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
    page = ctx.new_page()
    logs = []
    attach_logs(page, logs)
    page.goto(URL, wait_until="networkidle")
    page.wait_for_timeout(1000)
    shot(page, "desktop_main")
    print("desktop main overflow", overflow(page))

    # 실제 SVG 경로 클릭으로 구역 패널 열기
    page.locator('path[data-zone="gwanak"]').click(position={"x": 120, "y": 60})
    page.wait_for_timeout(500)
    print("zone panel open?", page.evaluate("document.getElementById('zonePanel').classList.contains('open')"), "|", page.inner_text("#zonePanelTitle"))
    shot(page, "desktop_zone_gwanak")

    # 신촌·연세권 (교전 + 본진) 패널
    page.evaluate("UnivApp.openZonePanel('seodaemun-yonsei')")
    page.wait_for_timeout(450)
    shot(page, "desktop_zone_sinchon")

    # 성신여대 본진 재탈환 패널
    page.evaluate("UnivApp.openZonePanel('seongbuk-sungshin', 'hq-sungshin')")
    page.wait_for_timeout(450)
    shot(page, "desktop_zone_sungshin")

    # 랭킹
    page.evaluate("document.getElementById('zonePanelClose').click(); UnivApp.openRankPanel();")
    page.wait_for_timeout(450)
    shot(page, "desktop_rank")
    page.evaluate("document.getElementById('rankPanelClose').click()")

    # 로그인 모달
    page.click("#profileBtn")
    page.wait_for_timeout(400)
    shot(page, "desktop_login_modal")
    page.click("#kakaoTestBtn")
    page.wait_for_timeout(500)
    shot(page, "desktop_auth_kakao")

    # 학교 메일 인증
    page.fill("#schoolEmail", "20261234@yonsei.ac.kr")
    page.wait_for_timeout(200)
    shot(page, "desktop_school_email_match")
    page.click("#sendCodeBtn")
    page.wait_for_timeout(400)
    code = page.inner_text(".test-code b").strip()
    print("test code:", code)
    shot(page, "desktop_school_verify_code")
    page.fill("#otpInput", code)
    page.click("#verifyCodeBtn")
    page.wait_for_timeout(600)
    shot(page, "desktop_verified")
    page.click("#authCloseBtn")
    page.wait_for_timeout(300)

    # 문제 풀기
    page.click("#quizBtn")
    page.wait_for_timeout(400)
    shot(page, "desktop_quiz_difficulty")
    page.click('.diff-card[data-diff="mid"]')
    page.wait_for_timeout(500)
    shot(page, "desktop_quiz_countdown")
    page.wait_for_selector(".quiz-q", timeout=6000)
    page.wait_for_timeout(250)
    shot(page, "desktop_quiz_question")
    # 3문제 빠르게 아무거나 클릭
    for i in range(3):
        try:
            page.wait_for_selector(".opt-btn, .odd-cell", timeout=3000)
            page.locator(".opt-btn, .odd-cell").first.click()
            page.wait_for_timeout(520)
        except Exception as e:
            print("answer click err", e)
            break
    page.wait_for_timeout(500)
    shot(page, "desktop_quiz_result")
    print("after quiz, user:", page.evaluate("(()=>{const u=UnivGame.getState().user; return {balance:u.balance, daily:u.daily, verified:u.verified, mySchool:u.mySchool}})()"))
    # 결과 화면 닫기
    try:
        page.locator('[data-qact="close"]').click(timeout=2000)
    except Exception:
        page.evaluate("UnivApp.closeModal()")
    page.wait_for_timeout(300)

    # 포인트 채우고 공격 투입 모달
    page.evaluate("(()=>{const s=UnivGame.getState(); s.user.balance=260; UnivGame.persist(); UnivApp.renderAll(); UnivApp.openZonePanel('jongno-skku');})()")
    page.wait_for_timeout(400)
    page.locator('#zonePanelBody button[data-act="attack"][data-type="land"]').click()
    page.wait_for_timeout(400)
    shot(page, "desktop_spend_modal")
    page.fill("#spendInput", "30")
    page.wait_for_timeout(200)
    shot(page, "desktop_spend_modal_preview")
    page.click("#spendConfirm")
    page.wait_for_timeout(500)
    shot(page, "desktop_after_attack_panel")

    # 점령 연출 테스트: 빈 구역(강남구)에 200P 투입 → 점령
    page.evaluate("UnivApp.openZonePanel('gangnam')")
    page.wait_for_timeout(300)
    page.evaluate("(()=>{UnivApp.openSpendModal({mode:'attack', type:'land', id:'gangnam'});})()")
    page.wait_for_timeout(300)
    page.fill("#spendInput", "200")
    page.wait_for_timeout(150)
    page.click("#spendConfirm")
    page.wait_for_timeout(350)
    shot(page, "desktop_capture_pop")
    page.wait_for_timeout(600)
    shot(page, "desktop_after_capture")
    print("rank top:", page.evaluate("UnivGame.ranking().slice(0,4).map(r=>r.name+' '+r.rankPoints)"))
    print("desktop console errors:", logs)
    ctx.close()

def mobile_flow(browser):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=1, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    logs = []
    attach_logs(page, logs)
    page.goto(URL, wait_until="networkidle")
    page.wait_for_timeout(1000)
    shot(page, "mobile_main")
    print("mobile main overflow", overflow(page))

    page.evaluate("UnivApp.openZonePanel('jongno-skku')")
    page.wait_for_timeout(500)
    shot(page, "mobile_zone_panel")

    page.evaluate("document.getElementById('zonePanelClose').click(); UnivApp.openRankPanel();")
    page.wait_for_timeout(500)
    shot(page, "mobile_rank")
    page.evaluate("document.getElementById('rankPanelClose').click()")

    page.click("#profileBtn")
    page.wait_for_timeout(400)
    shot(page, "mobile_login_modal")
    page.click("#kakaoTestBtn")
    page.wait_for_timeout(500)
    shot(page, "mobile_auth_kakao")
    page.fill("#schoolEmail", "20261234@yonsei.ac.kr")
    page.wait_for_timeout(200)
    page.click("#sendCodeBtn")
    page.wait_for_timeout(400)
    shot(page, "mobile_school_verify_code")
    page.click("#authCloseBtn")
    page.wait_for_timeout(300)

    page.click("#quizBtnMobile")
    page.wait_for_timeout(400)
    shot(page, "mobile_quiz_difficulty")
    page.click('.diff-card[data-diff="easy"]')
    page.wait_for_timeout(500)
    shot(page, "mobile_quiz_countdown")
    page.wait_for_selector(".quiz-q", timeout=6000)
    page.wait_for_timeout(200)
    shot(page, "mobile_quiz_question")
    for i in range(3):
        try:
            page.wait_for_selector(".opt-btn, .odd-cell", timeout=3000)
            page.locator(".opt-btn, .odd-cell").first.click()
            page.wait_for_timeout(520)
        except Exception:
            break
    page.wait_for_timeout(400)
    shot(page, "mobile_quiz_result")
    print("mobile console errors:", logs)
    ctx.close()

with sync_playwright() as p:
    b = p.chromium.launch()
    desktop_flow(b)
    mobile_flow(b)
    b.close()
