/* =========================================================
   대학점령 외부 연동 / 광고 슬롯 설정 (js/config.js)
   - ads.enabled = true 로 켜고 provider + unitId(또는 customHtml)만 넣으면
     애드센스 / 카카오 애드핏 / 커스텀 배너가 각 슬롯에 자동 마운트됩니다.
   - 비활성 상태에서는 크림 페이퍼 톤의 얇은 플레이스홀더만 표시합니다.
   ========================================================= */

/* 인증 모드: https 배포(프로덕션·프리뷰)에서는 실서비스(live: 카카오 OAuth + 학교메일 실제 발송),
   localhost/파일에서는 mock(원클릭 테스트 로그인). ?authMode=mock|live 로 강제 가능. */
window.APP_CONFIG = window.APP_CONFIG || (function () {
  var mode = 'mock';
  try {
    var h = window.location.hostname || '';
    if (window.location.protocol === 'https:' && h && h !== 'localhost' && h !== '127.0.0.1') mode = 'live';
  } catch (e) { /* file:// etc. */ }
  return { authMode: mode };
})();

window.UNIV_CONFIG = {
  ads: {
    enabled: false,
    provider: 'adsense', // 'adsense' | 'adfit' | 'custom'
    adsenseClient: '',   // 예: 'ca-pub-0000000000000000'
    slots: {
      sidebar: { unitId: '', width: 320, height: 50, label: 'SPONSORED · AD SLOT' },
      quizResult: { unitId: '', width: 320, height: 50, label: 'SPONSORED · AD SLOT' }
    },
    customHtml: {}
  }
};

window.UnivAds = (function () {
  'use strict';
  var loaded = {};

  function loadScriptOnce(src, attrs) {
    if (loaded[src]) return;
    loaded[src] = true;
    var s = document.createElement('script');
    s.async = true;
    s.src = src;
    if (attrs) Object.keys(attrs).forEach(function (k) { s.setAttribute(k, attrs[k]); });
    document.head.appendChild(s);
  }

  function mount(el, slotKey) {
    if (!el) return;
    var cfg = (window.UNIV_CONFIG && window.UNIV_CONFIG.ads) || {};
    var slot = (cfg.slots && cfg.slots[slotKey]) || { unitId: '', width: 320, height: 50, label: 'SPONSORED · AD SLOT' };
    el.setAttribute('data-ad-provider', cfg.enabled ? (cfg.provider || 'adsense') : 'placeholder');

    if (cfg.enabled) {
      if (cfg.provider === 'adsense' && cfg.adsenseClient && slot.unitId) {
        loadScriptOnce('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(cfg.adsenseClient), { crossorigin: 'anonymous' });
        el.innerHTML =
          '<div class="ad-slot-box live">' +
          '<ins class="adsbygoogle" style="display:block;width:100%;height:' + (slot.height || 50) + 'px" ' +
          'data-ad-client="' + cfg.adsenseClient + '" data-ad-slot="' + slot.unitId + '" data-ad-format="auto" data-full-width-responsive="true"></ins>' +
          '</div>';
        try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) { /* ignore */ }
        return;
      }
      if (cfg.provider === 'adfit' && slot.unitId) {
        el.innerHTML =
          '<div class="ad-slot-box live">' +
          '<ins class="kakao_ad_area" style="display:none;" data-ad-unit="' + slot.unitId + '" ' +
          'data-ad-width="' + (slot.width || 320) + '" data-ad-height="' + (slot.height || 50) + '"></ins>' +
          '</div>';
        loadScriptOnce('https://t1.daumcdn.net/kas/static/ba.min.js');
        return;
      }
      if (cfg.provider === 'custom' && cfg.customHtml && cfg.customHtml[slotKey]) {
        el.innerHTML = '<div class="ad-slot-box live">' + cfg.customHtml[slotKey] + '</div>';
        return;
      }
    }

    el.innerHTML =
      '<div class="ad-slot-box placeholder" role="region" aria-label="광고 영역">' +
      '<span class="ad-tag">AD</span>' +
      '<span class="ad-label">' + (slot.label || 'SPONSORED · AD SLOT') + '</span>' +
      '</div>';
  }

  return { mount: mount };
})();
