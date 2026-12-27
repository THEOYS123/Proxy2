import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import type { SpeedTestResult } from '../types.ts';

export const SPEED_TEST_MAX_BYTES = 2 * 1024 * 1024; // 2 MB bounded payload
export const SPEED_TEST_DEFAULT_BYTES = 1024 * 1024; // 1 MB default payload

export async function runServerOutboundProbe(): Promise<SpeedTestResult> {
  const startedAt = Date.now();
  const t0 = performance.now();
  let dnsTimeMs: number | null = null;
  let tcpConnectMs: number | null = null;
  const pings: number[] = [];
  let note = 'Measured from backend host toward public DNS/HTTPS endpoint.';

  const probeHost = 'example.com';
  let resolvedIp: string | null = null;

  try {
    const dnsStart = performance.now();
    const lookup = await dns.lookup(probeHost, { family: 4 });
    dnsTimeMs = Math.round((performance.now() - dnsStart) * 100) / 100;
    resolvedIp = lookup.address;
  } catch (err) {
    note = `DNS lookup unavailable in this environment (${err instanceof Error ? err.message : 'error'}).`;
  }

  if (resolvedIp) {
    for (let i = 0; i < 3; i += 1) {
      const ms = await measureTcpHandshake(resolvedIp, 443, 3000);
      if (ms !== null) pings.push(ms);
    }
    if (pings.length > 0) {
      tcpConnectMs = Math.round((pings.reduce((a, b) => a + b, 0) / pings.length) * 100) / 100;
    } else {
      note = 'Outbound TCP port 443 unreachable from this host (sandbox or firewall restricted).';
    }
  }

  // Attempt bounded outbound HTTPS download if reachable
  let downloadMbps = 0;
  let bytesDownloaded = 0;
  const dlStart = performance.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch('https://example.com/', {
      method: 'GET',
      signal: controller.signal,
    });
    const buf = Buffer.from(await resp.arrayBuffer());
    clearTimeout(timer);
    bytesDownloaded = buf.length;
    const elapsedSec = Math.max(0.01, (performance.now() - dlStart) / 1000);
    downloadMbps = Math.round(((bytesDownloaded * 8) / elapsedSec / 1_000_000) * 100) / 100;
  } catch {
    // Keep 0 when outbound HTTP is blocked by runtime environment
  }

  const avgPing = pings.length ? Math.round((pings.reduce((a, b) => a + b, 0) / pings.length) * 100) / 100 : 0;
  let jitterMs = 0;
  if (pings.length >= 2) {
    const diffs = [];
    for (let i = 1; i < pings.length; i += 1) {
      diffs.push(Math.abs(pings[i] - pings[i - 1]));
    }
    jitterMs = Math.round((diffs.reduce((a, b) => a + b, 0) / diffs.length) * 100) / 100;
  }
  const packetLossPercent = Math.round(((3 - pings.length) / 3) * 100);

  return {
    id: crypto.randomBytes(6).toString('hex'),
    timestamp: Date.now(),
    downloadMbps,
    uploadMbps: 0,
    pingMs: avgPing,
    jitterMs,
    packetLossPercent,
    dnsTimeMs,
    tcpConnectMs,
    durationMs: Math.round(performance.now() - startedAt + (performance.now() - t0) - (performance.now() - startedAt)),
    testServer: `${probeHost}:443 (${resolvedIp || 'unresolved'})`,
    bytesDownloaded,
    bytesUploaded: 0,
    scope: 'server_outbound',
    note,
  };
}

function measureTcpHandshake(host: string, port: number, timeoutMs: number): Promise<number | null> {
  return new Promise((resolve) => {
    const start = performance.now();
    const socket = net.connect({ host, port });
    let done = false;
    const finish = (val: number | null) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(val);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(Math.round((performance.now() - start) * 100) / 100));
    socket.once('timeout', () => finish(null));
    socket.once('error', () => finish(null));
  });
}
