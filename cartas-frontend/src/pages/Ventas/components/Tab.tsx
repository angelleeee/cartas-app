export function Tab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`text-sm px-3 py-1.5 rounded-md border transition-colors ${
        active
          ? "bg-ink text-white border-ink font-medium"
          : "bg-surface text-ink-muted border-border hover:border-ink/40"
      }`}
    >
      {children}
    </button>
  );
}
