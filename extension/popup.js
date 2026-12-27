const statusEl = document.getElementById('status');
const hiddenEl = document.getElementById('hidden');
const toggleBtn = document.getElementById('toggle');
const allowBtn = document.getElementById('allowSite');

function render(enabled, hidden) {
  statusEl.textContent = enabled ? 'Enabled' : 'Paused';
  hiddenEl.textContent = String(hidden || 0);
  toggleBtn.textContent = enabled ? 'Turn Off' : 'Turn On';
  toggleBtn.className = enabled ? '' : 'off';
}

chrome.storage.local.get({ enabled: true, cosmeticHidden: 0, allowlist: [] }, (res) => {
  render(Boolean(res.enabled), res.cosmeticHidden || 0);
});

toggleBtn.addEventListener('click', () => {
  chrome.storage.local.get({ enabled: true, cosmeticHidden: 0 }, (res) => {
    const next = !res.enabled;
    chrome.storage.local.set({ enabled: next }, () => {
      chrome.declarativeNetRequest.updateEnabledRulesets(
        next ? { enableRulesetIds: ['ax_core_rules'] } : { disableRulesetIds: ['ax_core_rules'] }
      );
      render(next, res.cosmeticHidden || 0);
    });
  });
});

allowBtn.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) return;
  try {
    const host = new URL(tab.url).hostname.toLowerCase();
    chrome.storage.local.get({ allowlist: [] }, (res) => {
      const list = Array.isArray(res.allowlist) ? res.allowlist : [];
      if (!list.includes(host)) list.push(host);
      chrome.storage.local.set({ allowlist: list }, () => {
        allowBtn.textContent = `Allowlisted ${host}`;
      });
    });
  } catch {
    // ignore non-http tabs
  }
});
