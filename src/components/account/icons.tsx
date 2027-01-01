/**
 * Pictures for the dashboard rows (Section `icon`) and the notification pills: 20 px line icons, one stroke width,
 * drawn in whatever colour the row gives them. Plain SVG, so server and client components can both render them.
 */
import type { ReactNode } from "react";

const I = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
);

export const BellIcon = () => <I><path d="M6 17V11a6 6 0 1 1 12 0v6l1.5 2h-15z" /><path d="M10 21h4" /></I>;
export const PhoneIcon = () => <I><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" /></I>;
export const StoreIcon = () => <I><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></I>;
export const CardIcon = () => <I><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="M3 10h18M7 15h3" /></I>;
export const BoltIcon = () => <I><path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z" /></I>;
export const ClockIcon = () => <I><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></I>;
export const TimelineIcon = () => <I><path d="M7 4v16" /><circle cx="7" cy="7" r="1.6" fill="currentColor" stroke="none" /><circle cx="7" cy="12" r="1.6" fill="currentColor" stroke="none" /><circle cx="7" cy="17" r="1.6" fill="currentColor" stroke="none" /><path d="M11 7h8M11 12h6M11 17h8" /></I>;
export const HourglassIcon = () => <I><path d="M7 3h10M7 21h10M8 3v3.5a4 4 0 0 0 1.6 3.2L12 12l2.4-2.3A4 4 0 0 0 16 6.5V3M8 21v-3.5a4 4 0 0 1 1.6-3.2L12 12l2.4 2.3a4 4 0 0 1 1.6 3.2V21" /></I>;
export const GlobeIcon = () => <I><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.6 2.5 14.4 0 17M12 3.5c-2.5 2.6-2.5 14.4 0 17" /></I>;
export const InboxIcon = () => <I><path d="M4 13.5 6.3 5.5h11.4L20 13.5V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18z" /><path d="M4 13.5h4.5l1 2.5h5l1-2.5H20" /></I>;
export const MailIcon = () => <I><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="m4 7.5 8 6 8-6" /></I>;
export const TrashIcon = () => <I><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 11.2A1.5 1.5 0 0 0 8.8 19.6h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7M10 11v5M14 11v5" /></I>;
// RestockWire's rows: products, price limits, retailers, alert types, help.
export const BoxIcon = () => <I><path d="M12 3 4 7v10l8 4 8-4V7z" /><path d="m4 7 8 4 8-4M12 11v10" /></I>;
export const TagIcon = () => <I><path d="M3.5 12.2V5A1.5 1.5 0 0 1 5 3.5h7.2l8.3 8.3a1.5 1.5 0 0 1 0 2.1l-6.6 6.6a1.5 1.5 0 0 1-2.1 0z" /><circle cx="8" cy="8" r="1.4" /></I>;
export const ShopIcon = () => <I><path d="M4.5 11v8.5h15V11" /><path d="M3 9.5 5 4.5h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z" /><path d="M10 19.5v-5h4v5" /></I>;
export const TruckIcon = () => <I><path d="M2.5 6.5h11v10h-11z" /><path d="M13.5 10h4l3 3.5v3h-7" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></I>;
export const HelpIcon = () => <I><circle cx="12" cy="12" r="8.5" /><path d="M9.6 9.6a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1.1.9-1.1 1.7" /><path d="M12 16.7v.1" /></I>;
