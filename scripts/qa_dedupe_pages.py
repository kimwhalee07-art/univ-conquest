#!/usr/bin/env python3
"""대학점령 — 문제 중복 방지 + ?가이드 모달/guide.html + 정책 3종/푸터/로그인 고지 자동 QA
사용: python3 scripts/qa_dedupe_pages.py [base_url]
"""
import sys, json, urllib.request
from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765").rstrip("/")
checks = []

def ok(name, cond, extra=""):
    checks.append((name, bool(cond), extra))
    print(("PASS " if cond else "FAIL ") + name + ((" | " + str(extra)) if extra != "" else ""))

# ---------- 1) 정적 페이지 HTTP 200 + 콘텐츠 ----------
pages = [
    ("index.html", "대학점령"),
    ("guide.html", "대학점령 게임 가이드"),
    ("about.html", "서비스 소개"),
    ("privacy.html", "개인정보처리방침"),
    ("terms.html", "이용약관"),
]
for path, needle in pages:
    try:
        r = urllib.request.urlopen(BASE + "/" + path, timeout=10)
        html = r.read().decode("utf-8", "replace")
        ok("HTTP 200 " + path, r.status == 200 and needle in html, "status=%s len=%s" % (r.status, len(html)))
    except Exception as e:
        ok("HTTP 200 " + path, False, str(e))

for clean in ["guide", "about", "privacy", "terms"]:
    try:
        r = urllib.request.urlopen(BASE + "/" + clean, timeout=10)
        ok("clean URL 200 /" + clean, r.status == 200 and len(r.read()) > 1000, "status=%s" % r.status)
    except Exception as e:
        ok("clean URL 200 /" + clean, False, str(e))

with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])

    # ---------- 2) 정적 페이지 4종 렌더링·콘솔 에러 0 ----------
    for path in ["guide.html", "about.html", "privacy.html", "terms.html"]:
        ctx = b.new_context(viewport={"width": 1280, "height": 900})
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        pg.goto(BASE + "/" + path, wait_until="networkidle")
        pg.wait_for_timeout(250)
        txt = pg.inner_text("article.doc")
        heading = pg.locator("article.doc h1").inner_text()
        overflow = pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        ok(path + " renders", len(txt) > 800 and heading.strip() != "", "chars=%d h1=%s" % (len(txt), heading.strip()))
        ok(path + " no console errors", len(errs) == 0, errs[:3])
        ok(path + " no horizontal overflow", overflow <= 1, "overflow=%s" % overflow)
        if path == "guide.html":
            ok("guide.html body text >= 2000 chars", len(txt.replace(" ", "").replace("\n", "")) >= 2000, len(txt))
        ctx.close()

    # ---------- 3) 메인: ? 버튼 → 가이드 모달, 푸터, 로그인 고지, 중복 0 ----------
    for label, vp in [("desktop", {"width": 1440, "height": 900}), ("mobile", {"width": 390, "height": 844})]:
        ctx = b.new_context(viewport=vp)
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        pg.goto(BASE + "/index.html", wait_until="networkidle")
        pg.evaluate("localStorage.clear()")
        pg.reload(wait_until="networkidle")
        pg.wait_for_timeout(500)

        # (? 버튼) 가이드 모달은 기본 숨김
        pg.wait_for_selector("#helpBtn", state="visible", timeout=3000)
        modal_open_default = pg.evaluate("document.getElementById('modalLayer').classList.contains('open')")
        ok(label + " guide modal hidden by default", not modal_open_default)
        pg.click("#helpBtn")
        pg.wait_for_selector("#modalLayer.open", timeout=2000)
        pg.wait_for_timeout(200)
        gtxt = pg.inner_text("#modalBody")
        g_chars = len(gtxt.replace(" ", "").replace("\n", ""))
        title = pg.inner_text("#modalTitle")
        ok(label + " ? button opens guide modal", "게임 가이드" in title and g_chars >= 2000, "title=%s chars=%d" % (title, g_chars))
        ok(label + " guide modal has sections", all(k in gtxt for k in ["한 판 진행", "보유 상한", "서울 25개 구", "자주 묻는 질문"]))
        ok(label + " guide modal links full guide.html", pg.locator("#modalBody a[href='./guide.html']").count() >= 1)
        modal_box = pg.evaluate("(() => { const r = document.getElementById('modal').getBoundingClientRect(); return {l:r.left, t:r.top, r:r.right, b:r.bottom, w:window.innerWidth, h:window.innerHeight}; })()")
        ok(label + " guide modal fits viewport", modal_box["l"] >= 0 and modal_box["t"] >= 0 and modal_box["r"] <= modal_box["w"] + 1 and modal_box["b"] <= modal_box["h"] + 1, modal_box)
        pg.click("#modalClose")
        pg.wait_for_timeout(150)
        ok(label + " guide modal closes", not pg.evaluate("document.getElementById('modalLayer').classList.contains('open')"))

        # 푸터: 첫 화면(뷰포트) 안에 보이고 4개 링크
        footer = pg.evaluate("(() => { const f = document.querySelector('.site-footer'); const r = f.getBoundingClientRect(); return {text:f.innerText, l:r.left, r:r.right, t:r.top, b:r.bottom, w:innerWidth, h:innerHeight, vh:document.documentElement.scrollHeight <= innerHeight + 2, hrefs:[...f.querySelectorAll('a')].map(a=>a.getAttribute('href'))}; })()")
        ok(label + " footer has 4 links", len(footer["hrefs"]) == 4 and all(any(h.endswith(x) for h in footer["hrefs"]) for x in ["about.html", "terms.html", "privacy.html", "guide.html"]), footer["hrefs"])
        if label == "desktop":
            ok("desktop footer visible in viewport (no scroll)", footer["r"] <= footer["w"] + 1 and footer["b"] <= footer["h"] + 1 and footer["t"] >= 0, {k: round(v, 1) if isinstance(v, (int, float)) else v for k, v in footer.items() if k in ("l","r","t","b","w","h")})
        overflow = pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        ok(label + " no horizontal overflow", overflow <= 1, "overflow=%s" % overflow)

        # 로그인 모달 고지 (카카오 버튼 아래)
        pg.click("#profileBtn")
        pg.wait_for_selector("#modalLayer.open", timeout=2000)
        pg.wait_for_timeout(200)
        atext = pg.inner_text("#modalBody")
        has_consent = "진행 시" in atext and "이용약관" in atext and "개인정보처리방침" in atext and "동의하게 됩니다" in atext
        ok(label + " auth modal consent notice", has_consent)
        ok(label + " auth modal consent links", pg.locator("#modalBody .auth-consent a[href='./terms.html']").count() >= 1 and pg.locator("#modalBody .auth-consent a[href='./privacy.html']").count() >= 1)
        ok(label + " no checkbox required in auth modal", pg.locator("#modalBody input[type='checkbox']").count() == 0)
        # 가이드/약관 페이지 링크가 상대경로로 열리도록
        if label == "desktop":
            btn_txt = pg.inner_text("#kakaoTestBtn") if pg.locator("#kakaoTestBtn").count() else ""
            if "테스트" in btn_txt or pg.evaluate("document.querySelector('#kakaoTestBtn') && location.protocol === 'http:'"):
                # Mock(로컬) 모드에서만 원클릭 로그인 후 '학교 메일 인증' 섹션 고지까지 확인
                pg.click("#kakaoTestBtn")
                pg.wait_for_timeout(400)
                after = pg.inner_text("#modalBody")
                ok("desktop school-email section shows consent notice", "학교 메일 인증" in after and "진행 시" in after and "이용약관" in after, after[:80].replace("\n", " "))
                pg.click("#modalClose")
                pg.wait_for_timeout(150)
            else:
                html_src = urllib.request.urlopen(BASE + "/js/app.js", timeout=10).read().decode("utf-8", "replace")
                ok("desktop school-email section consent notice (live source)", "학교 메일 인증" in html_src and html_src.count("AUTH_CONSENT_HTML") >= 3, "occurrences=%d" % html_src.count("AUTH_CONSENT_HTML"))
                pg.click("#modalClose")
                pg.wait_for_timeout(150)

        # 콘솔 에러 0 (모달 동작 포함)
        ok(label + " console errors 0 (index + modal)", len(errs) == 0, errs[:3])

        # 브라우저 내 중복 출제 시뮬레이션: 100판(300문제) 난이도 순환 + 단일 난이도 100판
        res = pg.evaluate("""() => {
          const B = window.QuizBank;
          const out = {};
          function sim(diffs, rounds) {
            B.clearRecent();
            const seen = new Set(); let total = 0, dup = 0, dupWithin = 0, bad = 0;
            for (let r = 0; r < rounds; r++) {
              const d = diffs[r % diffs.length];
              const rd = B.makeRound(d);
              const ps = rd.questions.map(q => q.prompt.trim().replace(/\\s+/g, ' '));
              if (new Set(ps).size !== ps.length) dupWithin++;
              rd.questions.forEach((q, i) => {
                total++;
                if (seen.has(ps[i])) dup++; else seen.add(ps[i]);
                if (!q.options || q.options.length !== 4 || new Set(q.options).size !== 4 || q.answer < 0 || q.answer > 3) bad++;
              });
            }
            return { rounds, total, unique: seen.size, dup, dupWithin, bad };
          }
          out.mixed = sim(['easy','mid','hard'], 100);
          out.easy = sim(['easy'], 100);
          out.mid = sim(['mid'], 100);
          out.hard = sim(['hard'], 100);
          out.mixed500 = sim(['easy','mid','hard'], 167);
          out.stats = B.getDedupeStats();
          out.storage = !!localStorage.getItem('univ_conquest_qdedupe_v2');
          return out;
        }""")
        ok(label + " in-browser dedupe: 100 rounds mixed dup=0", res["mixed"]["dup"] == 0 and res["mixed"]["dupWithin"] == 0 and res["mixed"]["bad"] == 0, res["mixed"])
        ok(label + " in-browser dedupe: single tier 100 rounds dup=0 (x3)", all(res[t]["dup"] == 0 and res[t]["dupWithin"] == 0 for t in ["easy", "mid", "hard"]), {t: res[t] for t in ["easy", "mid", "hard"]})
        ok(label + " in-browser dedupe: 501 mixed questions dup=0", res["mixed500"]["dup"] == 0 and res["mixed500"]["dupWithin"] == 0, res["mixed500"])
        ok(label + " dedupe state persisted in localStorage", res["storage"] is True, res["stats"]["recent"])

        # 실제 UI 한 판 플레이(중 난이도) — 중복 없는 3문제가 뜨는지
        pg.evaluate("localStorage.clear()"); pg.reload(wait_until="networkidle"); pg.wait_for_timeout(400)
        pg.click("#quizBtn" if label == "desktop" else "#quizBtnMobile")
        pg.wait_for_selector('.diff-card[data-diff="mid"]', timeout=3000)
        pg.click('.diff-card[data-diff="mid"]')
        pg.wait_for_selector(".quiz-q", timeout=8000)
        prompts = []
        for i in range(3):
            pg.wait_for_selector(".opt-btn, .odd-cell", timeout=4000)
            prompts.append(pg.inner_text(".quiz-q-text"))
            pg.locator(".opt-btn, .odd-cell").nth(0).click()
            pg.wait_for_selector("#quizNextBtn", timeout=2000)
            pg.click("#quizNextBtn")
            pg.wait_for_timeout(120)
        pg.wait_for_selector(".result-score", timeout=3000)
        ok(label + " UI play round 3 questions unique", len(prompts) == 3 and len(set(prompts)) == 3, prompts)

        # 스크린샷 저장 (검수용)
        pg.click("#modalClose"); pg.wait_for_timeout(200)
        shot = "/workspace/work/univ_conquest_dedupe/shots/qa_%s_main.png" % label
        pg.screenshot(path=shot, full_page=False)
        pg.click("#helpBtn"); pg.wait_for_timeout(250)
        pg.screenshot(path="/workspace/work/univ_conquest_dedupe/shots/qa_%s_guide_modal.png" % label)
        ctx.close()

    b.close()

failed = [c for c in checks if not c[1]]
print("\n%d/%d passed" % (len(checks) - len(failed), len(checks)))
if failed:
    print("FAILED:", [c[0] for c in failed])
sys.exit(0 if not failed else 1)
