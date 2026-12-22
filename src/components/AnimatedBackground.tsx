import type { CSSProperties } from 'react';

const CODE_BADGES: Array<{ text: string; style: CSSProperties; delay: string; rot: string }> = [
  { text: 'def solve(n):', style: { top: '14%', left: '5%' }, delay: '0s', rot: '-6deg' },
  { text: 'O(n log n)', style: { top: '20%', right: '6%' }, delay: '1.4s', rot: '5deg' },
  { text: 'return f(n-1)', style: { bottom: '22%', left: '4%' }, delay: '2.2s', rot: '4deg' },
  { text: 'arr.sort()', style: { bottom: '18%', right: '7%' }, delay: '0.8s', rot: '-5deg' },
  { text: 'while l < r:', style: { top: '52%', left: '2%' }, delay: '3.1s', rot: '-3deg' },
  { text: '<Python />', style: { top: '46%', right: '3%' }, delay: '2.6s', rot: '6deg' },
];

export function AnimatedBackground() {
  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden hero-canvas" aria-hidden="true">
      <div className="absolute inset-0 grid-pattern opacity-60" />

      {/* Soft ambient orbs */}
      <div className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-cyan-500/20 blur-3xl" />
      <div className="absolute -right-24 top-10 h-96 w-96 rounded-full bg-purple-600/25 blur-3xl" />
      <div className="absolute bottom-0 left-1/2 h-80 w-[34rem] -translate-x-1/2 rounded-full bg-indigo-600/25 blur-3xl" />

      {/* Floating informatics code motifs */}
      <div className="hidden md:block">
        {CODE_BADGES.map((b) => (
          <div
            key={b.text}
            className="animate-float-slow absolute rounded-xl border border-cyan-300/15 bg-slate-900/45 px-3.5 py-2 font-mono text-xs font-medium text-cyan-200/65 shadow-xl backdrop-blur-md"
            style={{
              ...b.style,
              animationDelay: b.delay,
              ['--rot' as string]: b.rot,
            }}
          >
            {b.text}
          </div>
        ))}
      </div>
    </div>
  );
}
