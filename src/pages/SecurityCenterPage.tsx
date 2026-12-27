import { ShieldCheck } from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import { RedirectGuardPage } from './RedirectGuardPage';
import type { GatewayStatusPayload } from '../types';

export function SecurityCenterPage({ status }: { status: GatewayStatusPayload }) {
  const { security, traffic, adblockStats } = status;

  const safeguards = [
    { name: 'Open Proxy Prevention', detail: 'HTTP Basic Auth, SOCKS4 User ID, and SOCKS5 RFC 1929 (0x02) enforced. NO_AUTH (0x00) rejected.' },
    { name: 'SSRF & Private IP Guard', detail: 'RFC1918, loopback, link-local, multicast, IPv4-mapped IPv6, and cloud metadata endpoints blocked.' },
    { name: 'DNS Rebinding Protection', detail: 'All resolved A/AAAA addresses are re-verified against private IP rules on cache hit.' },
    { name: 'Zero TLS MITM Interception', detail: 'HTTPS CONNECT creates an opaque end-to-end TCP tunnel without decrypting user traffic.' },
    { name: 'AdBlock Fail-Open Policy', detail: `Fail-open is ${adblockStats.failOpen !== false ? 'active' : 'off'} so filter errors never take down the proxy engine.` },
    { name: 'Persistent Session Hardening', detail: 'SHA-256 hashed tokens, HttpOnly Secure cookies, refresh token rotation, and CSRF origin/header verification.' },
  ];

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard label="Auth Failures" value={String(traffic.authFailures ?? 0)} detail="Rejected proxy auth attempts" tone="amber" />
        <MetricCard label="AdBlock Blocks" value={String(traffic.adblockBlocked ?? adblockStats.totalBlockedRequests)} tone="cyan" />
        <MetricCard label="Locked IPs" value={String(security.rateLimiter.lockedIps)} detail={`${security.rateLimiter.trackedIps} tracked`} />
        <MetricCard label="Allowed Ports" value={String(security.allowedDestinationPorts.length)} detail="Strict outbound allowlist" tone="blue" />
      </section>

      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-6">
        <div className="flex items-center gap-2 mb-4">
          <ShieldCheck className="h-4 w-4 text-cyan-400" />
          <h2 className="text-base font-semibold text-white">Active Security Policies</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {safeguards.map((item) => (
            <div key={item.name} className="rounded-md border border-slate-800 bg-[#080E1A] p-4">
              <div className="text-xs font-semibold text-cyan-300">{item.name}</div>
              <p className="mt-1 text-xs text-slate-400 leading-relaxed">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>

      <RedirectGuardPage />
    </div>
  );
}
