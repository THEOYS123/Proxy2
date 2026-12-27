interface MetricCardProps {
  label: string;
  value: string;
  detail?: string;
  tone?: 'default' | 'cyan' | 'blue' | 'amber' | 'rose';
}

const VALUE_TONE_CLASS = {
  default: 'text-white',
  cyan: 'text-cyan-300',
  blue: 'text-blue-300',
  amber: 'text-amber-300',
  rose: 'text-rose-300',
};

export function MetricCard({ label, value, detail, tone = 'default' }: MetricCardProps) {
  return (
    <div className="rounded-lg border border-slate-800/80 bg-[#0D1526] px-5 py-4">
      <div className="text-xs font-medium text-slate-400">{label}</div>
      <div className={`mt-2 text-2xl font-semibold tracking-tight font-numeric ${VALUE_TONE_CLASS[tone]}`}>
        {value}
      </div>
      {detail && <div className="mt-1.5 text-xs text-slate-500 truncate">{detail}</div>}
    </div>
  );
}
