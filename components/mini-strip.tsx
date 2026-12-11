import type { StripView } from "@/lib/strips";

/** Small HTML version of a strip, used in lists. */
export function MiniStrip({ strip, className = "" }: { strip: StripView; className?: string }) {
  const rows = Array.from({ length: strip.poses }, (_, i) => i);
  return (
    <div className={`relative rounded-[5px] bg-film px-4 py-3 ${className}`}>
      <div className="sprockets absolute inset-y-2 left-0.5 w-3 opacity-80" style={{ backgroundSize: "12px 12px" }} />
      <div className="sprockets absolute inset-y-2 right-0.5 w-3 opacity-80" style={{ backgroundSize: "12px 12px" }} />
      <div className="grid grid-cols-2 gap-1">
        {rows.flatMap((i) =>
          [strip.left.photoIds[i], strip.right.photoIds[i]].map((pid, j) =>
            pid ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={`${i}${j}`} src={`/api/photos/${pid}`} alt="" loading="lazy" className="aspect-square w-full rounded-[1px] bg-ink-soft object-cover grayscale" />
            ) : (
              <div key={`${i}${j}`} className="flex aspect-square w-full items-center justify-center rounded-[1px] bg-[#222] font-mono text-[8px] tracking-widest text-paper/40">
                ···
              </div>
            ),
          ),
        )}
      </div>
    </div>
  );
}

export function PoseThumbs({ ids, label }: { ids: (string | null)[]; label: string }) {
  return (
    <div
      className="grid gap-1.5 rounded-xl bg-film p-1.5"
      style={{ gridTemplateColumns: `repeat(${ids.length}, minmax(0, 1fr))` }}
      aria-label={label}
      role="img"
    >
      {ids.map((pid, i) =>
        pid ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={`/api/photos/${pid}`} alt="" className="aspect-square w-full rounded-md object-cover grayscale" />
        ) : (
          <div key={i} className="aspect-square rounded-md bg-[#222]" />
        ),
      )}
    </div>
  );
}
