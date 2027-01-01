/** Shared line icons for the server-rendered boards and the interactive map. */
const paths = {
  time: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2",
  tag: "M3 4v7l10 10 8-8L11 3H4a1 1 0 0 0-1 1ZM8 7a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z",
  phone: "M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2ZM11 18h2",
  credit: "M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM2 10h20M6 15h4",
  bell: "M6 9a6 6 0 0 1 12 0c0 4 1 6 2.5 8h-17C5 15 6 13 6 9ZM10 20a2.5 2.5 0 0 0 4 0M12 3V2",
  pin: "M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  log: "M3 4v5h5M3 9a9 9 0 1 1 .6 7M12 7v5l3 2",
  shop: "M4 8h16l-1 13H5L4 8ZM8 10V7a4 4 0 1 1 8 0v3",
  storefront: "M4 11v10h16V11M9 21v-6h6v6M5 3h14l3 6a3.35 3.35 0 0 1-6.65 0 3.35 3.35 0 0 1-6.7 0A3.35 3.35 0 0 1 2 9Z",
  cards: "M7 17 3 16 6 3l10 2M10 9l10-2 2 13-10 2Z M15 13l3 2-2 2-2-2Z",
  down: "m6 9 6 6 6-6",
  chart: "M4 19v-5M9 19V9M14 19V5M19 19v-8",
  locate: "M12 2v4m0 12v4M2 12h4m12 0h4M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
};
export function StockIcon({ name, className = "" }: { name: keyof typeof paths; className?: string }) {
  return (
    <svg
      className={`size-4 shrink-0 ${className}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
