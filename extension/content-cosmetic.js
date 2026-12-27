// AX AdBlock Companion — Safe Cosmetic Filtering (No TLS interception)
(() => {
  const AD_SELECTORS = [
    '.adsbygoogle',
    '[id^="google_ads_iframe"]',
    '[id^="div-gpt-ad"]',
    'iframe[src*="doubleclick.net"]',
    'iframe[src*="googlesyndication.com"]',
    '[data-ad-slot]',
    '.taboola-widget',
    '.outbrain-widget',
  ];

  function applyCosmeticRules(enabled, allowlist) {
    if (!enabled) return;
    const host = location.hostname.toLowerCase();
    if (allowlist.some((d) => host === d || host.endsWith('.' + d))) return;

    const styleId = 'ax-adblock-cosmetic-style';
    if (!document.getElementById(styleId)) {
      const style = document.createElement('style');
      style.id = styleId;
      style.textContent = `${AD_SELECTORS.join(', ')} { display: none !important; visibility: hidden !important; }`;
      (document.head || document.documentElement).appendChild(style);
    }

    let hiddenCount = 0;
    document.querySelectorAll(AD_SELECTORS.join(', ')).forEach((el) => {
      if (el.getAttribute('data-ax-hidden') !== '1') {
        el.setAttribute('data-ax-hidden', '1');
        hiddenCount += 1;
      }
    });
    if (hiddenCount > 0 && chrome?.storage?.local) {
      chrome.storage.local.get({ cosmeticHidden: 0 }, (res) => {
        chrome.storage.local.set({ cosmeticHidden: (res.cosmeticHidden || 0) + hiddenCount });
      });
    }
  }

  if (chrome?.storage?.local) {
    chrome.storage.local.get({ enabled: true, allowlist: [] }, (res) => {
      applyCosmeticRules(Boolean(res.enabled), Array.isArray(res.allowlist) ? res.allowlist : []);
    });
  }
})();
