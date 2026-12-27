export function formatBitsPerSecond(bps: number): string {
  const safe = Number.isFinite(bps) && bps > 0 ? bps : 0;
  if (safe < 1000) return `${Math.round(safe)} bps`;
  if (safe < 1_000_000) return `${(safe / 1000).toFixed(1)} Kbps`;
  if (safe < 1_000_000_000) return `${(safe / 1_000_000).toFixed(2)} Mbps`;
  return `${(safe / 1_000_000_000).toFixed(2)} Gbps`;
}

export function formatBytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024) return `${Math.round(safe)} B`;
  if (safe < 1024 ** 2) return `${(safe / 1024).toFixed(1)} KB`;
  if (safe < 1024 ** 3) return `${(safe / 1024 ** 2).toFixed(2)} MB`;
  return `${(safe / 1024 ** 3).toFixed(2)} GB`;
}

export function formatUptime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m ${secs}s`;
  if (minutes > 0) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

export function formatTimestampTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return '--:--:--';
  }
}

export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  return `${ms.toFixed(ms < 10 ? 1 : 0)} ms`;
}
