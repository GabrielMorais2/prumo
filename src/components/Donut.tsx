export type Slice = { id: string; label: string; value: number; color: string };

export default function Donut({ slices, activeId, onHover }: {
  slices: Slice[];
  activeId?: string;
  onHover?: (id?: string) => void;
}) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  let acc = 0;
  return (
    <svg viewBox="0 0 36 36" className="size-full" aria-hidden="true" onPointerLeave={() => onHover?.()}>
      <circle cx="18" cy="18" r="15.9155" fill="none" className="chart-track" strokeWidth="4" />
      {total > 0 &&
        slices.map((s) => {
          const p = (s.value / total) * 100;
          const el = (
            <circle
              key={s.id}
              cx="18" cy="18" r="15.9155" fill="none"
              stroke={s.color} strokeWidth="4"
              onPointerEnter={() => onHover?.(s.id)}
              className={`transition-opacity duration-chart motion-reduce:transition-none ${activeId && activeId !== s.id ? "opacity-35" : ""}`}
              strokeDasharray={`${p} ${100 - p}`}
              strokeDashoffset={25 - acc}
            />
          );
          acc += p;
          return el;
        })}
    </svg>
  );
}
