/* =========================================================
   대학점령 인증 어댑터 (OAuth / OTP 핸들러 인터페이스)

   - MVP(test) 모드: 카카오 원클릭 테스트 로그인 + 화면에 표시되는
     테스트용 6자리 학교메일 코드로 전체 플로우를 체험.
   - 실서비스 연동 시: window.APP_CONFIG.authMode = 'live' 로 바꾸고
     /api/auth/kakao, /api/auth/school-otp (Vercel Functions)에
     KAKAO_REST_API_KEY / RESEND_API_KEY 를 연결하면 된다.
     (자세한 내용은 docs/EXTERNAL_KEYS.md 참고)
   ========================================================= */
window.UnivAuth = (function () {
  'use strict';

  var CONFIG = window.APP_CONFIG || { authMode: 'mock' };

  var SCHOOL_DOMAINS = {
    snu: ['snu.ac.kr'],
    yonsei: ['yonsei.ac.kr'],
    korea: ['korea.ac.kr', 'korea.edu'],
    sogang: ['sogang.ac.kr'],
    ewha: ['ewha.ac.kr'],
    skku: ['skku.edu', 'skku.ac.kr'],
    hanyang: ['hanyang.ac.kr'],
    cau: ['cau.ac.kr'],
    kyunghee: ['khu.ac.kr'],
    hufs: ['hufs.ac.kr'],
    uos: ['uos.ac.kr'],
    konkuk: ['konkuk.ac.kr'],
    dongguk: ['dongguk.edu'],
    hongik: ['hongik.ac.kr'],
    kookmin: ['kookmin.ac.kr'],
    soongsil: ['ssu.ac.kr'],
    sejong: ['sejong.ac.kr'],
    kwangwoon: ['kw.ac.kr'],
    myongji: ['mju.ac.kr'],
    sangmyung: ['smu.ac.kr'],
    seoultech: ['seoultech.ac.kr'],
    swu: ['swu.ac.kr'],
    sungshin: ['sungshin.ac.kr'],
    sookmyung: ['sookmyung.ac.kr'],
    duksung: ['duksung.ac.kr'],
    dongduk: ['dongduk.ac.kr'],
    sahmyook: ['sahmyook.ac.kr'],
    seokyeong: ['skuniv.ac.kr'],
    hansung: ['hansung.ac.kr'],
    catholic: ['catholic.ac.kr'],
    knsu: ['knsu.ac.kr'],
    chugye: ['chugye.ac.kr'],
    snue: ['snue.ac.kr'],
    chongshin: ['chongshin.ac.kr'],
    puts: ['puts.ac.kr']
  };

  // *.ac.kr 외에 예외적으로 학교 메일로 인정하는 도메인
  var EXTRA_DOMAINS = ['skku.edu', 'dongguk.edu', 'korea.edu', 'snu.ac.kr', 'yonsei.ac.kr'];

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function isEmailShape(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  /* 학교 도메인 자동 매칭
     -> {valid, schoolId|null, domain, wildcard} */
  function matchSchool(email) {
    var e = normalizeEmail(email);
    if (!isEmailShape(e)) return { valid: false, reason: '이메일 형식을 확인해 주세요.' };
    var domain = e.split('@')[1];
    var ids = Object.keys(SCHOOL_DOMAINS);
    for (var i = 0; i < ids.length; i++) {
      var list = SCHOOL_DOMAINS[ids[i]];
      for (var j = 0; j < list.length; j++) {
        var d = list[j];
        if (domain === d || domain.slice(-(d.length + 1)) === '.' + d) {
          return { valid: true, schoolId: ids[i], domain: domain, wildcard: false };
        }
      }
    }
    if (domain.slice(-6) === '.ac.kr' || EXTRA_DOMAINS.indexOf(domain) >= 0) {
      return { valid: true, schoolId: null, domain: domain, wildcard: true };
    }
    return { valid: false, reason: '학교 메일(*.ac.kr · skku.edu 등)만 인증할 수 있어요.' };
  }

  /* ---------- 테스트(MVP)용 프로바이더 ---------- */
  var pendingOtp = null; // { email, code, expiresAt, match }

  var MockProvider = {
    mode: 'mock',
    name: 'mock',
    async loginWithKakao() {
      await new Promise(function (r) { setTimeout(r, 120); });
      return {
        ok: true,
        provider: 'kakao',
        user: { id: 'kakao-test-' + Math.random().toString(36).slice(2, 8), nickname: '체험 학우' }
      };
    },
    async sendSchoolCode(email) {
      var match = matchSchool(email);
      if (!match.valid) return { ok: false, error: match.reason || '학교 메일이 아니에요.' };
      var code = String(Math.floor(100000 + Math.random() * 900000));
      pendingOtp = { email: normalizeEmail(email), code: code, expiresAt: Date.now() + 5 * 60 * 1000, match: match };
      return { ok: true, testMode: true, testCode: code, match: match, expiresAt: pendingOtp.expiresAt };
    },
    async verifySchoolCode(email, code) {
      var e = normalizeEmail(email);
      var c = String(code || '').replace(/\D/g, '');
      if (!pendingOtp || pendingOtp.email !== e) return { ok: false, error: '먼저 인증코드를 받아 주세요.' };
      if (Date.now() > pendingOtp.expiresAt) return { ok: false, error: '코드가 만료됐어요. 다시 받아 주세요.' };
      if (c.length !== 6) return { ok: false, error: '6자리 코드를 입력해 주세요.' };
      if (c !== pendingOtp.code) return { ok: false, error: '코드가 일치하지 않아요.' };
      var match = pendingOtp.match;
      pendingOtp = null;
      return { ok: true, match: match };
    },
    async logout() { return { ok: true }; }
  };

  /* ---------- 실서비스(live) 프로바이더 골격 ----------
     서버(Vercel Functions)와 연결할 때 아래 주소를 구현한다.
     - GET  /api/auth/kakao            -> 카카오 authorize URL로 302 리다이렉트
     - GET  /api/auth/kakao/callback   -> 토큰 교환 후 세션 쿠키 발급
     - POST /api/auth/school-otp/send  -> { email } 메일 발송(Resend)
     - POST /api/auth/school-otp/verify-> { email, code } 검증
  */
  var LiveProvider = {
    mode: 'live',
    name: 'live',
    async loginWithKakao() {
      window.location.href = '/api/auth/kakao';
      return { ok: true, redirecting: true };
    },
    async sendSchoolCode(email) {
      var match = matchSchool(email);
      if (!match.valid) return { ok: false, error: match.reason };
      var res = await fetch('/api/auth/school-otp/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizeEmail(email) })
      });
      return res.json();
    },
    async verifySchoolCode(email, code) {
      var res = await fetch('/api/auth/school-otp/verify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizeEmail(email), code: String(code || '').replace(/\D/g, '') })
      });
      return res.json();
    }
  };

  return {
    config: CONFIG,
    provider: CONFIG.authMode === 'live' ? LiveProvider : MockProvider,
    matchSchool: matchSchool,
    normalizeEmail: normalizeEmail,
    SCHOOL_DOMAINS: SCHOOL_DOMAINS,
    KAKAO_AUTHORIZE_URL: 'https://kauth.kakao.com/oauth/authorize'
  };
})();
