import { useMemo } from "react";
import { encodeQr } from "../utils/qr";

export function QrCode({ value, size = 148, label }: { value: string; size?: number; label?: string }) {
  const path = useMemo(() => {
    try {
      const { size: n, modules } = encodeQr(value);
      const parts: string[] = [];
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (modules[r * n + c]) {
            parts.push(`M${c},${r}h1v1h-1z`);
          }
        }
      }
      return { n, d: parts.join("") };
    } catch {
      return null;
    }
  }, [value]);

  if (!path) return null;
  const quiet = 3;
  const vb = path.n + quiet * 2;

  return (
    <div className="inline-flex flex-col items-center gap-1.5 rounded-lg bg-white p-2.5 shadow-md">
      <svg
        width={size}
        height={size}
        viewBox={`${-quiet} ${-quiet} ${vb} ${vb}`}
        shapeRendering="crispEdges"
        aria-label={label || value}
      >
        <rect x={-quiet} y={-quiet} width={vb} height={vb} fill="#ffffff" />
        <path d={path.d} fill="#0a0c0b" />
      </svg>
      {label && <span className="font-mono text-[9.5px] font-semibold text-neutral-800">{label}</span>}
    </div>
  );
}
