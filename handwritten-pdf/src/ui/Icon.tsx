const PATHS = {
  letters: 'M4 20l1-4.5L16.5 4a2 2 0 0 1 3 0l.5.5a2 2 0 0 1 0 3L8.500 19 4 20zM14 6.500l3.500 3.500',
  layout: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h3.500',
  pen: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5',
  scan: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M4 12h16',
  output: 'M6 3h9l4 4v14H6zM9 17l3-3.500 2 2 1.500-1.500L17 17M10.500 10.500h.01',
  open: 'M3 19V5h6l2 2.500h10V19z',
  save: 'M12 4v11M7.500 11l4.500 4.500L16.500 11M5 20h14',
  less: 'M6 12h12',
  more: 'M6 12h12M12 6v12',
  again: 'M19.500 12a7.500 7.500 0 1 1-2.300-5.400M19.500 3.500v4h-4',
  back: 'M14.500 5.500L8 12l6.500 6.500',
} as const;

export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);
