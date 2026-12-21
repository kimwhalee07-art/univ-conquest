# 외부 연동 키·환경변수 정리 (2026-12-21 실서비스 인증 연동 반영)

`https://` 배포에서는 `js/config.js`의 `window.APP_CONFIG.authMode`가 자동으로 `live`로 잡힙니다.
(localhost·파일은 `mock`. `?authMode=mock` / `?authMode=live`로 강제 가능)

## 0. 현재 Vercel 프로덕션 환경변수 (프로젝트 `univ-conquest`)

| 환경변수 | 값 출처 | 메모 |
|---|---|---|
| `KAKAO_REST_API_KEY` | 카카오 디벨로퍼스 앱 「대학점령」(ID 1703899) → 플랫폼 키 → REST API 키 | 서버 전용 |
| `KAKAO_CLIENT_SECRET` | 위 앱 → REST API 키 → 카카오 로그인 클라이언트 시크릿(활성) | 토큰 교환 시 필수 |
| `KAKAO_REDIRECT_URI` | `https://univ-conquest.vercel.app/api/auth/kakao-callback` | 카카오 콘솔 REST 키에 등록됨 |
| `SESSION_SECRET` | 32바이트 랜덤 hex | `uc_session` 쿠키 HMAC 서명 |
| `OTP_SECRET` | 32바이트 랜덤 hex | `uc_otp` OTP 해시·서명 |
| `RESEND_API_KEY` | Resend → API Keys → `univ-conquest`(권한 Sending access) | 학교메일 OTP 발송 |
| `MAIL_FROM` | `대학점령 <no-reply@mail.bossmargin.kr>` | Resend verified 도메인 |
| `SUPABASE_URL` | `https://todmjxjijkskrelkdnaz.supabase.co` | Supabase `stealth-ta-db` (ap-northeast-2 / Seoul) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys → Secret key (vault `UNIV_SUPABASE_SERVICE_ROLE_KEY`) | 서버 전용 — `uc_users` 테이블 접근 |

키 값은 Pickle vault(`UNIV_KAKAO_REST_API_KEY`, `UNIV_KAKAO_CLIENT_SECRET`, `UNIV_SESSION_SECRET`, `OTP_SECRET`, `RESEND_API_KEY`)에 보관.
(2026-12-21: 기존 「캠팟」 앱 1579090은 그대로 두고, 동의 화면에 「대학점령」이 뜨도록 전용 앱을 새로 만들어 키를 교체함)

## 1. 카카오 로그인 (live)

- 앱: 「대학점령」 · 앱 ID **1703899** · Owner 민우(카카오계정 minwoo183183@gmail.com) · 카테고리 엔터테인먼트 · 대표 도메인 `https://univ-conquest.vercel.app`
  - 2026-12-21 신규 생성. 기존 「캠팟」(1579090)은 다른 서비스용으로 그대로 유지.
- 설정: 카카오 로그인 **사용 ON**, 동의항목 `profile_nickname`·`profile_image`(필수).
  - `account_email`은 비즈 앱이 아니어서 권한 없음 → 이메일은 학교메일 인증에서 별도 수집.
- REST API 키에 리다이렉트 URI `https://univ-conquest.vercel.app/api/auth/kakao-callback` 등록.
- 클라이언트 시크릿: 활성(키 발급 시 기본 ON).
- 흐름:
  1. `GET /api/auth/kakao` → `state` 쿠키(`uc_oauth_state`) 심고 `kauth.kakao.com/oauth/authorize`로 302
  2. 카카오 로그인·동의 → `GET /api/auth/kakao-callback?code&state`
     - state 쿠키 검증 → `POST kauth.kakao.com/oauth/token`(client_secret 포함) → `GET kapi.kakao.com/v2/user/me`
     - `uc_session`(HttpOnly·SameSite=Lax·Secure·30일) HMAC-SHA256 서명 쿠키 발급 → `/?login=kakao`로 302
  3. 프론트가 `GET /api/auth/me`로 세션 복원 → `UnivGame.applySession()`으로 로컬 상태 반영
  4. `POST /api/auth/logout` → 세션·OTP 쿠키 삭제
- 세션 쿠키 payload: `{k: kakao id, n: nickname, p: profileImage, v: verified, e: verifiedEmail, d: verifiedDomain, s: verifiedSchool, iat, exp}`
- 실패 시 `/?login=error&reason=state|token|user|kakao_denied` 로 302.

## 2. 학교 메일 인증 (live)

- 도메인 검증: `js/auth.js`의 `SCHOOL_DOMAINS`(35개교) + `*.ac.kr` 와일드카드 + 예외(`skku.edu`, `dongguk.edu`, `korea.edu`) — 서버 `lib/auth.js`에 동일 규칙.
- 발송: Resend 도메인 `mail.bossmargin.kr` (발신 `대학점령 <no-reply@mail.bossmargin.kr>`)
  - Cloudflare(`bossmargin.kr`) DNS: TXT `resend._domainkey.mail`(DKIM), CNAME `rsend.mail`→`rsend-apne1.forge.rmta.net`, CNAME `send.mail`→`send.forge.rmta.net` (모두 DNS only)
  - Resend 상태 verified (2026-12-21)
- `POST /api/auth/school-otp/send` `{email}`
  - 카카오 로그인 세션 필수 → 6자리 코드(`crypto.randomInt`) → 10분 유효
  - `uc_otp` 쿠키 = HMAC 서명 토큰 `{e, s, d, w, n(nonce), h(HMAC(OTP_SECRET, email|code|nonce)), t(시도), exp}`
  - 쿨다운 30초(쿠키 `uc_otp_cd` + 인메모리 레이트리밋: 메일당 시간당 5회, IP당 시간당 30회)
- `POST /api/auth/school-otp/verify` `{email, code}`
  - 만료·이메일 일치·시도 5회 제한 확인 → 해시 timingSafeEqual 비교
  - 성공 시 `uc_users`에 `verified=true, verified_email, verified_domain` 영구 저장 + `uc_session` 갱신 → `{ok:true, match:{valid, schoolId, domain, wildcard:false}}`
  - 서버에서 **DB에 확정된 소속 대학(`school_id`, `school_locked=true`)의 도메인만** 발송·인증 허용, 이미 다른 `kakao_id`에 쓰인 `verified_email`은 409 `EMAIL_IN_USE`(1메일=1계정)

## 2-1. Supabase 영구 저장 (`uc_users`)

- 프로젝트: `stealth-ta-db` (ref `todmjxjijkskrelkdnaz`, ap-northeast-2 / Seoul, Free) — kimwhalee07@gmail.com 무료 슬롯 2/2 사용 중이라 같은 프로젝트에 **충돌 없는 독립 테이블** `public.uc_users`로 운용(스키마: `supabase/uc_users.sql`).
- RLS 활성 · anon/authenticated 권한 회수 · service_role(secret key)만 접근. Vercel 환경변수 `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` 등록.
- 컬럼: `kakao_id`(PK text), `nickname`, `profile_image`, `school_id`, `school_locked`, `verified`, `verified_email`(대소문자 무시 유니크, 1메일=1계정), `verified_domain`, `points`, `total_contributed`, `quiz_count`, `ticket_claimed`, `created_at`, `updated_at`.
- API:
  - `GET /api/auth/me` — 세션 + `uc_users` 조회 후 대학·인증·포인트·기여도·퀴즈 횟수·응모권 상태 반환(다른 기기 로그인 시 그대로 복원)
  - `POST /api/user/school` `{schoolId}` — 소속 대학 **1회 확정**(`school_id` + `school_locked=true`). 이미 확정된 계정의 다른 학교 요청은 409 `SCHOOL_LOCKED`
  - `GET/POST /api/user/state` — 포인트(미인증 300 / 인증 400 상한 클램프)·`total_contributed`·`quiz_count`(단조 증가)·`ticket_claimed` 동기화
  - `api/auth/kakao-callback.js` — 카카오 로그인 시 `uc_users` 조회/생성 후 세션 발급
- 프론트 게이트: 로그인하지 않았거나 `school_locked=false`면 `문제 풀기`·`지도 점령 투입`이 모달로 차단됨(지도·랭킹·가이드 구경은 가능). 대학 확정 후에는 변경 불가.
- 학교 메일 인증 UI: 아이디(학번)만 입력하면 확정된 소속 대학 도메인이 자동으로 붙는다(`korea`·`skku`는 공식 도메인 2개 중 선택).

## 3. 아직 미연동 (다음 단계)

| 항목 | 메모 |
|---|---|
| 응모권 자동 응모·개인정보 수집 동의 | 보류(사용자 지시로 맨 마지막) |
| 서버 점령/랭킹 실시간 동기화 | 현재 점령 상태는 여전히 브라우저 localStorage(계정·대학·인증·포인트·기여도만 DB 영구 저장) |
| 애드센스 | `js/config.js` `UNIV_CONFIG.ads` 에 `adsenseClient`·`slot.unitId` 넣고 `enabled:true`. `ads.txt`는 publisher ID 발급 후 루트에 정적 파일로 추가(현재 404). |
