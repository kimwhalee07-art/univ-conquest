# 대학점령 MVP — 스펙 체크리스트 & 라이브 검수 결과

- **라이브 URL**: https://univ-conquest.vercel.app
- **GitHub**: https://github.com/kimwhalee07-art/univ-conquest (main → Vercel 자동 배포)
- **검수 일시**: 2026-12-19 (Asia/Seoul)
- **검수 환경**: Playwright Chromium — 데스크톱 1440×900 · 모바일 390×844(DPR 2, touch)

## 1. 자동 검증 요약

| 검증 | 결과 | 스크립트 |
|---|---|---|
| 게임 로직 단위검증(임계값·게이지·방어·재탈환·상한·시즌·문제은행) | **66 / 66 PASS** | `scripts/test_logic.py` |
| UI 플로우(체험 3판 소진→카카오 로그인 일괄 반영→학교 메일 인증→공격·점령, 모바일 실제 탭) | **27 / 27 PASS** | `scripts/test_ui.py` |
| **라이브(Vercel) 최종 검수** — 콘솔 에러 0, 가로 넘침 0, 폰트 로드, 지도 45구역/35대학, 시드 8교전, 게이지 막대 px, 10초 타이머, 인증, 점령 | **36 / 36 PASS** | `scripts/qa_live_check.py` |

### 라이브 최종 검수 주요 수치
- 데스크톱 1440×900: `scrollWidth = clientWidth = 1440`, 콘솔 에러 **0건**, `Galmuri11`·`Press Start 2P` 픽셀 폰트 로드 확인
- 모바일 390×844: `scrollWidth = clientWidth = 390`, 콘솔 에러 **0건**, SVG 지도 탭 → 하단 시트 정상, 게이지 막대 실제 픽셀 폭 `[110, 69, 22]px` 확인
- 지도: **45개 구역**(25개 자치구 + 대학 밀집 9개 자치구 보로노이 분할), **35개 대학 본진**, 초기 시드 **8개 구역 교전·점령**(27개 배지 핀 + 8개 교전 클러스터 = 35)
- 구역 상세 게이지 막대 실제 렌더: `150/200`(75% = 119px), `90/200`(45% = 74px), `340/2,000`(17% = 24px) — 0px 버그 없음
- 10초 타이머: 문제 화면에서 `9.3`초 카운트다운 확인
- 학교 메일 인증: 화면에 테스트 6자리 코드 표시 → 인증 성공 → 하루 5판·저장 200P·기프티콘 응모권 1장 해금 확인
- 공격→점령: 강남구 200P 투입 → 연세대 소유·보호막 2시간·`점령!` 팝업·랭킹 반영 확인

## 2. 스펙 대조표

| 요구사항 | 구현 | 검증 |
|---|---|---|
| 무조건 Vercel 배포 | https://univ-conquest.vercel.app (Vercel 프로덕션, 200 OK) | 라이브 curl + Playwright |
| 기존 bossmargin.kr·cutpoint-studio 무접촉 | 신규 폴더 `work/univ_conquest/` + 신규 레포 `univ-conquest`만 사용 | repo 목록 |
| 픽셀 도트 RPG 스타일 | Galmuri11 + Press Start 2P, 하드섀도 3px 테두리, 세그먼트 바, CRT 스캔라인, 4px 격자 스냅 폴리곤 | 스크린샷 |
| 서울 25개 자치구 기반 SVG 지도 | GeoJSON 25개 자치구 → 45개 구역 SVG path | zones=45 |
| 밀집 자치구 2~3 분할 + 3~4개 이상 하단 시트 대학 선택 | 보로노이 분할(서대문 4·성북 6·노원 4·동대문 3·동작 3·광진 3·종로 2·마포 2·서초 2), 구역 패널 상단에 "○○구 생활권 선택" 칩 | dense chips=6 (성북) |
| 인서울 4년제 약 35개 대학 본진 + 상징색 + 자체 배지 | 35개 대학(요청 목록 전체 + 서울교대·총신대·장로회신학대) · 상징색·2글자 배지 | universities=35 |
| 초기 시드 6~8개 구역 점령·교전 + ⚔️ 애니메이션 + 막대그래프 | 8개 구역(7 교전 클러스터 + 1 보호막) — 지도 위 ⚔️ 펄스 + 미니 게이지 | contested=8 |
| 첫 화면 지도 메인 + 옆/모바일 하단 [⚔️ 문제 풀기] | 데스크톱 우측 사이드바 대형 버튼, 모바일 하단 고정 바 | 스크린샷 |
| 상단 전광판 배너 + 시즌 카운트다운(전 구역 점령 후 72시간) + 전체 랭킹 토글 | 전광판 마퀴(본진 점령 속보+흔들림), 시즌 칩(전 구역 점령 시 72:00:00 실시간 카운트다운→시즌 리셋), 🏆 랭킹 드로어(35개 대학) | rank rows=35 |
| 빈 땅 100P / 소유 땅 200P / 남의 본진 2,000P / 재탈환 300P / HP 2,000 회복 | `js/game.js` (`landTarget`, `hqTargetFor`, `hqHp`, `captureLand`, `captureHq`) | test_logic 66/66 |
| 배점: 빈 땅 +1 / 소유 땅 +3 / 본진 +10 + 전광판 | `RULES.RANK_*` · 캡처 시 랭킹 반영·전광판 등재 | test_logic |
| 방어: 주인 학교가 1위 공격 학교 게이지를 깎아 저지 | `defend()` 1위 우선 순차 차감(서강 60>고려 40 리더 교체 대응) | test_logic |
| 점령 순간: 색 차오름·배지 등장·다른 학교 게이지 0·2시간 보호막 | CSS fill transition + `.capture-pop` + `gauges={}` + `shieldUntil=now+2h` | live capture PASS |
| 구 상세: 주인·보호막·학교별 독립 게이지 막대 + 공격/방어 버튼 | 구역 패널(토지 블록 + 본진 블록), 세그먼트 가로 막대, disabled 상태 안내 | 스크린샷·px 검증 |
| 난이도 1회 선택(상 30/중 20/하 10) → 3·2·1(3초) → 10초 3문제 | `js/quiz.js` | live PASS |
| 장르 혼합(암산 무한·퍼즐 무한·맞춤법 37·상식 42) | `js/questions.js` (스트룹·다른 글자 찾기·화살표·암산 무한 생성) | pools=37/42, 40라운드 검증 |
| 비로그인 3판 → 카카오 로그인 유도 → 점수 일괄 반영 | 3판 소진 시 결과창 로그인 CTA + 모달 안내 + `loginKakao` 일괄 반영 | test_ui PASS |
| 카카오 미인증 하루 3판·최대 100P·기프티콘 X | `DAILY_ROUNDS_UNVERIFIED=3`, `DAILY_CAP_UNVERIFIED=100` | test_logic |
| 카카오+학교메일 인증 하루 5판·최대 200P·기프티콘 응모권 | 도메인 자동매칭(`*.ac.kr`+`skku.edu`·`dongguk.edu`·`korea.edu`), 6자리 테스트 코드 화면 안내 | test_ui PASS |
| 실제 연동 가능한 OAuth/OTP 인터페이스 | `js/auth.js` Live/Mock 프로바이더, `api/auth/*` 서버리스 스텁 | `/api/auth/kakao` 503 JSON 안내 확인 |

## 3. 최종 스크린샷 (라이브 Vercel URL 실측)

폴더: `work/univ_conquest/shots/`

### 데스크톱 1440×900
| 화면 | 파일 |
|---|---|
| 메인 지도 (+⚔️ 교전·시드) | `live_final_desktop_main.png` |
| 구역 상세 — 게이지 막대그래프 | `live_final_desktop_zone_panel.png` |
| 밀집 자치구(성북 6생활권) 패널 | `live_final_desktop_zone_panel_dense.png` |
| 10초 3문제 — 화면 | `live_final_desktop_quiz_question.png` |
| 10초 3문제 — 난이도 선택 | `live_final_desktop_quiz_difficulty.png` |
| 10초 3문제 — 3·2·1 카운트다운 | `live_final_desktop_quiz_countdown.png` |
| 10초 3문제 — 결과 | `live_final_desktop_quiz_result.png` |
| 로그인 모달 | `live_final_desktop_login_modal.png` |
| 학교 메일 인증(테스트 6자리 코드) | `live_final_desktop_school_verify.png` |
| 인증 완료(5판·200P·응모권) | `live_final_desktop_verified.png` |
| 전체 대학 랭킹 | `live_final_desktop_rank.png` |
| 공격 포인트 투입 모달 | `live_final_desktop_spend_modal.png` |
| 점령 연출(강남구→연세대) | `live_final_desktop_capture.png` |
| 추가: 발판·교전·재탈환 패널 | `live_desktop_zone_gwanak.png`, `live_desktop_zone_sinchon.png`, `live_desktop_zone_sungshin.png`, `live_desktop_rank.png`, `live_desktop_spend_modal_preview.png`, `live_desktop_capture_pop.png` |

### 모바일 390×844 (DPR 2)
| 화면 | 파일 |
|---|---|
| 메인 지도 + 하단 고정 문제풀기 | `live_final_mobile_main.png` |
| 구역 상세 하단 시트(게이지 막대) | `live_final_mobile_zone_panel.png` |
| 10초 3문제 — 화면 | `live_final_mobile_quiz_question.png` |
| 10초 3문제 — 난이도/카운트다운/결과 | `live_final_mobile_quiz_difficulty.png`, `live_final_mobile_quiz_countdown.png`, `live_final_mobile_quiz_result.png` |
| 로그인 모달 | `live_final_mobile_login_modal.png` |
| 학교 메일 인증(테스트 코드) | `live_final_mobile_school_verify.png` |
| 전체 대학 랭킹 | `live_final_mobile_rank.png` |

## 4. 알려진 한계 (MVP)
- 상태 저장은 `localStorage` — 같은 브라우저에서만 유지되며 다중 사용자 실시간 동시성은 없음(Supabase 연동 지점: `js/game.js`의 `load/persist`).
- 카카오 로그인·학교 메일은 테스트 모드(Mock) — 실키 없이 플로우 전체 체험 가능, 실서비스 키는 `docs/EXTERNAL_KEYS.md`.
- 시드 랭킹 점수는 데모 초기값(총점)·점령 구역/뺏은 본진은 실시간 계산값 혼합.
- 대학 좌표는 캠퍼스 대표 좌표 근사, 지도 경계는 2013 KOSTAT 단순화 GeoJSON(Apache-2.0).
- 재탈환 보너스(+5)와 1위 우선 방어 차감 순서는 MVP에서 정한 세부 규칙.
- 통계/분석 스크립트 없음(Vercel Analytics 미연결).

---

# 2차 피드백 반영 — 크림 페이퍼 · 확대/이동 · 교전 클리핑 · 대학 이름표 외곽 배치

- **반영일**: 2026-12-19 (Asia/Seoul) · 커밋 `e6bfc11`, `0e59c63` → main → Vercel 자동 배포
- **라이브**: https://univ-conquest.vercel.app (HTTP 200)
- **검수 스크립트**: `scripts/qa_feedback2.py` (신규) — 라이브 URL 대상

## 1. 자동 검증 요약 (라이브)

| 검증 | 결과 |
|---|---|
| `qa_feedback2.py` — 크림 페이퍼 색감·명암비·확대/이동·클리핑·외곽 이름표·지시선 (데스크톱 1440×900 + 모바일 390×844) | **56 / 56 PASS** |
| `qa_live_check.py` — 기존 전체 플로우(구역·게이지·문제풀이·인증·점령) | **전 항목 PASS** (FAIL 0) |
| `test_ui.py` — 체험 3판→로그인 반영→메일 인증→공격·점령, 모바일 실제 탭 | **27 / 27 PASS** |
| `test_logic.py` — 게임 로직 단위검증 | **66 / 66 PASS** |

## 2. 반영 스펙 대조표

| 요구 스펙 | 구현 | 라이브 검증 |
|---|---|---|
| 1) 고전 RPG 지도 톤 · 크림 페이퍼(`#F4EFE0` / `#E7DFC8` / `#FFFDF7` / `#F7F1E1` / `#E4DAC2` / `#FAF5E8`, 테두리 `#2B2520`, 잉크 `#1E1A16`, 보조 `#5C5145`) 전면 통일 | `css/style.css` 전면 재작성(상단 바·전광판·시즌 타이머·내 상태·전선 피드·구역 패널/하단 시트·랭킹 드로어·10초 3문제 모달·로그인/인증 모달·토스트 포함). CSS 변수 루트 토큰 `--bg #F4EFE0`, `--line #2B2520`, `--ink #1E1A16`. 지도 빈 땅은 `#FAF5E8`(37개 구역), 지도 보드 `#E4DAC2` | 주요 면 전수 밝기(휘도) 검사 — 어두운 네이비 잔재 **0건**; 텍스트 명암비 실측 최소 **4.58:1**, 본문 15.04:1, 보조 6.72:1, 제목 5.06:1 |
| CRT 스캔라인 연하게 0.01~0.02 | `rgba(43,37,32,.022)` × opacity 0.8(모바일 0.7) | 실효 **0.0192**(모바일 0.0168) |
| 2) 모바일 두 손가락 핀치 줌 + 드래그 팬, PC 휠/드래그 | `bindMapGestures()` — Pointer Events 기반(포인터 2개 핀치, 1개 드래그 팬, `wheel` 줌, `touch-action:none`), `.map-zoom` CSS transform(벡터 SVG + HTML 오버레이 동일 레이어) | 휠 1.62x / 드래그 팬 `tx,ty` 이동 / 모바일 CDP 핀치 2.56→3.8x / 한 손가락 드래그 팬 모두 PASS |
| 지도 우측 상단 `+` / `−` / `⟲`(초기화) 픽셀 버튼, 최대 3.5~4x | `.zoom-controls` (지도 안쪽 우상단) `#zoomIn` `#zoomOut` `#zoomReset` + 배율 표시 `#zoomLevel` (100%→160%→256%→380%) | + 160%·256% / 최대 **3.8x** / ⟲ → 100%, `tx=ty=0` / 모바일 버튼 34×34px 터치 |
| 드래그·핀치 중 오조작 방지(이동 6px 초과 시 탭 무시) | 포인터 이동 > 6px 또는 핀치 → `suppressClick`으로 캡처 단계에서 클릭 차단 | 드래그 후 구역 패널 안 열림 PASS / 3px 흔들림 탭은 정상 클릭 PASS |
| 확대 시 선명 | SVG 벡터(`path`·`text`·`clipPath`) 그대로 확대, HTML 이름표/핀은 CSS transform 확대(재래스터) | 확대 스크린샷 `live_r2_desktop_zoom256.png`, `live_r2_mobile_zoom256.png` |
| 3) 교전 `⚔️`·미니 게이지를 구역 폴리곤 안으로만 제한 | 구역별 `<clipPath id="clip-zone-{id}">`(구역 path와 동일 `d`) → 교전 클러스터 `<g clip-path="url(#clip-zone-{id})">`. 클러스터는 내접 중심(visual center)·내접 반지름 기반 스케일 티어(소/중/대)로 배치 | 시드 교전 8구역 전부 `hasClip=true` · `clipPath d == zone path d` PASS |
| 4) 대학 이름표를 지도 바깥 여백으로 + 지시선 + 클릭 연결 | 35개 이름표를 지도 밖 밴드에 배치 — 데스크톱: 북 9·남 7·서 6·동 13 / 모바일: 상단 18·하단 17(행 줄바꿈). 각 이름표 ↔ 본진 픽셀 도트 핀(14×14 SVG) 얇은 지시선(`leader-halo`+`leader-line`, `vector-effect:non-scaling-stroke`)으로 연결. 이름표 탭 → 해당 구역 상세 패널 | 이름표 **35/35 지도 내부 겹침 0건**, 서로 겹침 **0쌍**, 프레임 내부 ✓, 지시선 35개 연결 ✓, 이름표 클릭→`신촌·연세권 · 서대문구` 패널 열림 ✓ |
| 이름표 크기(추가 지시 — px 크게/선명) | 데스크톱 15px(높이 34px)·모바일 14px(높이 32px), 크림 흰 카드 + 2px 먹갈 테두리 + 하드섀도 + 학교 상징색 스트립, 잉크 `#1E1A16` (명암비 17:1). 390px에서 한 줄 6개×3행, 360px에서 5개×4행 | 폰트 실측 **15px(데스크톱) / 14px(모바일)** ≥ 14px PASS, 높이 ≥ 30px PASS, 겹침 0 PASS |
| 확대 시 지도 안 자치구·생활권 이름과 교전 상태 유지 | 구역 이름표 45개 자동 배치(폴리곤 내부 적합 검사, 생활권 이름/자치구명). 교전 중엔 클러스터(⚔️+주인 배지+미니 게이지)와 이름표를 줄 수에 맞춰 회피 배치 — 시드 교전 8구역 중 이름표 34개 표시 | 표시 이름표 **34개** / 확대 256% 스크린샷에서 생활권·자치구 이름과 ⚔️ 선명 확인 |

## 3. 2차 라이브 스크린샷 (Vercel URL 실측 · `shots/`)

| 화면 | 파일 |
|---|---|
| 데스크톱 메인 (크림 페이퍼 + 외곽 이름표 + 지시선) | `live_r2_desktop_main.png` |
| 데스크톱 160% / 256% 확대 | `live_r2_desktop_zoom160.png`, `live_r2_desktop_zoom256.png` |
| 데스크톱 이름표 클릭 → 구역 상세 | `live_r2_desktop_badge_zone_panel.png` |
| 데스크톱 구역 상세 / 랭킹 / 로그인 / 문제풀이 | `live_r2_desktop_zone_panel.png`, `live_r2_desktop_rank.png`, `live_r2_desktop_login.png`, `live_r2_desktop_quiz.png` |
| 모바일 메인 (390×844, DPR 2) | `live_r2_mobile_main.png` |
| 모바일 이름표 탭 → 하단 시트 | `live_r2_mobile_badge_panel.png` |
| 모바일 256% 확대 / 핀치 | `live_r2_mobile_zoom256.png`, `live_r2_mobile_pinch.png` |
| 모바일 구역 상세 하단 시트 | `live_r2_mobile_zone_panel.png` |

## 4. 참고 · 한계
- 좁은 구역(서대문 연세권·성북 고려권/성신권·동작 중앙권·마포 서강권·광진 건국권 등)은 폴리곤 안에 ⚔️·배지·미니 게이지가 들어가면 생활권 이름표까지는 자리가 없어 이름표를 숨김(교전 클러스터가 우선). 확대해도 동일 비율이며, 클러스터 안 주인 배지로 소유 학교는 확인 가능.
- 모바일은 지도가 화면 폭을 다 쓰므로 확대 버튼이 지도 오른쪽 가장자리(강동구 일부) 위에 겹쳐 뜸 — 드래그/확대로 비켜 볼 수 있음(지도 앱 관례).
- 지시선은 캔버스 좌표 기준으로 이름표(HTML) 실측 위치에서 계산되므로 폰트 로드·창 크기 변경 때마다 `layoutMap()`이 재계산.

---

# 3차 피드백 반영 — 서울 25개 자치구 굵은 경계선 · 자치구 대표 이름표

- **반영일**: 2026-12-19 (Asia/Seoul) · 커밋 `ffa040e` → main → Vercel 자동 배포
- **라이브**: https://univ-conquest.vercel.app (HTTP 200)
- **검수 스크립트**: `scripts/qa_gu_borders.py` (신규) — 라이브 URL 대상

## 1. 반영 스펙 대조표

| 요구 스펙 | 구현 | 라이브 검증 |
|---|---|---|
| 1) 서울 25개 자치구 굵은 경계선 레이어 — 생활권 분할선 위에 `stroke-width` 2.5~3px · `#2B2520` | `scripts/build_map.py`가 자치구별 생활권 조각 합집합 외곽선 25개(`gu_borders`)를 같은 4px 격자로 생성 → `g.gu-border-layer > path.gu-border` (`fill:none; stroke:#2B2520; stroke-width:3; pointer-events:none; shape-rendering:crispEdges`)를 구역 path 위·이름표 아래에 배치. 자치구 경계와 생활권 경계는 도형 대칭차 최대 5.5unit²(사실상 동일) | `path.gu-border` 25개, computed `stroke-width 3px`·`rgb(43,37,32)`·`pointer-events none` PASS |
| 생활권 분할선은 얇은 선·점선으로 구분 | `#seoulMap path.zone` — `stroke-width:1.15`·`stroke-opacity:.55`·`stroke-dasharray:3.2 2.4`(점선). 선택·보호막·점령 연출 외곽선은 굵은 경계선 위 별도 레이어(`path.zone-outline.selected/.shielded/.flash`)로 이동 | zone `1.15px` < gu-border `3px`, dashed PASS / 보호막(서강)·선택 외곽선 표시 PASS |
| 2) 자치구 이름 25개 전체 — 쪼개진 9개 구(서대문·성북·마포·노원·동대문·동작·광진·종로·서초) 이름이 빠지지 않고 보이게, 대표 라벨 | `text.gu-label` 25개(Galmuri11 700 · `#1E1A16` · 크림 헤일로 `#FFFDF7` 4.6px). 대학 없는 10개 구(강동·강남·영등포·금천·구로·강서·양천·은평·강북·중랑)는 기존 구역 이름표를 대표 라벨로 승격(`data-gu`), 나머지 15개 구는 `GU_LABEL_LAYOUT` 배치표(x, y, 글자크기 14~20)로 고정 배치 — 교전 ⚔️ 클러스터·본진 도트·생활권 이름표와 겹침 0이 되는 자리를 최적화(실측 Galmuri 글자 폭 기준) | 자치구 라벨 25/25 표시 · 9개 분할 구 전부 표시 PASS · 라벨끼리/생활권 이름표/클러스터 배지·게이지/본진 도트 겹침 모두 **0** PASS · 자기 자치구 폴리곤 내부 PASS · 최소 글자크기 14(viewBox) PASS |
| 교전 ⚔️ 클러스터와 겹치지 않게 위치·크림 헤일로 처리 | 위 배치표: 클러스터(배지·미니 게이지) 사각영역·HQ 도트·표시 중인 생활권 이름표를 장애물로 두고 최대 여유 자리 선택. `서대문구` 자리는 겹치던 좁은 `홍은` 생활권 이름표 1개를 양보(`GU_LABEL_SUPPRESS`) | 화면 픽셀 좌표 검사 0건 겹침 PASS |

## 2. 자동 검증 결과 (라이브)

- `scripts/qa_gu_borders.py` — **45 / 45 PASS** (데스크톱 1440×900 · 모바일 390×844)
- `scripts/qa_feedback2.py` — 56 / 56 PASS
- `scripts/qa_live_check.py` — 36 / 36 PASS
- `scripts/test_ui.py` — 27 / 27 PASS
- `scripts/test_logic.py` — 66 / 66 PASS
- 콘솔 에러 0건, 가로 넘침 0건 (1440·390 모두 `scrollWidth == clientWidth`)

## 3. 3차 라이브 스크린샷 (Vercel URL 실측 · `shots/`)

| 화면 | 파일 |
|---|---|
| 데스크톱 메인 (25개 자치구 굵은 경계선 + 구 이름) | `live_r3_desktop_main.png` |
| 데스크톱 160% / 256% 확대 | `live_r3_desktop_zoom160.png`, `live_r3_desktop_zoom256.png` |
| 모바일 메인 100% | `live_r3_mobile_main.png` |
| 모바일 256% 확대 (중앙 / 동쪽 / 서쪽) | `live_r3_mobile_zoom256.png`, `live_r3_mobile_zoom256_east.png`, `live_r3_mobile_zoom256_west.png` |

## 4. 참고 · 한계
- 자치구 대표 라벨은 데스크톱·모바일 같은 viewBox 좌표·글자크기(14~20)를 쓴다. 모바일 100%에서는 지도가 348px 폭이라 글자가 작게 보이고(기존 생활권 라벨과 동일 비율), 256% 확대에서 또렷하게 읽힌다.
- 좁은 4개 구(광진 14 · 성북 15 · 동대문 15 · 동작 15)는 20까지 키우면 클러스터·이름표와 부딪혀 14~15로 두었다. `서대문구`는 `홍은` 생활권 이름표 자리를 대신한다.
- 라벨 배치표는 초기 시드(교전 8구역) 기준이다. 사용자가 공격해 교전 구역이 바뀌면 새 교전 클러스터가 라벨과 겹칠 수 있다(구역 선택 시엔 클러스터가 우선).
