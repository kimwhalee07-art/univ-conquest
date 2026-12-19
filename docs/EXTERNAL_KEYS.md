# 실서비스 오픈 시 연결할 외부 키 정리

MVP는 테스트 모드(`window.APP_CONFIG.authMode = 'mock'`)로 동작하며 외부 키가 전혀 필요 없습니다.
아래 키를 Vercel 프로젝트 **Settings → Environment Variables** 에 넣고 `js/auth.js`의 `authMode`를 `'live'`로 바꾸면 됩니다.

## 1. 카카오 로그인 (필수)

| 환경변수 | 어디서 발급 | 메모 |
|---|---|---|
| `KAKAO_REST_API_KEY` | [카카오 개발자 콘솔](https://developers.kakao.com) → 내 애플리케이션 → **앱 키 → REST API 키** | 서버(`/api/auth/kakao`)용. 클라이언트에 노출 금지 |
| `KAKAO_REDIRECT_URI` | 위 콘솔 → 카카오 로그인 → Redirect URI 등록 | 예: `https://univ-conquest.vercel.app/api/auth/kakao-callback` |
| `KAKAO_CLIENT_SECRET` (선택) | 카카오 로그인 → 보안 → Client Secret | 사용 시 활성화 |
| `SESSION_SECRET` | 직접 생성(32바이트 랜덤) | HttpOnly 세션 쿠키 서명용 |

- 카카오 로그인 활성화 + **동의항목**: 닉네임(profile_nickname), 이메일(account_email, 선택)
- 흐름: `GET /api/auth/kakao` → 카카오 authorize → `GET /api/auth/kakao-callback`에서 인가코드→토큰 교환→`/v2/user/me`→세션 쿠키→`/`
- 현재 스텁: `api/auth/kakao.js`(리다이렉트), `api/auth/kakao-callback.js`(토큰 교환 TODO)

## 2. DB · 실시간 동기화 (필수)

| 환경변수 | 어디서 발급 | 메모 |
|---|---|---|
| `SUPABASE_URL` | Supabase 프로젝트 → Project Settings → API | 예: `https://xxxx.supabase.co` |
| `SUPABASE_ANON_KEY` | Supabase → API | 클라이언트 Realtime 구독용 |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → API | **서버 전용**. OTP 해시 저장·유저 upsert |

권장 스키마(최소):
- `zones(id text pk, owner text, shield_until timestamptz, gauges jsonb)`
- `hqs(id text pk, owner text, original_owner text, shield_until timestamptz, gauges jsonb)`
- `schools(id text pk, rank_points int, hq_stolen int)`
- `users(kakao_id text pk, nickname text, school_id text, verified boolean, verified_email text, balance int, daily_saved int, daily_rounds int, gifticon_tickets int, last_reset date)`
- `season(id int, started_at timestamptz, dominion_at timestamptz, ends_at timestamptz)`
- `capture_logs(id bigserial, actor_school text, target_type text, target_id text, amount int, created_at timestamptz)`
- Realtime: `zones`, `hqs`, `schools` 채널 구독 → 현재 MVP의 `UnivGame.load()` 주기 폴링과 `renderAll()`을 구독 콜백으로 교체
- 동시성: 점령 판정(`gauge >= target`)은 Postgres 함수 하나에서 `FOR UPDATE` 트랜잭션으로 처리(막타/연합 방지)

## 3. 학교 메일 인증 메일 발송 (필수)

| 환경변수 | 어디서 발급 | 메모 |
|---|---|---|
| `RESEND_API_KEY` | [Resend](https://resend.com) → API Keys | 6자리 OTP 메일 발송 |
| `MAIL_FROM` | Resend → Domains 에서 인증한 발신 주소 | 예: `대학점령 <no-reply@univconquest.kr>` |
| `OTP_HASH_SECRET` | 직접 생성 | OTP 해시·서명용 |

- 도메인 인증(SPF/DKIM) 필요. 발송 도메인을 `ac.kr`처럼 오인하지 않도록 **발신은 별도 도메인**으로 하고, **수신 확인만 학교 도메인**으로 합니다.
- 현재 스텁: `api/auth/school-otp/send.js`, `api/auth/school-otp/verify.js` (코드 해시 저장·5분 만료·시도 5회 제한 로직 추가)
- 도메인 매칭은 `js/auth.js`의 `SCHOOL_DOMAINS`(35개교) + `*.ac.kr` 와일드카드 + 예외(`skku.edu`, `dongguk.edu`, `korea.edu`) 그대로 사용

## 4. 선택 (운영·품질)

| 항목 | 용도 |
|---|---|
| `UPSTASH_REDIS_REST_URL` / `TOKEN` | OTP 요청 rate-limit, 분산 락 |
| Vercel Analytics / Speed Insights | 트래픽·성능 |
| 도메인(예: `univconquest.kr`) | Vercel Domains 연결 + 카카오 Redirect URI/Resend 발신 도메인 등록 |

## 5. 전환 체크리스트
1. Vercel env 등록 → Redeploy
2. `index.html`에서 `js/auth.js` 앞에 `<script>window.APP_CONFIG={authMode:'live'}</script>` 추가
3. `js/game.js`의 localStorage 저장을 Supabase API 호출로 교체(현재 `load/persist`가 격리 지점)
4. `/api/auth/kakao-callback`, `/api/auth/school-otp/*`, 점령 트랜잭션 함수 구현
5. 카카오·학교 메일 테스트 계정으로 전체 플로우 회귀 테스트(`scripts/test_ui.py` 응용)
