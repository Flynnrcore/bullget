export type ComparisonDateRange = readonly [Date | null, Date | null];

export function getPreviousComparisonRange(
  period: ComparisonDateRange,
  now?: Date,
): { start: string; end: string } | null;
