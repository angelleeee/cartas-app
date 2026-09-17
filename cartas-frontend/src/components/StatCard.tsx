interface Props {
  label: string;
  value: string;
  tone?: "default" | "positive" | "negative";
  hint?: string;
}

const TONE_CLASSES: Record<string, string> = {
  default: "text-ink",
  positive: "text-positive",
  negative: "text-negative",
};

export function StatCard({ label, value, tone = "default", hint }: Props) {
  return (
    <div className="bg-surface border border-border rounded-lg px-5 py-4">
      <p className="text-sm text-ink-muted">{label}</p>
      <p className={`text-2xl font-semibold mt-2 ${TONE_CLASSES[tone]}`}>{value}</p>
      {hint && <p className="text-xs text-ink-muted mt-1">{hint}</p>}
    </div>
  );
}
