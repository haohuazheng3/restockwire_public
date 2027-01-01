/** White wire "W" and a mint live signal. Run `npx tsx scripts/icons.tsx` after changing the mark. */
export function LogoMark({ size = 28, variant = "tile" }: {
  size?: number;
  variant?: "tile" | "apple" | "maskable" | "badge";
}) {
  const tile = variant === "tile";
  const badge = variant === "badge";
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      {!badge && (
        <>
          <rect width="64" height="64" rx={tile ? 15 : 0} fill="#1558ee" />
          <path
            d={tile ? "M0 50Q38 54 64 22V49Q64 64 49 64H15Q0 64 0 50Z" : "M0 50Q38 54 64 22V64H0Z"}
            fill="#1246cf"
          />
        </>
      )}
      <g transform={variant === "maskable" ? "translate(6.4 6.4) scale(.8)" : undefined}>
        <path d="M12 21L21 46L32 23L41 46L49 26" stroke="white" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={53} cy={15} r={5.5} fill={badge ? "white" : "#63ffce"} />
      </g>
    </svg>
  );
}

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex min-w-0 max-w-full items-center gap-2 ${className}`}>
      <LogoMark />
      <span className="min-w-0 truncate font-display text-[1.15rem] font-semibold leading-none tracking-[-0.022em] text-ink">
        RestockWire
      </span>
    </span>
  );
}
