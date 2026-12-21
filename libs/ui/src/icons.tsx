import type { ReactNode } from "react";

/** Hand-drawn 24x24 line icons. Names match the profile section icon contract where they overlap. */
const paths = {
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 16v-4M12 8h.01" /></>,
  palette: <><path d="M12 3a9 9 0 1 0 0 18c1 0 1.6-.8 1.6-1.6 0-.5-.2-.8-.4-1.1-.3-.3-.4-.6-.4-1.1 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4.4-4-7.6-9-7.6Z" /><circle cx="7.5" cy="11.5" r=".6" /><circle cx="10" cy="7.5" r=".6" /><circle cx="14.5" cy="7.5" r=".6" /><circle cx="17" cy="11" r=".6" /></>,
  shield: <><path d="M12 21s7-3.5 7-9V5.5L12 3 5 5.5V12c0 5.5 7 9 7 9Z" /><path d="m9 12 2 2 4-4" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M3 20a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 7M21 20a6 6 0 0 0-3.5-5.4" /></>,
  list: <><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M8 2v4M16 2v4M3 9h18M8 13h8M8 17h5" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18" /></>,
  reply: <><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 6 6v5" /></>,
  megaphone: <><path d="M3 11v3a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1Z" /><path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12" /></>,
  user: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></>,
  compass: <><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5Z" /></>,
  scroll: <><path d="M8 21h10a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v14a2 2 0 0 1-4 0v-3h4" /><path d="M10 8h6M10 12h6" /></>,
  cake: <path d="M4 21v-8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8M3 21h18M4 16c1.5 1 3 1 4 0s2.5-1 4 0 2.5 1 4 0 3-1 4 0M12 8v3M12 4.5c.8.7 1 1.6 0 2.5-1-.9-.8-1.8 0-2.5Z" />,
  heart: <path d="M12 20s-8-4.6-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.4 12 20 12 20Z" />,
  star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3l-5.5 2.9 1-6.2L3 9.6l6.2-.9Z" />,
  gift: <><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M5 12v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8M12 8v13M12 8S10.5 3 8 4s0 4 4 4Zm0 0s1.5-5 4-4 0 4-4 4Z" /></>,
  home: <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z" />,
  "graduation-cap": <><path d="m2 9 10-5 10 5-10 5Z" /><path d="M6 11v5c3 2.5 9 2.5 12 0v-5M22 9v6" /></>,
  briefcase: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18" /></>,
  plane: <path d="M10.5 13.5 4 11l1.5-1.5 8 1L17 7c1-1 3-1.5 3.5-1s0 2.5-1 3.5l-3.5 3.5 1 8L15.5 22 13 15.5 9.5 19l.5 2.5L8.5 23 7 19l-4-1.5L4.5 16H7Z" />,
  sparkles: <path d="M10 3 11.8 8.2 17 10l-5.2 1.8L10 17l-1.8-5.2L3 10l5.2-1.8ZM18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8Z" />,
  leaf: <><path d="M5 19c0-9 5-14 15-15 0 10-5 15-14 15Z" /><path d="M5 19 14 10" /></>,
  flag: <path d="M5 21V4M5 4h11l-2 4 2 4H5" />,
  "paw-print": <><circle cx="6" cy="10" r="1.8" /><circle cx="10" cy="6" r="1.8" /><circle cx="14" cy="6" r="1.8" /><circle cx="18" cy="10" r="1.8" /><path d="M12 12c-3 0-6 4-6 6.5 0 1.5 1.5 2 3 1.5s2-.7 3-.7 1.5.2 3 .7 3 0 3-1.5C18 16 15 12 12 12Z" /></>,
  trophy: <path d="M8 4h8v6a4 4 0 0 1-8 0ZM8 6H5a2 2 0 0 0 0 1.5A3.5 3.5 0 0 0 8 11M16 6h3a2 2 0 0 1 0 1.5A3.5 3.5 0 0 1 16 11M12 14v4M8 21h8M9 21v-1a3 3 0 0 1 6 0v1" />,
  "map-pin": <><path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11Z" /><circle cx="12" cy="10" r="2.5" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  sunrise: <path d="M3 18h18M7 15a5 5 0 0 1 10 0M12 4v3M4 9l2 2M20 9l-2 2" />,
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  chat: <><path d="M20 11.5a7.5 7.5 0 0 1-8 7.5 8.7 8.7 0 0 1-3.5-.7L4 20l1.4-3.8A7.3 7.3 0 0 1 4 11.5 7.5 7.5 0 0 1 12 4a7.5 7.5 0 0 1 8 7.5Z" /><path d="M8 12h.01M12 12h.01M16 12h.01" /></>,
  "smile-plus": <><path d="M20.5 12.5A8.5 8.5 0 1 1 11.5 3.5" /><path d="M8.5 14a4 4 0 0 0 6.5 0M9 9.5h.01M14 9.5h.01M18 2v6M15 5h6" /></>,
  pencil: <><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19Z" /><path d="m14.5 6.5 3 3" /></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4h6v3" /></>,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01" /></>,
  pin: <path d="M12 17v5M9 3h6l-1 6 3 4H7l3-4z" />,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  dashboard: <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>,
  communities: <><rect x="3" y="4" width="6" height="6" rx="1.5" /><rect x="3" y="14" width="6" height="6" rx="1.5" /><path d="M13 7h8M13 17h8" /></>,
  switch: <path d="M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  lightbulb: <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z" />,
  text: <path d="M5 7V5h14v2M12 5v14M9 19h6" />,
  choice: <><circle cx="6" cy="7" r="2.2" /><circle cx="6" cy="17" r="2.2" /><path d="M11 7h9M11 17h9" /></>,
  phone: <path d="M5 4h3.5l1.5 4-2 1.5a11 11 0 0 0 6.5 6.5l1.5-2 4 1.5V19a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />,
  email: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3.5 6.5 8.5 6.5 8.5-6.5" /></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9.5" r="1.5" /><path d="m21 15-4.5-4.5a1.5 1.5 0 0 0-2.1 0L7 18" /></>,
  refresh: <path d="M20 11a8 8 0 0 0-14.3-4.2L4 8.5M4 4.5v4h4M4 13a8 8 0 0 0 14.3 4.2l1.7-1.7M20 19.5v-4h-4" />,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
  bell: <path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 8H4c0-1 2-2 2-8M10 20.5a2 2 0 0 0 4 0" />,
  "bell-off": <path d="M6.5 6.6A6 6 0 0 0 6 9c0 6-2 7-2 8h13M9 3.8A6 6 0 0 1 18 9c0 2.1.2 3.6.6 4.7M10 20.5a2 2 0 0 0 4 0M3 3l18 18" />,
  block: <><circle cx="12" cy="12" r="9" /><path d="m5.7 5.7 12.6 12.6" /></>,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof paths;

/** A decorative line icon in the current text color. Always pair it with visible text. */
export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string | undefined }) {
  return (
    <svg className={className} aria-hidden="true" focusable="false" viewBox="0 0 24 24" width={size} height={size} fill="none"
      stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>
  );
}

/** An icon in a tinted rounded square, for settings rows (md) and smaller facts (sm). */
export function IconTile({ name, size = "md" }: { name: IconName; size?: "md" | "sm" }) {
  return <span className="icon-tile" data-size={size} data-icon={name} aria-hidden="true"><Icon name={name} size={size === "sm" ? 18 : 20} /></span>;
}
