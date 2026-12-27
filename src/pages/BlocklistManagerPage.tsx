import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatTimestampTime } from '../lib/format';
import type { AdBlockCategory, AdBlockConfig, AdBlockStatistics, FilterListSource } from '../types';

const CATEGORY_OPTIONS: Array<{ id: AdBlockCategory; label: string }> = [
  { id: 'general_ads', label: 'General Ads' },
  { id: 'banner_ads', label: 'Banner Ads' },
  { id: 'popup_ads', label: 'Pop-up Ads' },
  { id: 'video_ads', label: 'Video Ads' },
  { id: 'tracking', label: 'Tracking' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'malicious', label: 'Malicious' },
  { id: 'phishing', label: 'Phishing' },
];

export function BlocklistManagerPage({ onUpdated }: { onUpdated: () => void }) {
  const [config, setConfig] = useState<AdBlockConfig | null>(null);
  const [lists, setLists] = useState<FilterListSource[]>([]);
  const [stats, setStats] = useState<AdBlockStatistics | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [updatingAll, setUpdatingAll] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newCat, setNewCat] = useState<AdBlockCategory>('general_ads');

  const [regexPattern, setRegexPattern] = useState('');
  const [regexCat, setRegexCat] = useState<AdBlockCategory>('general_ads');
  const [regexNote, setRegexNote] = useState('');

  const load = useCallback(async () => {
    const res = await api.getAdBlockStatus();
    setConfig(res.config);
    setLists(res.lists);
    setStats(res.statistics);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleUpdateOne = async (id: string) => {
    setUpdatingId(id);
    setNotice(null);
    try {
      const res = await api.updateAdBlockSource(id);
      setLists(res.lists);
      setStats(res.statistics);
      setNotice({ kind: res.ok ? 'ok' : 'err', text: res.message });
      onUpdated();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleUpdateAll = async () => {
    setUpdatingAll(true);
    setNotice(null);
    try {
      const res = await api.updateAllAdBlockSources();
      setLists(res.lists);
      setStats(res.statistics);
      const okCount = res.results.filter((r) => r.ok).length;
      setNotice({
        kind: okCount > 0 ? 'ok' : 'err',
        text: `Updated ${okCount}/${res.results.length} sources atomically. Failed sources kept their last valid rules.`,
      });
      onUpdated();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Bulk update failed' });
    } finally {
      setUpdatingAll(false);
    }
  };

  const handleAddSource = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await api.addAdBlockSource(newName.trim(), newUrl.trim(), newCat);
      setLists(res.lists);
      setConfig(res.config);
      setNewName('');
      setNewUrl('');
      setNotice({ kind: 'ok', text: 'Custom HTTPS blocklist source added. Click Update to fetch & validate.' });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to add source' });
    }
  };

  const handleDeleteSource = async (id: string) => {
    try {
      const res = await api.deleteAdBlockSource(id);
      setLists(res.lists);
      setConfig(res.config);
      onUpdated();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to delete source' });
    }
  };

  const handleToggleAutoUpdate = async () => {
    if (!config) return;
    const next = !config.autoUpdateEnabled;
    const res = await api.updateAdBlockFilters({ autoUpdateEnabled: next });
    setConfig(res.config);
    setNotice({ kind: 'ok', text: next ? 'Automatic blocklist updates enabled.' : 'Automatic updates disabled.' });
  };

  const handleAddRegex = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await api.addAdBlockRegex(regexPattern.trim(), regexCat, regexNote.trim() || undefined);
      setConfig(res.config);
      setStats(res.statistics);
      setRegexPattern('');
      setRegexNote('');
      setNotice({ kind: 'ok', text: 'Safe regex rule validated and added.' });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Regex rejected' });
    }
  };

  const handleDeleteRegex = async (id: string) => {
    const res = await api.deleteAdBlockRegex(id);
    setConfig(res.config);
    setStats(res.statistics);
  };

  if (!config || !stats) {
    return <div className="py-12 text-center text-xs text-slate-500">Loading Blocklist Manager...</div>;
  }

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-lg border border-slate-800/80 bg-[#0D1526] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Blocklist Sources & Atomic Updater</h2>
          <p className="mt-1 text-xs text-slate-400">
            Active signatures: <span className="font-numeric text-cyan-300">{stats.totalBlockedDomains.toLocaleString()}</span> · Updates validate HTTPS downloads atomically and preserve the last valid list on failure.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleToggleAutoUpdate}
            className={`rounded-md border px-3 py-2 text-xs font-medium ${
              config.autoUpdateEnabled
                ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                : 'border-slate-700 bg-[#080E1A] text-slate-300'
            }`}
          >
            Auto-Update: {config.autoUpdateEnabled ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            disabled={updatingAll}
            onClick={handleUpdateAll}
            className="inline-flex items-center gap-1.5 rounded-md bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${updatingAll ? 'animate-spin' : ''}`} />
            {updatingAll ? 'Updating...' : 'Update All Sources'}
          </button>
        </div>
      </section>

      {notice && (
        <div
          className={`rounded-md border px-4 py-2.5 text-xs ${
            notice.kind === 'ok'
              ? 'border-cyan-500/25 bg-cyan-500/5 text-cyan-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      <section className="rounded-lg border border-slate-800/80 bg-[#0D1526] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/70">
          <h3 className="text-sm font-semibold text-white">Configured Filter Sources</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800/70 bg-[#09101D] text-slate-400">
              <tr>
                <th className="px-5 py-3 font-medium">Source Name</th>
                <th className="px-5 py-3 font-medium">Category</th>
                <th className="px-5 py-3 font-medium">Validation</th>
                <th className="px-5 py-3 font-medium text-right">Domains</th>
                <th className="px-5 py-3 font-medium">Updated</th>
                <th className="px-5 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {lists.map((list) => (
                <tr key={list.id} className="hover:bg-[#111C30]/50">
                  <td className="px-5 py-3">
                    <div className="font-medium text-white">{list.name}</div>
                    <div className="text-[11px] text-slate-500 truncate max-w-xs">{list.remoteUrl || list.source}</div>
                    {list.lastError && <div className="text-[11px] text-amber-300 mt-0.5">{list.lastError}</div>}
                  </td>
                  <td className="px-5 py-3 text-slate-300">{list.category.replace('_', ' ')}</td>
                  <td className="px-5 py-3">
                    <span
                      className={
                        list.validationStatus === 'valid'
                          ? 'text-cyan-300 font-medium'
                          : list.status === 'error'
                            ? 'text-amber-300'
                            : 'text-slate-400'
                      }
                    >
                      {list.isRemoteLoaded ? 'Remote Validated' : 'Curated Fallback'}
                    </span>
                  </td>
                  <td className="px-5 py-3 font-numeric text-right text-slate-200">{list.domainCount.toLocaleString()}</td>
                  <td className="px-5 py-3 font-numeric text-slate-400">
                    {list.lastUpdated ? formatTimestampTime(list.lastUpdated) : '—'}
                  </td>
                  <td className="px-5 py-3 text-right whitespace-nowrap space-x-2">
                    {list.remoteUrl && (
                      <button
                        type="button"
                        disabled={updatingId === list.id || updatingAll}
                        onClick={() => handleUpdateOne(list.id)}
                        className="rounded border border-slate-700 bg-[#080E1A] px-2.5 py-1 text-[11px] text-slate-200 hover:border-cyan-500/40 disabled:opacity-50"
                      >
                        {updatingId === list.id ? 'Syncing...' : 'Update'}
                      </button>
                    )}
                    {list.id.startsWith('custom-') && (
                      <button
                        type="button"
                        aria-label={`Remove ${list.name}`}
                        onClick={() => handleDeleteSource(list.id)}
                        className="rounded border border-slate-700 bg-[#080E1A] p-1 text-slate-400 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleAddSource} className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white">Add Custom HTTPS Blocklist</h3>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Source Name (e.g. Regional Ads)"
            className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs text-white placeholder-slate-500"
            required
          />
          <input
            type="url"
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="https://example.com/hosts.txt"
            className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white placeholder-slate-500"
            required
          />
          <div className="flex gap-2">
            <select
              value={newCat}
              onChange={(e) => setNewCat(e.target.value as AdBlockCategory)}
              className="flex-1 rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs text-slate-200"
            >
              {CATEGORY_OPTIONS.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
            >
              <Plus className="h-3.5 w-3.5" /> Add Source
            </button>
          </div>
        </form>

        <div className="rounded-lg border border-slate-800/80 bg-[#0D1526] p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-white">Safe Bounded Regex Rules</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Nested quantifiers, backreferences, and lookarounds are automatically rejected to prevent CPU stalls.
            </p>
          </div>
          <form onSubmit={handleAddRegex} className="space-y-2.5">
            <input
              type="text"
              value={regexPattern}
              onChange={(e) => setRegexPattern(e.target.value)}
              placeholder="^ad[0-9]+\\."
              className="w-full rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs font-numeric text-white placeholder-slate-500"
              required
            />
            <div className="flex gap-2">
              <select
                value={regexCat}
                onChange={(e) => setRegexCat(e.target.value as AdBlockCategory)}
                className="rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs text-slate-200"
              >
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
              <input
                type="text"
                value={regexNote}
                onChange={(e) => setRegexNote(e.target.value)}
                placeholder="Optional note"
                className="flex-1 rounded-md border border-slate-700 bg-[#080E1A] px-3 py-2 text-xs text-white placeholder-slate-500"
              />
              <button
                type="submit"
                className="rounded-md bg-cyan-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
              >
                Add
              </button>
            </div>
          </form>
          <ul className="space-y-1.5 text-xs max-h-36 overflow-y-auto">
            {(config.regexRules ?? []).length === 0 ? (
              <li className="text-slate-500">No custom regex rules configured.</li>
            ) : (
              (config.regexRules ?? []).map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 rounded bg-[#080E1A] px-3 py-1.5 border border-slate-800">
                  <span className="font-numeric text-cyan-200 truncate">{r.pattern}</span>
                  <button
                    type="button"
                    aria-label={`Delete regex ${r.pattern}`}
                    onClick={() => handleDeleteRegex(r.id)}
                    className="text-slate-500 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
