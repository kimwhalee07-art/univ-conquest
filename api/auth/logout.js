/**
 * 로그아웃 (실서비스)
 * POST /api/auth/logout → 세션·OTP 쿠키 삭제 후 { ok:true }
 */
'use strict';
const A = require('../../lib/auth.js');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST' && req.method !== 'GET') {
    return A.json(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' });
  }
  A.clearSession(req, res);
  return A.json(res, 200, { ok: true });
};
