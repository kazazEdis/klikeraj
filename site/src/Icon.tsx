const paths = {
  share:
    'M8 11l8-5M8 13l8 5M8 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  box: 'M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  sheet: 'M5 3h14v18H5ZM5 9h14M5 15h14M11 9v12',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',

  weight: 'M8 16l8-8M3 13l8 8m-9-5 6 6M13 3l8 8m-5-9 6 6M4 20l1-1M19 5l1-1',
  bolt: 'M14 2 4 14h7l-1 8 10-13h-7Z',
  bars: 'M2 5h20M6 3v5m12-5v5M5 9l3 5 4-2 4 2 3-5M12 12v9M14 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  moon: 'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  done: 'M4 12l5 5L20 6',
  dial: 'M5 19a10 10 0 1 1 14 0M12 14l5-6',
  log: 'M4 20V4m5 16v-7m5 7V7m5 13V9',
  check: 'M21 12a9 9 0 1 1-5-8M8 11l4 4 9-11',
  water: 'M12 2C10 6 5 10 5 15a7 7 0 0 0 14 0c0-5-5-9-7-13Z M9 15q0 2 2 3',
  book: 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  star: 'M12 2l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1Z',
  heart: 'M12 21 3 12C-2 4 8 1 12 7c4-6 14-3 9 5Z',
  hash: 'M10 3 6 21M18 3l-4 18M3 9h18M2 15h18',
  history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v6l4 2',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  settings:
    'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  down: 'M6 9l6 6 6-6',
  more: 'M5 12h.6m6.1 0h.6m6.1 0h.6',
  focus: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  grip: 'M9 5v.01M9 12v.01M9 19v.01M15 5v.01M15 12v.01M15 19v.01',
  close: 'M5 5l14 14M19 5 5 19',
  list: 'M4 6h16M4 12h16M4 18h16',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  cloud: 'M6 18a5 5 0 0 1 0-10 7 7 0 0 1 13 2 4 4 0 0 1 0 8M9 15l3 3 5-6',
  reset: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  undo: 'M9 4l-6 6 6 6M3 10h11q7 0 7 9',
  edit: 'M4 16 17 3l4 4L8 20l-5 1Z',
};
export default function Icon({
  name,
  size = 20,
}: {
  name: keyof typeof paths;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={['more', 'grip'].includes(name) ? 3 : 1.9}
    >
      <path d={paths[name]} />
    </svg>
  );
}
