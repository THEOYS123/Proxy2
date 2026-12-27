import { useEffect, useState, type FormEvent } from 'react';
import { ShieldAlert, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatTimestampTime } from '../lib/format';
import type { RedirectCheckResponse, RedirectEvent } from '../types';

export function RedirectGuardPage() {
  const [events, setEvents] = useState<RedirectEvent[]>([]);
  const [urlInput, setUrlInput] = useState('');
  const [redirectCount, setRedirectCount] = useState('0');
  const [activeWarning, setActiveWarning] = useState<RedirectCheckResponse | null>(null);
  const [lastCheck, setLastCheck] = useState<RedirectCheckResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getRedirectEvents()
      .then((res) => setEvents(res.events))
      .catch(() => {
        // ignore
      });
  }, []);

  const handleCheck = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!urlInput.trim()) {
      setError('Enter a domain or URL to evaluate.');
      return;
    }
    try {
      const res = await api.checkRedirectUrl(
        urlInput.trim(),
        undefined,
        Number.parseInt(redirectCount, 10) || 0,
      );
      setLastCheck(res);
      setEvents((prev) => [res.event, ...prev.slice(0, 199)]);
      if (res.action === 'warned' || res.action === 'blocked') {
        setActiveWarning(res);
      } else {
        setActiveWarning(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check failed.');
    }
  };

  const handleClear = async () => {
    await api.clearRedirectEvents();
    setEvents([]);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-6">
        <h2 className="text-lg font-semibold text-white">Smart Redirect Guard</h2>
        <p className="mt-1 text-xs text-slate-400 max-w-3xl leading-relaxed">
          Evaluates destination domains for known phishing, malware signatures, suspicious homographs/TLDs, and excessive redirect chains. Important: browser navigation warnings require browser extension integration and cannot be injected solely through SOCKS5 or HTTPS CONNECT tunneling.
        </p>

        <form onSubmit={handleCheck} className="mt-5 grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-7">
            <label htmlFor="rg-domain" className="block text-xs font-medium text-slate-300 mb-1.5">
              Destination Domain or URL
            </label>
            <input
              id="rg-domain"
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="e.g. phishing-check.ax-guard.invalid or login-verify.click"
              className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="rg-hops" className="block text-xs font-medium text-slate-300 mb-1.5">
              Redirect Hops
            </label>
            <input
              id="rg-hops"
              type="number"
              min={0}
              max={50}
              value={redirectCount}
              onChange={(e) => setRedirectCount(e.target.value)}
              className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <div className="md:col-span-3 flex items-end">
            <button
              type="submit"
              className="w-full rounded-md bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition-colors"
            >
              Evaluate Navigation
            </button>
          </div>
        </form>

        {error && <p className="mt-3 text-xs text-rose-300">{error}</p>}
        {lastCheck && lastCheck.action === 'allowed' && (
          <p className="mt-4 text-xs text-cyan-300">
            Safe: <span className="font-numeric">{lastCheck.domain}</span> — {lastCheck.reason}
          </p>
        )}
      </section>

      {/* Indonesian confirmation prompt required by spec when risky navigation is detected */}
      {activeWarning && (
        <section
          role="dialog"
          aria-label="Konfirmasi Membuka Halaman Ini"
          className={`rounded-lg border p-6 ${
            activeWarning.severity === 'critical'
              ? 'border-rose-500/40 bg-rose-950/20'
              : 'border-amber-500/40 bg-amber-950/20'
          }`}
        >
          <div className="flex items-start gap-3">
            <ShieldAlert
              className={`h-5 w-5 shrink-0 mt-0.5 ${
                activeWarning.severity === 'critical' ? 'text-rose-400' : 'text-amber-400'
              }`}
            />
            <div className="flex-1 min-w-0">
              <h3 className="text-base font-semibold text-white">Konfirmasi Membuka Halaman Ini</h3>
              <dl className="mt-3 space-y-1.5 text-xs">
                <div className="flex flex-wrap gap-2">
                  <dt className="text-slate-400">Domain tujuan:</dt>
                  <dd className="font-numeric text-white">{activeWarning.domain}</dd>
                </div>
                <div className="flex flex-wrap gap-2">
                  <dt className="text-slate-400">Kategori ancaman:</dt>
                  <dd className="uppercase font-medium text-slate-200">
                    {activeWarning.category.replace('_', ' ')} ({activeWarning.severity})
                  </dd>
                </div>
                <div className="flex flex-wrap gap-2">
                  <dt className="text-slate-400">Alasan peringatan:</dt>
                  <dd className="text-slate-200">{activeWarning.reason}</dd>
                </div>
              </dl>

              <div className="mt-5 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveWarning(null)}
                  className="rounded-md bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-white"
                >
                  Kembali
                </button>
                {activeWarning.allowBypass ? (
                  <button
                    type="button"
                    onClick={() => setActiveWarning(null)}
                    className="rounded-md border border-amber-500/40 bg-transparent px-4 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/10"
                  >
                    Tetap buka
                  </button>
                ) : (
                  <span className="self-center text-xs text-rose-300">
                    Ancaman berat diblokir tanpa opsi bypass biasa.
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Event Log */}
      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/70">
          <div>
            <h3 className="text-sm font-semibold text-white">Redirect Guard Event Log</h3>
            <p className="text-xs text-slate-400">Bounded history (max 200 events)</p>
          </div>
          {events.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:border-rose-500/40 hover:text-rose-200"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear log
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          {events.length === 0 ? (
            <div className="px-5 py-12 text-center text-xs text-slate-500">
              No navigation checks recorded yet. Evaluate a domain above to test Redirect Guard classification.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/70 bg-[#09101D] text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Time</th>
                  <th className="px-5 py-3 font-medium">Domain</th>
                  <th className="px-5 py-3 font-medium">Category</th>
                  <th className="px-5 py-3 font-medium">Action</th>
                  <th className="px-5 py-3 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {events.map((evt) => (
                  <tr key={evt.id} className="hover:bg-[#111C30]/50">
                    <td className="px-5 py-3 font-numeric text-slate-400 whitespace-nowrap">
                      {formatTimestampTime(evt.timestamp)}
                    </td>
                    <td className="px-5 py-3 font-numeric text-white whitespace-nowrap">{evt.domain}</td>
                    <td className="px-5 py-3 text-slate-300 capitalize whitespace-nowrap">
                      {evt.category.replace('_', ' ')}
                    </td>
                    <td
                      className={`px-5 py-3 font-medium uppercase whitespace-nowrap ${
                        evt.action === 'blocked'
                          ? 'text-rose-300'
                          : evt.action === 'warned'
                            ? 'text-amber-300'
                            : 'text-cyan-300'
                      }`}
                    >
                      {evt.action}
                    </td>
                    <td className="px-5 py-3 text-slate-400 max-w-md truncate">{evt.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
