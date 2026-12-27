import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import type { GatewaySettings } from '../types';

interface SettingsPageProps {
  onSaved: () => void;
}

export function SettingsPage({ onSaved }: SettingsPageProps) {
  const [settings, setSettings] = useState<GatewaySettings | null>(null);
  const [portsText, setPortsText] = useState('');
  const [envOverrides, setEnvOverrides] = useState<{
    publicHost: boolean;
    adminSecret: boolean;
    proxyCredentials: boolean;
    adblockEnabled: boolean;
  } | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .getSettings()
      .then((res) => {
        setSettings(res.settings);
        setPortsText(res.settings.allowedDestinationPorts.join(', '));
        setEnvOverrides(res.envOverrides);
      })
      .catch(() => {
        // ignore
      });
  }, []);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setNotice(null);
    const parsedPorts = portsText
      .split(',')
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 65535);
    if (parsedPorts.length === 0) {
      setNotice({ kind: 'err', text: 'Specify at least one valid allowed destination port (1-65535).' });
      return;
    }

    setSaving(true);
    try {
      const res = await api.updateSettings({
        publicHost: settings.publicHost,
        httpProxyPort: settings.httpProxyPort,
        socks4ProxyPort: settings.socks4ProxyPort,
        socks5ProxyPort: settings.socks5ProxyPort,
        maxConnections: settings.maxConnections,
        connectionTimeoutMs: settings.connectionTimeoutMs,
        idleTimeoutMs: settings.idleTimeoutMs,
        rateLimitMaxPerMinute: settings.rateLimitMaxPerMinute,
        bruteForceMaxAttempts: settings.bruteForceMaxAttempts,
        allowIpv6: settings.allowIpv6,
        allowedDestinationPorts: Array.from(new Set(parsedPorts)).sort((a, b) => a - b),
      });
      setSettings(res.settings);
      setPortsText(res.settings.allowedDestinationPorts.join(', '));
      setNotice({
        kind: 'ok',
        text: 'Settings saved. Restart the proxy from Overview or Proxy Manager if you modified listener ports.',
      });
      onSaved();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to save settings.' });
    } finally {
      setSaving(false);
    }
  };

  if (!settings) {
    return <div className="py-12 text-center text-xs text-slate-500">Loading settings...</div>;
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSaveSettings} className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-6 space-y-6">
        <div>
          <h2 className="text-lg font-semibold text-white">Gateway Settings</h2>
          <p className="mt-1 text-xs text-slate-400">
            Configure listener ports, timeouts, concurrency caps, outbound destination port allowlists, and rate limiting.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="md:col-span-2 lg:col-span-3">
            <label htmlFor="s-host" className="block text-xs font-medium text-slate-300 mb-1.5">
              Public Proxy Hostname {envOverrides?.publicHost ? '(overridden by env)' : ''}
            </label>
            <input
              id="s-host"
              type="text"
              disabled={envOverrides?.publicHost}
              value={settings.publicHost}
              onChange={(e) => setSettings({ ...settings, publicHost: e.target.value })}
              className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white disabled:opacity-60 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="s-http" className="block text-xs font-medium text-slate-300 mb-1.5">
              HTTP / CONNECT Port
            </label>
            <input
              id="s-http"
              type="number"
              min={1024}
              max={65535}
              value={settings.httpProxyPort}
              onChange={(e) => setSettings({ ...settings, httpProxyPort: Number(e.target.value) })}
              className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="s-s4" className="block text-xs font-medium text-slate-300 mb-1.5">
              SOCKS4 / 4a Port
            </label>
            <input
              id="s-s4"
              type="number"
              min={1024}
              max={65535}
              value={settings.socks4ProxyPort}
              onChange={(e) => setSettings({ ...settings, socks4ProxyPort: Number(e.target.value) })}
              className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="s-s5" className="block text-xs font-medium text-slate-300 mb-1.5">
              SOCKS5 Port
            </label>
            <input
              id="s-s5"
              type="number"
              min={1024}
              max={65535}
              value={settings.socks5ProxyPort}
              onChange={(e) => setSettings({ ...settings, socks5ProxyPort: Number(e.target.value) })}
              className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="s-maxconn" className="block text-xs font-medium text-slate-300 mb-1.5">
              Max Concurrent Connections
            </label>
            <input
              id="s-maxconn"
              type="number"
              min={5}
              max={5000}
              value={settings.maxConnections}
              onChange={(e) => setSettings({ ...settings, maxConnections: Number(e.target.value) })}
              className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="s-ctimeout" className="block text-xs font-medium text-slate-300 mb-1.5">
              Connection Timeout (ms)
            </label>
            <input
              id="s-ctimeout"
              type="number"
              min={1000}
              max={120000}
              value={settings.connectionTimeoutMs}
              onChange={(e) => setSettings({ ...settings, connectionTimeoutMs: Number(e.target.value) })}
              className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="s-itimeout" className="block text-xs font-medium text-slate-300 mb-1.5">
              Idle Timeout (ms)
            </label>
            <input
              id="s-itimeout"
              type="number"
              min={5000}
              max={600000}
              value={settings.idleTimeoutMs}
              onChange={(e) => setSettings({ ...settings, idleTimeoutMs: Number(e.target.value) })}
              className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="s-rl" className="block text-xs font-medium text-slate-300 mb-1.5">
              Rate Limit (req / min / IP)
            </label>
            <input
              id="s-rl"
              type="number"
              min={10}
              max={5000}
              value={settings.rateLimitMaxPerMinute}
              onChange={(e) => setSettings({ ...settings, rateLimitMaxPerMinute: Number(e.target.value) })}
              className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="s-bf" className="block text-xs font-medium text-slate-300 mb-1.5">
              Brute-force Max Attempts
            </label>
            <input
              id="s-bf"
              type="number"
              min={3}
              max={50}
              value={settings.bruteForceMaxAttempts}
              onChange={(e) => setSettings({ ...settings, bruteForceMaxAttempts: Number(e.target.value) })}
              className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.allowIpv6}
                onChange={(e) => setSettings({ ...settings, allowIpv6: e.target.checked })}
                className="rounded border-slate-600 bg-[#080E1A] text-cyan-500"
              />
              Enable IPv6 upstream lookup
            </label>
          </div>

          <div className="md:col-span-2 lg:col-span-3">
            <label htmlFor="s-ports" className="block text-xs font-medium text-slate-300 mb-1.5">
              Allowed Outbound Destination Ports
            </label>
            <input
              id="s-ports"
              type="text"
              value={portsText}
              onChange={(e) => setPortsText(e.target.value)}
              className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white focus:border-cyan-500 focus:outline-none"
            />
          </div>
        </div>

        {notice && (
          <p className={`text-xs ${notice.kind === 'ok' ? 'text-cyan-300' : 'text-rose-300'}`}>
            {notice.text}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-cyan-500 px-5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60 transition-colors"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Admin Security */}
      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-6">
        <h3 className="text-sm font-semibold text-white">Dashboard Admin Security</h3>
        <p className="mt-2 text-xs text-slate-400 leading-relaxed">
          Admin authentication is managed exclusively by the{' '}
          <span className="font-numeric text-cyan-300">ADMIN_SECRET</span> environment variable on
          the server (status: {envOverrides?.adminSecret ? 'configured' : 'missing'}). To rotate
          credentials, update <span className="font-numeric text-slate-200">ADMIN_SECRET</span> in
          Railway Variables and redeploy.
        </p>
      </section>

      {/* Railway / Netlify Deployment Reference */}
      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-6">
        <h3 className="text-sm font-semibold text-white">Deployment Environment Variables</h3>
        <p className="mt-1 text-xs text-slate-400">
          Required variables for Railway single-deployment hosting (and optional Netlify frontend). No secrets are stored in source code.
        </p>
        <pre className="mt-4 rounded-md border border-slate-800 bg-[#080E1A] p-4 font-numeric text-[11px] text-slate-300 overflow-x-auto">{`# Railway (Single Deployment: Dashboard + API + TCP Proxy)
PORT=3000 # Auto-injected by Railway
HTTP_PROXY_PORT=10808
SOCKS4_PROXY_PORT=10804
SOCKS5_PROXY_PORT=10805
PUBLIC_PROXY_HOST=your-tcp-proxy.proxy.rlwy.net
PROXY_USERNAME=axuser
PROXY_PASSWORD_HASH=scrypt:<salt>:<derived>
ADMIN_SECRET=<strong-random-secret-min-16-chars>
MAX_CONNECTIONS=200
CONNECTION_TIMEOUT=15000
ALLOWED_DESTINATION_PORTS=80,443,8080,8443
ADBLOCK_ENABLED=false

# Optional separate Netlify frontend
FRONTEND_ORIGIN=https://your-site.netlify.app
VITE_API_BASE_URL=https://your-backend.up.railway.app`}</pre>
      </section>
    </div>
  );
}
