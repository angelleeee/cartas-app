import { Icono, type NombreIcono } from "./Iconos";

interface Props {
  label: string;
  value: string;
  tone?: "default" | "positive" | "negative";
  hint?: string;
  icono?: NombreIcono;
}

const TONE_CLASSES: Record<string, string> = {
  default: "text-ink",
  positive: "text-positive",
  negative: "text-negative",
};

export function StatCard({ label, value, tone = "default", hint, icono }: Props) {
  return (
    <div className="bg-surface border border-border rounded-lg px-5 py-4 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm text-ink-muted">{label}</p>
        {icono && (
          <span className="rounded-md bg-gold-soft/60 text-gold-dark p-1.5 -mt-1 -mr-1">
            <Icono nombre={icono} />
          </span>
        )}
      </div>
      <p className={`text-2xl font-semibold tracking-tight mt-1 ${TONE_CLASSES[tone]}`}>{value}</p>
      {hint && <p className="text-xs text-ink-muted mt-1">{hint}</p>}
    </div>
  );
}
