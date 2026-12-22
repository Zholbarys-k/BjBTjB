export function CodeBlock({ code, label = 'Python' }: { code: string; label?: string }) {
  if (!code) return null;
  return (
    <div className="my-4 overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0b1120] shadow-lg">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-4 py-2">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
        </div>
        <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
          {label}
        </span>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-sm leading-relaxed text-slate-100 select-none">
        <code>{code}</code>
      </pre>
    </div>
  );
}
