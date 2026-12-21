# 👾 대학점령 (Univ Conquest) — 서울 대학 대항전 픽셀 RPG 땅따먹기 MVP

인서울 35개 대학이 서울 25개 자치구(45개 생활권) 지도 위에서 **10초 3문제**로 점수를 따
공격·방어 포인트를 넣어 서로의 땅과 본진을 뺏고 지키는 실시간 픽셀 도트 RPG 스타일 웹게임입니다.

- **라이브**: https://univ-conquest.vercel.app
- **저장소**: https://github.com/kimwhalee07-art/univ-conquest
- **스택**: 순수 HTML/CSS/JS + 인라인 SVG 지도(외부 지도 API·프레임워크 0) + Vercel 정적 배포(+ `/api` Vercel 서버리스 Functions — 카카오 OAuth·학교메일 OTP)
- **폰트**: Galmuri11(한글 픽셀 폰트, jsDelivr) · Press Start 2P(Google Fonts)

> **인증 모드 안내**: `https://` 배포에서는 **live 모드**로 동작합니다.
> - 카카오 로그인: 카카오 디벨로퍼스 앱 「대학점령」(앱 ID 1703899) REST API 키 OAuth → `GET /api/auth/kakao` → `GET /api/auth/kakao-callback` → HMAC 서명 `uc_session` 쿠키(HttpOnly)
> - 학교 메일 인증: `POST /api/auth/school-otp/send` → Resend(`mail.bossmargin.kr`)로 6자리 코드 **실제 발송**(10분 유효·5회 제한) → `POST /api/auth/school-otp/verify` → 세션에 학교 메일 인증 저장
> - localhost/파일로 열면 `mock` 모드(원클릭 테스트 로그인·화면 표시 코드), `?authMode=mock|live`로 강제 가능
> - 환경변수·키 발급처는 `docs/EXTERNAL_KEYS.md`

---

## 1. 합의 스펙 구현 현황

### 아트 스타일
- [x] 전면 픽셀 도트 RPG 톤: Galmuri11/Press Start 2P, 직각 도트 테두리(`3px solid #2B2520` + 하드 섀도), 픽셀 그림자, 도트 배지, 세그먼트 HP/게이지 바, CRT 스캔라인(실효 0.01~0.02), 격자 배경
- [x] **고전 RPG 지도 톤 크림 페이퍼 색감**(2차 피드백): 배경 `#F4EFE0` · 보조 `#E7DFC8` · 카드 `#FFFDF7/#F7F1E1` · 지도 보드 `#E4DAC2` · 빈 땅 `#FAF5E8` · 테두리 `#2B2520` · 잉크 `#1E1A16` · 보조 텍스트 `#5C5145` — 상단 바·전광판·시즌 타이머·내 상태·전선 피드·구역 패널/하단 시트·랭킹·문제풀이·로그인/인증 모달까지 전면 통일
- [x] 지도 폴리곤을 4px 격자에 스냅한 각진 SVG path (`scripts/build_map.py`, `shape-rendering: crispEdges`)

### 지도 · 구역
- [x] 서울 25개 자치구 공식 GeoJSON(`southkorea/seoul-maps` KOSTAT 2013, Apache-2.0) 기반 SVG 지도 → **45개 구역**
- [x] 대학 2개 이상 자치구는 **보로노이 분할**로 대학별 생활권 구성: 서대문 4 · 성북 6 · 노원 4 · 동대문 3 · 종로 2 · 마포 2 · 동작 3 · 광진 3 · 서초 2 (3개 이상 자치구는 구역 패널에 **"○○구 생활권 선택" 칩**으로 대학별 본진/구역 전환)
- [x] 인서울 4년제 **35개 대학** 본진 배치 (공식 로고 대신 학교 상징색 + 2글자 픽셀 배지)
- [x] **지도 확대·이동**(2차 피드백): 모바일 두 손가락 핀치 + 드래그 팬, PC 마우스 휠/드래그, 우상단 `+` / `−` / `⟲` 픽셀 버튼(최대 3.8x, 배율 표시), 이동 6px 초과 시 탭 무시
- [x] **교전 `⚔️`·미니 게이지 구역 클리핑**(2차 피드백): 구역별 `<clipPath>`로 폴리곤 안쪽에만 표시 + 내접 중심·반지름 기반 3단 스케일
- [x] **대학 이름표 지도 바깥 배치 + 지시선**(2차 피드백): 이름표 35개를 지도 외곽 여백(북 9·남 7·서 6·동 13 / 모바일 상·하단)에 14~15px 폰트로 크게 배치, 본진 픽셀 도트 핀과 얇은 지시선 연결, 이름표 클릭 시 구역 상세 열림. 구역 안 자치구·생활권 이름표는 폴리곤 내부 자동 배치
- [x] **서울 25개 자치구 굵은 경계선**(3차 피드백): 자치구 외곽선 25개를 별도 레이어(`path.gu-border`, `stroke-width:3`, `#2B2520`, `pointer-events:none`)로 생활권 분할선 위에 덧그림 — 생활권 경계는 얇은 점선(`1.15px`, `dasharray 3.2 2.4`, `stroke-opacity .55`). 선택·보호막·점령 연출 외곽선은 굵은 경계선 위 별도 레이어(`path.zone-outline`)
- [x] **자치구 대표 이름표 25개**(3차 피드백): `text.gu-label`(Galmuri11 700 · 잉크 `#1E1A16` · 크림 헤일로 `#FFFDF7` 4.6px) — 대학 없는 10개 구는 기존 구역 이름표를 대표 라벨로 승격, 나머지 15개 구는 배치표(`GU_LABEL_LAYOUT`)로 교전 ⚔️ 클러스터·본진 도트·생활권 이름표를 피해 배치. 쪼개진 9개 구(`서대문구`·`성북구`·`마포구`·`노원구`·`동대문구`·`동작구`·`광진구`·`종로구`·`서초구`) 이름이 지도 위에서 빠지지 않음
- [x] **초기 시드 8개 구역** 점령·교전 상태 + 지도 위 **⚔️ 칼 부딪힘 픽셀 애니메이션 + 미니 게이지 막대** (7개 교전 + 1개 보호막)
  - 신촌·연세권, 안암·고려권(+본진), 관악·서울대권(+본진), 혜화·성균관권(+본진), 신수·서강권(🛡 보호막 1시간 24분), 화양·건국권(+본진), 흑석·중앙권(+본진), 돈암·성신권(고려대가 성신여대 본진 점령 → 재탈환 300P 도전 중)

### 레이아웃
- [x] 메인: 실시간 서울 대학 지도 / 우측(모바일 하단 고정 바): **`[⚔️ 문제 풀기]`** 버튼
- [x] 상단: **픽셀 전광판 배너**(본진 점령 시 속보 등재·흔들림 연출) + **시즌 카운트다운**("전 구역 점령 후 72시간" · 전 구역 점령 시 실시간 72:00:00 카운트다운 → 종료 시 시즌 리셋) + **`[🏆 랭킹]`** 토글 패널(순위·배지·총점·점령 구역·뺏은 본진)

### 점령 · 방어 · 배점 (학교별 독립 게이지 레이스)
| 대상 | 목표 | 점령/탈환 보너스 | 비고 |
|---|---|---|---|
| 빈 일반 땅 | **100P** | 랭킹 **+1** | |
| 소유된 일반 땅 | **200P** | 랭킹 **+3** | 다른 학교 게이지 전부 0 초기화 |
| 남의 학교 본진 | **2,000P** | 랭킹 **+10** + **전광판 속보** | HP 2,000 − 최상위 공격 게이지 |
| 뺏긴 본진 재탈환 | 원래 주인 한정 **300P** | +5 (MVP 보너스) | 복구 즉시 **HP 2,000 풀 회복** |
| 방어 | 주인 학교 전용 | — | 공격 1위 학교부터 순서대로 게이지 차감·저지 |

- [x] 점령 순간: 구역이 학교 색으로 차오르며(transition) 배지 등장 + `점령!` 팝업, 모든 공격 게이지 0 초기화, **2시간 보호막** 쿨타임
- [x] 구역 상세 패널: 현재 주인 · 보호막 카운트다운 · **학교별 독립 게이지 가로 막대그래프** · HP 바 · 위기 경보 · **`[⚔️ 공격 포인트 넣기]` / `[🛡️ 방어 포인트 넣기]`**

### 10초 3문제 엔진
- [x] `[문제 풀기]` → **난이도 1회 선택**(🔥 상 30점 / ⚡ 중 20점 / 🌱 하 10점) → **3·2·1 카운트다운(3초)** → **10초 타이머 3문제**
- [x] 장르 혼합 랜덤 출제:
  1. 초스피드 암산(무한 생성, 난이도별 사칙연산·퍼센트)
  2. 순발력 뇌지컬 퍼즐(스트룹 색깔·다른 글자 찾기 3×3·화살표 방향, 무한 생성)
  3. 초단문 맞춤법·어휘 2지선다 **37문항**
  4. 초단문 상식 4지선다 **42문항**

### 3단계 로그인 · 인증
| 단계 | 하루 판 수 | 보유 상한 | 기프티콘 | 비고 |
|---|---|---|---|---|
| 비로그인 | 3판 체험 | 저장 불가(누적 후 로그인 시 일괄 반영) | ✗ | 3판 소진 시 카카오 로그인 유도 |
| 카카오(미인증) | 3판 (테스트 중 무제한) | 300P | ✗ | 내 학교 선택 가능 |
| 카카오 + 학교메일 인증 | 5판 (테스트 중 무제한) | 400P | 🎁 응모권 1장 | `*.ac.kr` + `skku.edu`/`dongguk.edu`/`korea.edu` 예외, 도메인→학교 자동 매칭 |

- [x] `js/auth.js`: OAuth/OTP 핸들러 인터페이스(`loginWithKakao`, `sendSchoolCode`, `verifySchoolCode`, `matchSchool`) + Mock/Live 프로바이더 스위치
- [x] `api/auth/*`: Vercel 서버리스 Functions 실구현 — 카카오 OAuth(`kakao.js`·`kakao-callback.js`·`me.js`·`logout.js`), 학교메일 OTP(`school-otp/send.js`·`verify.js`, Resend 실제 발송·10분 만료·5회 제한·30초 쿨다운), 공통 헬퍼 `lib/auth.js`(HMAC 서명 세션/OTP 쿠키·학교 도메인 매칭)
- [x] 데모 초기화(로그인 모달 하단) — 시드 상태로 되돌리기

## 2. 폴더 구조

```
univ_conquest/
├─ index.html               메인 화면(지도·사이드바·패널·모달)
├─ css/style.css            픽셀 RPG 스타일 + 반응형(1440×900 / 390×844)
├─ js/map_data.js           자동 생성: 45개 구역 SVG path·중심·35개 대학 좌표
├─ js/questions.js          문제 은행(암산·퍼즐 무한 생성 + 맞춤법 37 + 상식 42)
├─ js/auth.js               인증 어댑터(Mock/Live) · 학교 도메인 자동 매칭
├─ js/game.js               게임 엔진(상태·규칙·점령/방어·랭킹·시즌·localStorage)
├─ js/quiz.js               10초 3문제 UI 엔진
├─ js/app.js                UI 렌더·이벤트·모달·연출
├─ api/auth/…               실서비스 연동용 OAuth/OTP 서버리스 스텁
├─ scripts/build_map.py     GeoJSON → 보로노이 분할 → 픽셀 SVG path 생성 (+ 자치구 경계선 25개)
├─ scripts/qa_flow.py       화면 플로우 스크린샷 + 콘솔/넘침 점검
├─ scripts/qa_feedback2.py  2차 피드백 검수 (크림 페이퍼·확대/이동·클리핑·외곽 이름표)
├─ scripts/qa_gu_borders.py 3차 피드백 검수 (자치구 굵은 경계선·자치구 대표 이름표)
├─ scripts/test_logic.py    규칙·한도·인증 로직 자동 테스트 66개
├─ scripts/test_ui.py       UI 플로우·모바일 실제 탭 자동 테스트 27개
├─ data/seoul_geo.json      원본 GeoJSON(출처: southkorea/seoul-maps, Apache-2.0)
├─ docs/EXTERNAL_KEYS.md    실서비스 오픈 시 연결할 외부 키·환경변수 정리
└─ docs/MVP_SPEC_CHECK.md   스펙 체크리스트 & 검증 결과
```

## 3. 로컬 실행 · 테스트

```bash
cd work/univ_conquest
python3 -m http.server 8765            # http://127.0.0.1:8765/index.html
# 지도 데이터 재생성(선택): python3 scripts/build_map.py
# 로직 테스트: LD_LIBRARY_PATH=/workspace/.libs PLAYWRIGHT_BROWSERS_PATH=/workspace/.pw-browsers python3 scripts/test_logic.py
```

## 4. MVP 한계 및 다음 단계
- 상태는 브라우저 `localStorage` 기준(싱글 브라우저 데모). 다중 사용자 실시간 동기화는 Supabase(Postgres + Realtime) 연결이 필요합니다. → `docs/EXTERNAL_KEYS.md`
- 카카오 로그인·학교 메일 발송은 테스트 모드입니다(Mock). 실키 연결 지점은 `js/auth.js`와 `api/auth/*`에 준비되어 있습니다.
- 지도 경계는 2013 KOSTAT 단순화 GeoJSON 기반이며, 대학 좌표는 캠퍼스 대표 좌표(근사)입니다.
- 랭킹 시드 점수는 데모용 초기값이며, 실제 점령·탈환·방어가 즉시 반영됩니다.

## 5. 문제 중복 출제 방지 · 가이드/정책 페이지 (2026-12-21)

### 중복 방지 엔진 (`js/questions.js`)
- **정적 문제(어문·상식·논리)**: 장르·난이도별 셔플 덱을 `localStorage`(`univ_conquest_qdedupe_v2`)에 저장. 덱을 한 바퀴 다 소진하기 전에는 재출제 0건. 해당 난이도의 정적 문제를 전부 소진했을 때만 덱을 새로 셔플하며, 직전 마지막 N개(`STATIC_COOL=12`)는 새 덱 맨 뒤로 배치한다. 소진된 장르는 동적 장르(수리·수열)로 대체.
- **동적 문제(수리·수열)**: 정규화 키(질문+정답 텍스트 해시)를 장르·난이도별 최근 800개, 전역 최근 500개까지 기억해 동일·연속 패턴을 회피. 숫자 범위·패턴 조합을 넓혀(예: 퍼센트·할인 역산·시계 각도·알파벳 수열) 고유 문제 공간을 확장.
- **한 판 내 중복 0건**: 3문제는 서로 다른 장르 + 같은 판 사용 프롬프트 재검사.
- 검증: `node scripts/sim_quiz_dedupe.js` — 100판(300문제)·500문제 연속·무작위 난이도 100판×10회·단일 난이도 100판×3·새로고침 재로드·장기 스트레스(400판×3) 모두 중복 0건(정적 풀 소진 전).

### 가이드·정책 페이지
- `?` 버튼(상단) → 게임 가이드 모달(게임 규칙·점수/상한 계산·서울 25개 구 거점·중복 방지·FAQ, `/guide.html`과 동일 콘텐츠)
- 정적 페이지: `guide.html`(게임 가이드, 2,000자+), `about.html`(서비스 소개), `privacy.html`(개인정보처리방침), `terms.html`(이용약관) — 공용 `css/pages.css`(크림·네이비)
- 메인 하단 1줄 푸터: 서비스 소개 · 이용약관 · 개인정보처리방침 · 게임 가이드
- 로그인 모달: 카카오 로그인·학교메일 인증 버튼 아래 "진행 시 이용약관 및 개인정보처리방침에 동의하게 됩니다" 한 줄 고지(링크 포함, 체크박스 없음)
- 검증: `python3 scripts/qa_dedupe_pages.py` (HTTP 200·모달·푸터·고지·브라우저 내 중복 0·콘솔 에러 0·모바일/PC 레이아웃)

## 6. Supabase 영구 저장 · 대학 1회 확정 · 학교 도메인 자동 고정 (2026-12-21)

- **계정 영구 저장 (`uc_users`)**: Supabase `stealth-ta-db`(ref `todmjxjijkskrelkdnaz` 대신 실제 ref `todmjxjijkskrelkdnaz`, ap-northeast-2) 내 독립 테이블 `public.uc_users` — SQL `supabase/uc_users.sql`. 카카오 로그인 시 `kakao_id` 기준 조회/생성, 다른 기기에서 같은 카카오로 로그인해도 소속 대학·학교메일 인증·포인트·기여도·퀴즈 횟수·응모권 상태가 그대로 복원됩니다.
- **API**: `GET /api/auth/me`(DB 상태 반환) · `POST /api/user/school`(소속 대학 1회 확정, `school_locked=true`, 이후 변경 409) · `GET/POST /api/user/state`(포인트 상한 클램프·기여도/퀴즈 단조 증가·응모권 유지) · `api/auth/school-otp/send|verify`(확정된 소속 대학 도메인만 허용, 1메일=1계정 409 `EMAIL_IN_USE`).
- **참여 게이트**: 로그인 미완료 또는 `school_locked=false`면 `문제 풀기`·지도 `공격/방어 포인트 투입`이 로그인/대학 확정 모달로 차단됩니다. 지도·랭킹·가이드 구경은 가능. 대학 확정 후에는 상단·지도 어디에서도 학교가 바뀌지 않습니다.
- **도메인 자동 고정**: 대학 확정 후 학교 메일 인증은 아이디(학번)만 입력하면 `@{소속 대학 도메인}`이 뒤에 고정 표기됩니다. 복수 도메인 대학(`korea`: korea.ac.kr/korea.edu, `skku`: skku.edu/skku.ac.kr)은 그 학교 공식 도메인 2개 중에서만 선택 가능하며, 35개 대학 전수 도메인 매핑을 점검했습니다.
- **검증**: `node scripts/test_auth_api.js`(44 checks, 카카오·Resend·Supabase REST 스텁) · `python3 scripts/qa_school_gate.py`(mock UI 20 checks) · `python3 scripts/test_logic.py`(83/83) · `python3 scripts/qa_ipad_fit.py`.
