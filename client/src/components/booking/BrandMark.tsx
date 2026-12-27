export function BrandMark({ className }: { className?: string }) {
  return (
    <div
      className={
        className ??
        "flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-ink"
      }
    >
      <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden>
        <path d="M3.6 5.6h6.2a6.4 6.4 0 0 1 0 12.8H3.6z" fill="#E4A33C" />
        <circle cx="9" cy="12" r="3.1" fill="#1B2838" />
        <circle cx="9" cy="12" r="1.15" fill="#FAD696" />
        <path
          d="M14.4 8.2 20.4 6.6M14.6 12H20.6M14.4 15.8 20.4 17.4"
          stroke="#F8F6F1"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
