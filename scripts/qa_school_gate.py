#!/usr/bin/env python3
"""대학점령 — 소속 대학 1회 확정 게이트 · 학교 도메인 자동 고정 UI 검증 (mock 모드, 로컬)
- 미로그인/미확정 상태에서 문제 풀기 차단 → 로그인·대학 확정 모달
- 카카오(테스트) 로그인 → 대학 선택 → [이 대학으로 확정] → 고정(변경 불가)
- 확정 후 학교 메일 입력칸: 아이디만 입력 + @도메인 자동 고정(단일/복수 도메인)
"""
import sys, json
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/index.html"

def run(page):
    out = []
    def ok(name, cond, extra=""):
        out.append({"name": name, "pass": bool(cond), "extra": str(extra)})

    page.evaluate("localStorage.clear()")
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(500)

    # 1) 미로그인: 문제 풀기 차단 → 로그인 모달
    page.click("#quizBtn")
    page.wait_for_timeout(300)
    ok("guest quiz blocked -> auth modal", page.is_visible("#modalLayer.open") and page.query_selector("#quizStage") is None)
    ok("guest modal asks kakao login", "카카오 로그인" in page.inner_text("#modalBody"))

    # 2) 미로그인 상태에서 지도 점령 투입 차단 (공격 버튼 → 로그인 모달)
    page.evaluate("UnivApp.closeModal()")
    page.evaluate("UnivApp.openZonePanel('gangnam')")
    page.wait_for_timeout(200)
    page.click("#zonePanelBody button[data-act='attack']")
    page.wait_for_timeout(300)
    ok("guest attack blocked -> auth modal", page.is_visible("#modalLayer.open") and "카카오 로그인" in page.inner_text("#modalBody"))
    page.evaluate("UnivApp.closeModal()")
    page.click("#zonePanelClose")
    page.wait_for_timeout(200)

    # 3) 테스트 카카오 로그인 → 대학 확정 전 상태
    page.click("#profileBtn")
    page.wait_for_timeout(200)
    page.click("#kakaoTestBtn")
    page.wait_for_timeout(400)
    ok("login -> school select + confirm disabled", page.is_visible("#schoolSelect") and page.is_disabled("#schoolConfirmBtn"))
    ok("unlock warning shown", "한 번 확정하면" in page.inner_text("#modalBody") and "변경할 수 없습니다" in page.inner_text("#modalBody"))
    ok("otp locked until school confirmed", page.query_selector("#schoolEmail") is None and "소속 대학을 확정하면" in page.inner_text("#modalBody"))
    page.evaluate("UnivApp.closeModal()")

    # 4) 확정 전 문제 풀기/점령 차단
    page.click("#quizBtn")
    page.wait_for_timeout(300)
    ok("unconfirmed quiz blocked -> school modal", page.is_visible("#modalLayer.open") and "이 대학으로 확정" in page.inner_text("#modalBody") and page.query_selector("#quizStage") is None)
    ok("header shows 대학 확정 필요", "대학 확정 필요" in page.inner_text("#profileBtn"))

    # 5) 대학 선택 → 확정 (연세대: 단일 도메인)
    page.select_option("#schoolSelect", "yonsei")
    page.wait_for_timeout(150)
    ok("confirm enabled after select", not page.is_disabled("#schoolConfirmBtn"))
    ok("preview shows yonsei domain", "@yonsei.ac.kr" in page.inner_text("#schoolPreviewHint"))
    page.once("dialog", lambda d: d.accept())
    page.click("#schoolConfirmBtn")
    page.wait_for_timeout(500)
    ok("school locked in state", page.evaluate("UnivGame.getState().user.schoolLocked === true && UnivGame.getState().user.mySchool === 'yonsei'"))
    ok("fixed school notice", "확정됨 · 변경 불가" in page.inner_text("#modalBody") and "고정되어 있어요" in page.inner_text("#modalBody"))
    ok("school select removed after lock", page.query_selector("#schoolSelect") is None)
    ok("email suffix fixed @yonsei.ac.kr", page.inner_text("#schoolDomainFixed").strip() == "@yonsei.ac.kr" and page.query_selector("#schoolDomainSelect") is None)

    # 아이디만 입력 → 자동으로 뒤에 @yonsei.ac.kr 붙은 주소로 인식
    page.fill("#schoolEmail", "20261234")
    page.wait_for_timeout(150)
    ok("local-part only -> full email hint", "20261234@yonsei.ac.kr" in page.inner_text("#domainHint"))
    page.evaluate("UnivApp.closeModal()")

    # 6) 확정 후 문제 풀기 열림
    page.click("#quizBtn")
    page.wait_for_timeout(300)
    ok("confirmed quiz opens", page.query_selector("#quizStage") is not None)
    page.evaluate("UnivApp.closeModal()")

    # 7) 로그아웃 → 다시 로그인 → 고려대(복수 도메인) 선택 시 도메인 선택지 제한
    page.click("#profileBtn")
    page.wait_for_timeout(200)
    page.click("#logoutBtn")
    page.wait_for_timeout(300)
    page.evaluate("UnivApp.closeModal()")
    page.evaluate("UnivGame.resetDemo()")
    page.click("#profileBtn")
    page.wait_for_timeout(200)
    page.click("#kakaoTestBtn")
    page.wait_for_timeout(300)
    page.select_option("#schoolSelect", "korea")
    page.wait_for_timeout(100)
    page.once("dialog", lambda d: d.accept())
    page.click("#schoolConfirmBtn")
    page.wait_for_timeout(400)
    opts = page.eval_on_selector_all("#schoolDomainSelect option", "els => els.map(e => e.value)")
    ok("korea multi-domain select limited to 2 official domains", opts == ["korea.ac.kr", "korea.edu"], opts)
    page.fill("#schoolEmail", "20261234")
    page.wait_for_timeout(100)
    ok("multi-domain hint uses korea.ac.kr", "20261234@korea.ac.kr" in page.inner_text("#domainHint"))
    page.select_option("#schoolDomainSelect", "korea.edu")
    page.wait_for_timeout(100)
    ok("domain switch updates full email", "20261234@korea.edu" in page.inner_text("#domainHint"))

    # 8) 확정된 계정은 다른 학교로 변경 불가 (G.setSchool 가드)
    blocked = page.evaluate("(() => { const r = UnivGame.setSchool('yonsei'); return r && r.error === 'SCHOOL_LOCKED' && UnivGame.getState().user.mySchool === 'korea'; })()")
    ok("locked school cannot change via setSchool", blocked)

    return out

def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()
        logs = []
        page.on("pageerror", lambda e: logs.append(str(e)))
        page.goto(URL, wait_until="networkidle")
        page.wait_for_timeout(500)
        results = run(page)
        passed = sum(1 for r in results if r["pass"])
        for r in results:
            print(("PASS " if r["pass"] else "FAIL ") + r["name"] + (" | " + r["extra"] if r["extra"] else ""))
        print(f"\n{passed}/{len(results)} passed; pageerrors={logs}")
        b.close()
        sys.exit(0 if passed == len(results) and not logs else 1)

if __name__ == "__main__":
    main()
