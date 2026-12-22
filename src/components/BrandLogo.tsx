export function BrandLogo({ size = 38 }: { size?: number }) {
  return (
    <div
      style={{ width: size, height: size }}
      className="relative flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 via-indigo-500 to-purple-600 shadow-lg shadow-indigo-500/30 ring-1 ring-white/25"
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 40" className="h-[64%] w-[64%]" fill="none">
        <path
          d="M14 13L6 20L14 27"
          stroke="white"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M26 13L34 20L26 27"
          stroke="white"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M22.5 10L17.5 30"
          stroke="#67e8f9"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
