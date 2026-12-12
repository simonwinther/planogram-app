import type { SVGProps, ReactNode } from 'react';
const paths = {
  pen: <><path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15l-1 6Z"/><path d="m4 15 5 5"/></>,
  number: <path d="M10 4 8 20M17 4l-2 16M4 9h16M3 15h16"/>,
  eraser: <path d="m15 3 6 6a1.4 1.4 0 0 1 0 2l-9 9H6l-4-4a1.4 1.4 0 0 1 0-2L13 3a1.4 1.4 0 0 1 2 0ZM7 9l8 8M12 20h9"/>,
  undo: <path d="m8 4-5 5 5 5M3 9h11a6 6 0 0 1 0 12"/>,
  redo: <path d="m16 4 5 5-5 5M21 9H10a6 6 0 0 0 0 12"/>,
  chevronDown: <path d="m6 9 6 6 6-6"/>,
  chevronRight: <path d="m9 6 6 6-6 6"/>,
  check: <path d="m5 12 4 4L19 6"/>,
  share: <path d="M12 15V3m-4 4 4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>,
  expand: <path d="M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5"/>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  trash: <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>,
  image: <><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m3 16 5-5 4 4 4-4 5 5"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  zoomIn: <><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5M7 10.5h7M10.5 7v7"/></>,
  zoomOut: <><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5M7 10.5h7"/></>,
  hand: <path d="M8 13V5a2 2 0 0 1 4 0v7-8a2 2 0 0 1 4 0v8-6a2 2 0 0 1 4 0v8c0 5-3 8-7 8-3 0-5-2-6-4l-4-6a2 2 0 0 1 3-2l2 3Z"/>,
  settings: <path d="M4 6h7M15 6h5M4 18h5M13 18h7M13 3v6M11 15v6M4 12h1M9 12h11M7 9v6"/>,
  more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  arrowRight: <path d="M4 12h16m-6-6 6 6-6 6"/>,
  camera: <><path d="m8 5 2-2h4l2 2h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/><circle cx="12" cy="12" r="4"/></>,
  download: <path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>,
  upload: <path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>,
  warning: <><path d="m10 4-8 14a2 2 0 0 0 2 3h16a2 2 0 0 0 2-3L14 4a2.3 2.3 0 0 0-4 0Z"/><path d="M12 9v4M12 17h.01"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18M8 15h2M14 15h2"/></>,
  refresh: <path d="M20 7a9 9 0 1 0 1 8M20 3v5h-5"/>,
  copy: <><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></>,
  menu: <path d="M4 6h16M4 12h16M4 18h16"/>,
  help: <><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4M12 17h.01"/></>,
  machine: <><rect x="4" y="2" width="16" height="20" rx="3"/><path d="M7 6h7v10H7zM17 7v2M17 12h.01M8 19h8M7 11h7"/></>,
} satisfies Record<string, ReactNode>;
export type IconName = keyof typeof paths;
export default function Icon({ name, size = 20, strokeWidth = 1.8, ...props }: SVGProps<SVGSVGElement> & { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name]}</svg>;
}
