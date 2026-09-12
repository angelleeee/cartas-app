interface Props {
  label: string;
  value: string;
  tone?: "default" | "positive" | "negative";
}

const TONE_CLASSES: Record<string, string> = {
  default: "text-ink",
  positive: "text-positive",
  negative: "text-negative",
};

export function StatCard({ label, value, tone = "default" }: Props) {
  return (
    <div className="bg-surface border border-border rounded-lg px-5 py-4">
      <p className="text-sm text-ink-muted">{label}</p>
      <p className={`text-2xl font-semibold mt-2 ${TONE_CLASSES[tone]}`}>{value}</p>
    </div>
  );
}
