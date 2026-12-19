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
