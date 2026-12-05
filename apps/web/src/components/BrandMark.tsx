/** The WHATS POPPIN mark: a map pin that "pops". Same drawing as public/logo.svg and the app icons. */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="15" fill="var(--color-primary)" />
      <path d="M29 55C29 55 14 39.5 14 30A15 15 0 0 1 44 30C44 39.5 29 55 29 55Z" fill="#fff" />
      <circle cx="29" cy="30" r="6" fill="var(--color-primary)" />
      <g stroke="#fff" strokeWidth="4.2" strokeLinecap="round" fill="none">
        <path d="M47 17 52 12" />
        <path d="M49.5 26 56 25" />
        <path d="M38.5 9.5 39.5 4" />
      </g>
    </svg>
  );
}
