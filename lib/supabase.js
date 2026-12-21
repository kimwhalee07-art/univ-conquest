/* =========================================================
   대학점령 — Supabase PostgREST 헬퍼 (Vercel Node.js Functions, CJS)
   - 환경변수: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
   - 테이블: public.uc_users (stealth-ta-db 프로젝트 내 독립 테이블)
   - 서버 전용 service/secret key 로만 접근(RLS 활성 · anon 권한 없음)
   ========================================================= */
'use strict';

function config() {
  var url = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  var key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '');
  return { url: url, key: key };
}

function isConfigured() {
  var c = config();
  return !!(c.url && c.key);
}

function dbError(message, status, body) {
  var e = new Error(message || 'DB_ERROR');
  e.status = status || 500;
  e.body = body;
  return e;
}

async function rest(path, opts) {
  opts = opts || {};
  var c = config();
  if (!c.url || !c.key) throw dbError('SUPABASE_NOT_CONFIGURED', 503);
  var headers = {
    'apikey': c.key,
    'Authorization': 'Bearer ' + c.key,
    'Accept': 'application/json'
  };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.prefer) headers['Prefer'] = opts.prefer;
  var resp;
  try {
    resp = await fetch(c.url + '/rest/v1/' + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
    });
  } catch (e) {
    throw dbError('DB_NETWORK', 502, String(e && e.message));
  }
  var text = '';
  try { text = await resp.text(); } catch (e) { text = ''; }
  var data = null;
  if (text) {
    try { data = JSON.parse(text); } catch (e) { data = text; }
  }
  if (!resp.ok) {
    var err = dbError('DB_HTTP_' + resp.status, resp.status, data);
    err.code = data && typeof data === 'object' ? data.code : undefined;
    throw err;
  }
  return data;
}

function rowToUser(row) {
  if (!row) return null;
  return {
    kakaoId: String(row.kakao_id),
    nickname: row.nickname || '카카오 학우',
    profileImage: row.profile_image || null,
    schoolId: row.school_id || null,
    schoolLocked: !!row.school_locked,
    verified: !!row.verified,
    verifiedEmail: row.verified_email || null,
    verifiedDomain: row.verified_domain || null,
    verifiedSchool: row.verified ? (row.school_id || null) : null,
    points: Number(row.points) || 0,
    totalContributed: Number(row.total_contributed) || 0,
    quizCount: Number(row.quiz_count) || 0,
    ticketClaimed: !!row.ticket_claimed,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
    db: true
  };
}

async function getUser(kakaoId) {
  var id = encodeURIComponent(String(kakaoId));
  var rows = await rest('uc_users?kakao_id=eq.' + id + '&select=*');
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

/* 카카오 로그인 시 조회/생성 — 기존 행이 있으면 닉네임·프로필만 갱신 */
async function upsertUser(profile) {
  var row = {
    kakao_id: String(profile.kakao_id),
    nickname: profile.nickname || '카카오 학우',
    profile_image: profile.profile_image || null
  };
  var rows = await rest('uc_users?on_conflict=kakao_id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=representation',
    body: row
  });
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

async function patchUser(kakaoId, patch) {
  var id = encodeURIComponent(String(kakaoId));
  var body = Object.assign({}, patch);
  var rows = await rest('uc_users?kakao_id=eq.' + id, {
    method: 'PATCH',
    prefer: 'return=representation',
    body: body
  });
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

/* 1메일=1계정 — verified_email은 항상 소문자로 저장한다 */
async function findVerifiedEmailOwner(email) {
  var e = encodeURIComponent(String(email || '').trim().toLowerCase());
  var rows = await rest('uc_users?verified_email=eq.' + e + '&select=kakao_id,verified_email');
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

module.exports = {
  config,
  isConfigured,
  rest,
  rowToUser,
  getUser,
  upsertUser,
  patchUser,
  findVerifiedEmailOwner
};
