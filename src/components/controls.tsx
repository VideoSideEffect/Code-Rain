import { useState, type ReactNode } from "react";
import { cn } from "../utils/cn";

export function Section({
  title,
  aside,
  open: initial = false,
  children,
}: {
  title: string;
  aside?: string;
  open?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initial);
  return (
    <section className="border-t border-amber-100/10">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-amber-100/80 transition hover:bg-amber-100/[0.03] hover:text-amber-200"
      >
        <span className="flex items-center gap-2">
          <span className="text-[9px] text-amber-300/60">{open ? "▾" : "▸"}</span>
          <span>{title}</span>
        </span>
        {aside && <span className="text-[10px] font-normal lowercase text-emerald-300/65">{aside}</span>}
      </button>
      {open && <div className="space-y-3 px-4 pb-4 pt-1">{children}</div>}
    </section>
  );
}

export function Button({
  primary,
  active,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  primary?: boolean;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "rounded border px-2.5 py-1.5 text-[11px] font-medium transition active:translate-y-px disabled:opacity-40",
        primary
          ? "border-amber-400/40 bg-amber-500/15 text-amber-100 hover:border-amber-300/70 hover:bg-amber-500/25"
          : active
            ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-100 shadow-[inset_0_0_12px_rgba(16,185,129,0.16)]"
            : "border-amber-100/15 bg-white/[0.03] text-amber-50/75 hover:border-amber-200/35 hover:text-amber-50",
        className,
      )}
    />
  );
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3">
      <span className="min-w-0">
        <span className="block text-[11px] text-amber-50/85">{label}</span>
        {hint && <span className="block text-[10px] leading-snug text-amber-50/42">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative mt-0.5 h-5 w-9 shrink-0 rounded-full border transition",
          checked
            ? "border-emerald-400/60 bg-emerald-500/30"
            : "border-amber-100/20 bg-white/[0.06]",
        )}
      >
        <span
          className={cn(
            "block h-3.5 w-3.5 rounded-full transition-transform",
            checked
              ? "translate-x-[18px] bg-emerald-300 shadow-[0_0_8px_#34d399]"
              : "translate-x-[2px] bg-amber-100/50",
          )}
        />
      </button>
    </label>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 0.01,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block space-y-1">
      <span className="flex items-center justify-between text-[11px]">
        <span className="text-amber-50/70">{label}</span>
        <span className="tabular-nums text-amber-200/90">
          {format ? format(value) : value.toFixed(2)}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="tube-slider w-full"
      />
    </label>
  );
}

export function Meter({
  label,
  value,
  text,
  alert,
}: {
  label: string;
  value: number;
  text: string;
  alert?: boolean;
}) {
  const clamped = Math.max(0, Math.min(1, value));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[10px]">
        <span className="text-amber-50/50">{label}</span>
        <span className={cn("tabular-nums", alert ? "text-amber-300 font-semibold" : "text-amber-100/80")}>
          {text}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
        <div
          className={cn(
            "h-full transition-all duration-150",
            alert ? "bg-amber-400 shadow-[0_0_8px_#f59e0b]" : "bg-emerald-400/80",
          )}
          style={{ width: `${clamped * 100}%` }}
        />
      </div>
    </div>
  );
}
