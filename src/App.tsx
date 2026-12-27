import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { AuthGate } from './components/AuthGate';
import { api, setAuthToken } from './lib/api';
import type { GatewayStatusPayload, NavPage, NetworkSample } from './types';

const OverviewPage = lazy(() => import('./pages/OverviewPage').then((m) => ({ default: m.OverviewPage })));
const ProxyManagerPage = lazy(() =>
  import('./pages/ProxyManagerPage').then((m) => ({ default: m.ProxyManagerPage })),
);
const NetworkMonitorPage = lazy(() =>
  import('./pages/NetworkMonitorPage').then((m) => ({ default: m.NetworkMonitorPage })),
);
const SpeedTestPage = lazy(() => import('./pages/SpeedTestPage').then((m) => ({ default: m.SpeedTestPage })));
const ConnectionsPage = lazy(() =>
  import('./pages/ConnectionsPage').then((m) => ({ default: m.ConnectionsPage })),
);
const AdBlockPage = lazy(() => import('./pages/AdBlockPage').then((m) => ({ default: m.AdBlockPage })));
const BlocklistManagerPage = lazy(() =>
  import('./pages/BlocklistManagerPage').then((m) => ({ default: m.BlocklistManagerPage })),
);
const DnsProtectionPage = lazy(() =>
  import('./pages/DnsProtectionPage').then((m) => ({ default: m.DnsProtectionPage })),
);
const SecurityCenterPage = lazy(() =>
  import('./pages/SecurityCenterPage').then((m) => ({ default: m.SecurityCenterPage })),
);
const SessionManagerPage = lazy(() =>
  import('./pages/SessionManagerPage').then((m) => ({ default: m.SessionManagerPage })),
);
const DeviceManagerPage = lazy(() =>
  import('./pages/DeviceManagerPage').then((m) => ({ default: m.DeviceManagerPage })),
);
const ToolsCenterPage = lazy(() =>
  import('./pages/ToolsCenterPage').then((m) => ({ default: m.ToolsCenterPage })),
);
const DiagnosticsPage = lazy(() =>
  import('./pages/DiagnosticsPage').then((m) => ({ default: m.DiagnosticsPage })),
);
const SystemLogsPage = lazy(() =>
  import('./pages/SystemLogsPage').then((m) => ({ default: m.SystemLogsPage })),
);
const PerformanceSettingsPage = lazy(() =>
  import('./pages/PerformanceSettingsPage').then((m) => ({ default: m.PerformanceSettingsPage })),
);
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

export default function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [adminSecretMissing, setAdminSecretMissing] = useState(false);
  const [envSecretActive, setEnvSecretActive] = useState(false);
  const [defaultDurationHours, setDefaultDurationHours] = useState(168);
  const [authenticated, setAuthenticated] = useState(false);

  const [activePage, setActivePage] = useState<NavPage>('overview');
  const [mobileOpen, setMobileOpen] = useState(false);

  const [status, setStatus] = useState<GatewayStatusPayload | null>(null);
  const [history, setHistory] = useState<NetworkSample[]>([]);
  const [streamConnected, setStreamConnected] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toastError, setToastError] = useState<string | null>(null);

  const checkAuth = useCallback(async () => {
    try {
      const res = await api.getAuthStatus();
      setAdminSecretMissing(res.adminSecretMissing);
      setEnvSecretActive(res.envSecretActive);
      if (res.defaultSessionTtlHours) {
        setDefaultDurationHours(res.defaultSessionTtlHours);
      }
      if (res.authenticated) {
        setAuthenticated(true);
        return;
      }
      // Seamless persistent session restoration via rotated HttpOnly refresh cookie
      if (res.hasRefreshCookie && !res.adminSecretMissing) {
        try {
          const refreshed = await api.refreshSession();
          setAuthToken(refreshed.token);
          setAuthenticated(true);
          return;
        } catch {
          setAuthToken(null);
        }
      }
      setAuthenticated(false);
    } catch {
      setAuthenticated(false);
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  const fetchDashboardData = useCallback(async () => {
    try {
      const [statusRes, historyRes] = await Promise.all([
        api.getStatus(),
        api.getNetworkHistory('5m'),
      ]);
      setStatus(statusRes);
      setHistory(historyRes.samples);
      setToastError(null);
    } catch (err) {
      if (err instanceof Error && err.message.includes('Authentication')) {
        try {
          const refreshed = await api.refreshSession();
          setAuthToken(refreshed.token);
          const [statusRes, historyRes] = await Promise.all([
            api.getStatus(),
            api.getNetworkHistory('5m'),
          ]);
          setStatus(statusRes);
          setHistory(historyRes.samples);
          setToastError(null);
          return;
        } catch {
          setAuthToken(null);
          setAuthenticated(false);
          return;
        }
      }
      setToastError(err instanceof Error ? err.message : 'Unable to reach backend API.');
    }
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    void fetchDashboardData();

    let es: EventSource | null = null;
    let cancelled = false;
    let fallbackInterval: ReturnType<typeof setInterval> | null = null;

    const connectStream = async () => {
      try {
        const { ticket } = await api.createEventTicket();
        if (cancelled) return;
        es = new EventSource(api.getEventStreamUrl(ticket));
        es.addEventListener('connected', () => {
          setStreamConnected(true);
        });
        es.addEventListener('telemetry', (event) => {
          try {
            const payload = JSON.parse((event as MessageEvent).data) as {
              sample: NetworkSample;
              snapshot: GatewayStatusPayload['telemetry'];
              activeConnections: number;
              adblockStats: GatewayStatusPayload['adblockStats'];
              protocols: GatewayStatusPayload['protocols'];
            };
            setHistory((prev) => {
              const next = [...prev, payload.sample];
              return next.length > 150 ? next.slice(next.length - 150) : next;
            });
            setStatus((prev) =>
              prev
                ? {
                    ...prev,
                    telemetry: payload.snapshot,
                    adblockStats: payload.adblockStats,
                    adblockEnabled: payload.adblockStats.enabled,
                    protocols: payload.protocols,
                    proxyRunning: payload.protocols.some((p) => p.status === 'running'),
                  }
                : prev,
            );
          } catch {
            // ignore malformed event
          }
        });
        es.onerror = () => {
          setStreamConnected(false);
          es?.close();
          if (!fallbackInterval && !cancelled) {
            fallbackInterval = setInterval(() => void fetchDashboardData(), 4000);
          }
        };
      } catch {
        setStreamConnected(false);
        if (!fallbackInterval && !cancelled) {
          fallbackInterval = setInterval(() => void fetchDashboardData(), 4000);
        }
      }
    };

    void connectStream();

    return () => {
      cancelled = true;
      es?.close();
      if (fallbackInterval) clearInterval(fallbackInterval);
    };
  }, [authenticated, fetchDashboardData]);

  const handleProxyAction = async (action: 'start' | 'stop' | 'restart') => {
    setBusyAction(action);
    setToastError(null);
    try {
      const res = await api.proxyAction(action);
      if (res.errors && res.errors.length > 0) {
        setToastError(res.errors.join(' | '));
      }
      await fetchDashboardData();
    } catch (err) {
      setToastError(err instanceof Error ? err.message : `Failed to ${action} proxy.`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setAuthToken(null);
    setAuthenticated(false);
    setStatus(null);
    setHistory([]);
    await checkAuth();
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#060B14] flex items-center justify-center text-xs text-slate-400">
        Connecting to AX Proxy Gateway...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <AuthGate
        adminSecretMissing={adminSecretMissing}
        envSecretActive={envSecretActive}
        defaultDurationHours={defaultDurationHours}
        onAuthenticated={() => {
          setAuthenticated(true);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#060B14] text-slate-100 flex">
      <Sidebar
        activePage={activePage}
        onSelect={setActivePage}
        proxyRunning={status?.proxyRunning ?? false}
        adblockEnabled={status?.adblockEnabled ?? false}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activePage={activePage}
          streamConnected={streamConnected}
          onOpenMobile={() => setMobileOpen(true)}
          onRefresh={() => void fetchDashboardData()}
          onLogout={() => void handleLogout()}
        />

        <main className="flex-1 px-4 py-6 lg:px-8 max-w-[1440px] w-full mx-auto">
          {toastError && (
            <div
              role="alert"
              className="mb-5 rounded-md border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
            >
              {toastError}
            </div>
          )}

          <Suspense
            fallback={
              <div className="py-12 text-center text-xs text-slate-500">
                Loading view...
              </div>
            }
          >
            {!status && (activePage === 'overview' || activePage === 'proxy' || activePage === 'dns-protection' || activePage === 'security-center' || activePage === 'devices' || activePage === 'tools') ? (
              <div className="py-16 text-center text-xs text-slate-500">
                Loading live gateway telemetry...
              </div>
            ) : (
              <>
                {activePage === 'overview' && status && (
                  <OverviewPage
                    status={status}
                    history={history}
                    busyAction={busyAction}
                    onProxyAction={(action) => void handleProxyAction(action)}
                    onNavigate={setActivePage}
                  />
                )}
                {activePage === 'proxy' && status && (
                  <ProxyManagerPage
                    status={status}
                    busyAction={busyAction}
                    onProxyAction={(action) => void handleProxyAction(action)}
                    onReloadStatus={() => void fetchDashboardData()}
                  />
                )}
                {activePage === 'connections' && <ConnectionsPage />}
                {activePage === 'monitor' && status && <NetworkMonitorPage status={status} />}
                {activePage === 'speedtest' && <SpeedTestPage />}
                {activePage === 'adblock' && <AdBlockPage onStatusChanged={() => void fetchDashboardData()} />}
                {activePage === 'blocklist-manager' && <BlocklistManagerPage onUpdated={() => void fetchDashboardData()} />}
                {activePage === 'dns-protection' && status && (
                  <DnsProtectionPage status={status} onReload={() => void fetchDashboardData()} />
                )}
                {activePage === 'security-center' && status && <SecurityCenterPage status={status} />}
                {activePage === 'sessions' && (
                  <SessionManagerPage
                    onLoggedOut={() => {
                      setAuthToken(null);
                      setAuthenticated(false);
                      setStatus(null);
                      setHistory([]);
                      void checkAuth();
                    }}
                  />
                )}
                {activePage === 'devices' && status && <DeviceManagerPage status={status} />}
                {activePage === 'tools' && status && <ToolsCenterPage status={status} />}
                {activePage === 'diagnostics' && <DiagnosticsPage />}
                {activePage === 'logs' && <SystemLogsPage />}
                {activePage === 'performance' && <PerformanceSettingsPage onUpdated={() => void fetchDashboardData()} />}
                {activePage === 'settings' && <SettingsPage onSaved={() => void fetchDashboardData()} />}
              </>
            )}
          </Suspense>
        </main>
      </div>
    </div>
  );
}
