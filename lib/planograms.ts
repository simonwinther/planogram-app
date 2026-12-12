export const MAX_MACHINES = 4;

export type PlanogramImage = {
  id: string;
  position: number;
  filename: string;
  original_name: string;
};

export type Planogram = {
  id: string;
  month_start: string;
  month_end: string;
  created_at: string;
  images: PlanogramImage[];
};

const MONTHS = [
  'Januar', 'Februar', 'Marts', 'April', 'Maj', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'December'
];

const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Maj', 'Jun',
  'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dec'
];

export function formatMonthRangeShort(start: string, end: string): string {
  const [sy, sm] = start.split('-').map(Number);
  const [ey, em] = end.split('-').map(Number);

  if (start === end) return `${MONTHS_SHORT[sm - 1]} ${sy}`;
  if (sy === ey) return `${MONTHS_SHORT[sm - 1]} – ${MONTHS_SHORT[em - 1]} ${sy}`;

  return `${MONTHS_SHORT[sm - 1]} ${sy} – ${MONTHS_SHORT[em - 1]} ${ey}`;
}

export function formatMonthRange(start: string, end: string): string {
  const [sy, sm] = start.split('-').map(Number);
  const [ey, em] = end.split('-').map(Number);
  const startLabel = `${MONTHS[sm - 1]} ${sy}`;
  const endLabel = `${MONTHS[em - 1]} ${ey}`;

  if (start === end) return startLabel;

  return `${startLabel} - ${endLabel}`;
}
