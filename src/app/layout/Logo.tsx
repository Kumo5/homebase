/** App-Zeichen (dasselbe wie public/logo.svg), als Komponente damit es sich der Farbe anpasst. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" className={className} aria-hidden>
      <rect width="512" height="512" rx="112" className="fill-primary" />
      <path
        d="M150 372V236L256 152l106 84v136h-74v-76h-64v76z"
        fill="none"
        className="stroke-primary-foreground"
        strokeWidth="30"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
