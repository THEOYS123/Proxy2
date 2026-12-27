import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { api } from '../lib/api';
import type { EcosystemStatusResponse, GatewayStatusPayload } from '../types';

const STATUS_LABEL: Record<string, string> = {
  companion_starter: 'Companion Starter Included',
  needs_device_test: 'Needs Real Device Test',
  helper_included: 'CLI / Script Helper Included',
};

export function DeviceManagerPage({ status }: { status: GatewayStatusPayload }) {
  const [eco, setEco] = useState<EcosystemStatusResponse | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    api.getEcosystemStatus().then(setEco).catch(() => {});
  }, []);

  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // ignore
    }
  };

  const host = eco?.gatewayHost || status.publicHost;
  const httpPort = eco?.ports.http || status.protocols.find((p) => p.id === 'http')?.port || 10808;
  const s5Port = eco?.ports.socks5 || status.protocols.find((p) => p.id === 'socks5')?.port || 10805;

  const linuxCmd = `source companion/linux/ax-proxy.sh ${host} ${status.proxyUsername || 'axuser'} YOUR_PASS ${httpPort} ${s5Port}`;
  const winCmd = `powershell -ExecutionPolicy Bypass -File companion\\windows\\ax-proxy.ps1 -Action on -ProxyHost ${host} -HttpPort ${httpPort} -Socks5Port ${s5Port}`;

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-6">
        <h2 className="text-lg font-semibold text-white">Multi-Platform Ecosystem & Companion Modules</h2>
        <p className="mt-1 text-xs text-slate-400 max-w-2xl leading-relaxed">
          Transparent platform readiness for Browser Extensions, Android, Windows, and Linux. Apps using hardcoded DNS, DoH, or QUIC/UDP can bypass system HTTP proxies unless routed via a local TUN/VpnService client.
        </p>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {(eco?.platforms ?? []).map((p) => (
          <section key={p.id} className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">{p.name}</h3>
              <span className="text-[11px] font-medium text-cyan-300">
                {STATUS_LABEL[p.status] || p.status}
              </span>
            </div>
            <div className="text-[11px] font-numeric text-slate-400">Module path: {p.path}</div>
            <ul className="list-disc list-inside space-y-1 text-xs text-slate-300">
              {p.capabilities.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <p className="text-[11px] text-amber-200/90 border-t border-slate-800/70 pt-2.5">{p.note}</p>
          </section>
        ))}
      </div>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Windows Helper Command</h3>
            <button
              type="button"
              onClick={() => copy('win', winCmd)}
              className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:border-cyan-500/40"
            >
              {copied === 'win' ? <Check className="h-3 w-3 text-cyan-300" /> : <Copy className="h-3 w-3" />}
              Copy
            </button>
          </div>
          <pre className="rounded-md border border-slate-800 bg-[#080E1A] p-3 font-numeric text-[11px] text-cyan-200 whitespace-pre-wrap break-all">{winCmd}</pre>
        </div>

        <div className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Linux Helper Command</h3>
            <button
              type="button"
              onClick={() => copy('lin', linuxCmd)}
              className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:border-cyan-500/40"
            >
              {copied === 'lin' ? <Check className="h-3 w-3 text-cyan-300" /> : <Copy className="h-3 w-3" />}
              Copy
            </button>
          </div>
          <pre className="rounded-md border border-slate-800 bg-[#080E1A] p-3 font-numeric text-[11px] text-cyan-200 whitespace-pre-wrap break-all">{linuxCmd}</pre>
        </div>
      </section>
    </div>
  );
}
