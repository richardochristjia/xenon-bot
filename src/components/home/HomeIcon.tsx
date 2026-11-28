const paths = {
  arrow: "M4 12h15m-5-5 5 5-5 5",
  external: "M13 4h7v7m0-7-9 9m6 0v6H5V7h6",
  terminal: "M4 5h16v14H4zM7 9l3 3-3 3m6 0h4",
  moon: "M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5z",
  alert: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 5v5m0 3v.01",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 4v5l3 2",
  pencil: "M5 16l-1 4 4-1L20 7l-3-3L5 16zm9-9 3 3",
  plan: "M6 3h8l4 4v14H6zm8 0v5h4m-9 4h6m-6 4h6",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  check: "m5 12 4 4 10-10",
  plus: "M12 5v14M5 12h14",
  crew: "M9 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm7 1a3 3 0 0 1 0 6M3 20v-2a6 6 0 0 1 12 0v2m3-6a4 4 0 0 1 3 4v2",
  diamond: "m12 4 8 8-8 8-8-8z",
  rocket: "M13 5c2-2 6-2 7-1 1 1 1 5-1 7l-7 7-6-6zm-7 7-3 2v4l5-2m4 2-2 3h4l2-3m-1-9h.01",
  pull: "M6 8v8m12 0V9a4 4 0 0 0-4-4h-2m2-2-2 2 2 2M6 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 12a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm12 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
};
export type HomeIconName = keyof typeof paths;

export function HomeIcon({ name, size = 14 }: { name: HomeIconName; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}
