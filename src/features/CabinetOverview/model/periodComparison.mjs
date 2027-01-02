const atLocalMidnight = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

const addCalendarDays = (date, days) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export const getPreviousComparisonRange = (period, now = new Date()) => {
  const [periodStart, periodEnd] = period;
  if (!periodStart || !periodEnd) return null;

  const startDate = atLocalMidnight(periodStart);
  const endDate = atLocalMidnight(periodEnd);
  const isCalendarMonth =
    startDate.getDate() === 1 &&
    startDate.getFullYear() === endDate.getFullYear() &&
    startDate.getMonth() === endDate.getMonth() &&
    endDate.getDate() === new Date(endDate.getFullYear(), endDate.getMonth() + 1, 0).getDate();

  if (isCalendarMonth) {
    const previousMonthStart = new Date(startDate.getFullYear(), startDate.getMonth() - 1, 1);
    const previousMonthEnd = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
    return {
      start: previousMonthStart.toISOString(),
      end: previousMonthEnd.toISOString(),
    };
  }

  const today = atLocalMidnight(now);
  const isCurrentPeriod = today >= startDate && today <= endDate;
  const utcDay = (date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const selectedDays = Math.round((utcDay(endDate) - utcDay(startDate)) / 86_400_000) + 1;
  const comparisonDays = isCurrentPeriod
    ? Math.round((utcDay(today) - utcDay(startDate)) / 86_400_000) + 1
    : selectedDays;
  const previousEnd = startDate;
  const previousStart = addCalendarDays(previousEnd, -comparisonDays);

  return {
    start: previousStart.toISOString(),
    end: previousEnd.toISOString(),
  };
};
