export type Rating = 'good' | 'needs-work' | 'poor';

/** Google's Core Web Vitals thresholds: [good up to, poor above]. */
export const THRESHOLDS = {
  lcp: [2500, 4000],
  fcp: [1800, 3000],
  ttfb: [800, 1800],
  inp: [200, 500],
  cls: [0.1, 0.25],
} as const;

export type Metric = keyof typeof THRESHOLDS;

export function rate(metric: Metric, value: number | null | undefined): Rating | null {
  if (value === null || value === undefined) return null;
  const [good, poor] = THRESHOLDS[metric];
  if (value <= good) return 'good';
  if (value <= poor) return 'needs-work';
  return 'poor';
}

export const RATING_LABEL: Record<Rating, string> = {
  good: 'Good',
  'needs-work': 'Needs work',
  poor: 'Poor',
};
