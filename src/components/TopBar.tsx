import { LogOut, Menu, RefreshCw } from 'lucide-react';
import type { NavPage } from '../types';

const PAGE_TITLES: Record<NavPage, string> = {
  overview: 'Overview',
  proxy: 'Proxy Manager',
  connections: 'Connection Monitor',
  monitor: 'Network Monitor',
  speedtest: 'Speed Test',
  adblock: 'AX AdBlock',
  'blocklist-manager': 'Blocklist Manager',
  'dns-protection': 'DNS Protection',
  'security-center': 'Security Center',
  sessions: 'Session Manager',
  devices: 'Device Manager',
  tools: 'Tools Center',
  diagnostics: 'Diagnostics',
  logs: 'System Logs',
  performance: 'Performance Settings',
  settings: 'Server Settings',
};

interface TopBarProps {
  activePage: NavPage;
  streamConnected: boolean;
  onOpenMobile: () => void;
  onRefresh: () => void;
  onLogout: () => void;
}

export function TopBar({
  activePage,
  streamConnected,
  onOpenMobile,
  onRefresh,
  onLogout,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-800/80 bg-[#060B14]/95 px-4 lg:px-8">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Open navigation menu"
          className="lg:hidden rounded-md p-2 text-slate-300 hover:bg-slate-800 hover:text-white shrink-0"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="hidden sm:inline text-slate-500 whitespace-nowrap">AX Proxy Gateway</span>
          <span className="hidden sm:inline text-slate-600" aria-hidden="true">/</span>
          <h1 className="font-semibold text-base lg:text-lg text-white truncate">
            {PAGE_TITLES[activePage]}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <span className="hidden md:inline text-xs text-slate-400 whitespace-nowrap">
          {streamConnected ? 'Live stream connected' : 'Polling fallback'}
        </span>
        <button
          type="button"
          onClick={onRefresh}
          aria-label="Refresh dashboard data"
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700/80 bg-[#0D1526] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/40 hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Refresh</span>
        </button>
        <button
          type="button"
          onClick={onLogout}
          aria-label="Sign out"
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700/80 bg-[#0D1526] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Sign out</span>
        </button>
      </div>
    </header>
  );
}
