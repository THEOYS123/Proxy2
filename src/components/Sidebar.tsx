import {
  Activity,
  Cpu,
  Database,
  Gauge,
  GlobeLock,
  KeyRound,
  LayoutDashboard,
  Link2,
  Network,
  ScrollText,
  Settings,
  ShieldBan,
  ShieldCheck,
  Smartphone,
  Stethoscope,
  Wrench,
  X,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type { NavPage } from '../types';

interface SidebarProps {
  activePage: NavPage;
  onSelect: (page: NavPage) => void;
  proxyRunning: boolean;
  adblockEnabled: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_GROUPS: Array<{
  title: string;
  items: Array<{ id: NavPage; label: string; icon: ComponentType<{ className?: string }> }>;
}> = [
  {
    title: 'Core Gateway',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'proxy', label: 'Proxy Manager', icon: Network },
      { id: 'connections', label: 'Connection Monitor', icon: Link2 },
      { id: 'monitor', label: 'Network Monitor', icon: Activity },
      { id: 'speedtest', label: 'Speed Test', icon: Gauge },
    ],
  },
  {
    title: 'Filtering & Shield',
    items: [
      { id: 'adblock', label: 'AX AdBlock', icon: ShieldBan },
      { id: 'blocklist-manager', label: 'Blocklist Manager', icon: Database },
      { id: 'dns-protection', label: 'DNS Protection', icon: GlobeLock },
      { id: 'security-center', label: 'Security Center', icon: ShieldCheck },
    ],
  },
  {
    title: 'Access & Clients',
    items: [
      { id: 'sessions', label: 'Session Manager', icon: KeyRound },
      { id: 'devices', label: 'Device Manager', icon: Smartphone },
      { id: 'tools', label: 'Tools Center', icon: Wrench },
    ],
  },
  {
    title: 'Operations',
    items: [
      { id: 'diagnostics', label: 'Diagnostics', icon: Stethoscope },
      { id: 'logs', label: 'System Logs', icon: ScrollText },
      { id: 'performance', label: 'Performance Settings', icon: Cpu },
      { id: 'settings', label: 'Server Settings', icon: Settings },
    ],
  },
];

export function Sidebar({
  activePage,
  onSelect,
  proxyRunning,
  adblockEnabled,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navContent = (
    <div className="flex h-full flex-col bg-[#080E1A] border-r border-slate-800/80">
      <div className="flex h-16 items-center justify-between px-5 border-b border-slate-800/70 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-cyan-500 to-blue-600 text-slate-950 font-bold text-sm tracking-tight">
            AX
          </div>
          <div className="min-w-0">
            <span className="block font-semibold text-[14px] leading-tight tracking-tight text-white whitespace-nowrap truncate">
              AX Gateway
            </span>
            <span className="block text-[10px] text-cyan-400/90 font-numeric leading-tight">
              ULTIMATE 2.0
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="space-y-0.5">
            <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {group.title}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelect(item.id);
                    onCloseMobile();
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-[13px] font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#12203A] text-cyan-300 border border-cyan-500/25'
                      : 'text-slate-400 border border-transparent hover:bg-[#0F192D] hover:text-slate-100'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-cyan-400' : 'text-slate-500'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-800/70 px-5 py-3.5 text-xs text-slate-400 space-y-1.5 shrink-0">
        <div className="flex items-center justify-between">
          <span>Proxy Engine</span>
          <span className={proxyRunning ? 'text-cyan-300 font-medium' : 'text-amber-300 font-medium'}>
            {proxyRunning ? 'Active' : 'Stopped'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>AX AdBlock</span>
          <span className={adblockEnabled ? 'text-blue-300 font-medium' : 'text-slate-500'}>
            {adblockEnabled ? 'Enabled' : 'Off'}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block lg:w-60 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {navContent}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 max-w-[82vw] h-full">{navContent}</div>
          <button
            type="button"
            aria-label="Dismiss navigation backdrop"
            className="flex-1 bg-black/70"
            onClick={onCloseMobile}
          />
        </div>
      )}
    </>
  );
}
