import assert from 'node:assert/strict';
import test from 'node:test';
import { getPreviousComparisonRange } from './periodComparison.mjs';

const iso = (year, month, day) => new Date(year, month - 1, day).toISOString();

test('returns null when either date boundary is missing', () => {
  assert.equal(getPreviousComparisonRange([new Date(2027, 0, 1), null]), null);
  assert.equal(getPreviousComparisonRange([null, new Date(2027, 0, 31)]), null);
});

test('compares a full calendar month with the full previous month', () => {
  const result = getPreviousComparisonRange(
    [new Date(2027, 0, 1), new Date(2027, 0, 31)],
    new Date(2027, 0, 15),
  );

  assert.deepEqual(result, { start: iso(2026, 12, 1), end: iso(2027, 1, 1) });
});

test('handles leap-year February as a complete calendar month', () => {
  const result = getPreviousComparisonRange(
    [new Date(2028, 1, 1), new Date(2028, 1, 29)],
    new Date(2028, 1, 12),
  );

  assert.deepEqual(result, { start: iso(2028, 1, 1), end: iso(2028, 2, 1) });
});

test('compares a completed custom range with an equally long preceding range', () => {
  const result = getPreviousComparisonRange(
    [new Date(2027, 1, 10), new Date(2027, 1, 14)],
    new Date(2027, 2, 1),
  );

  assert.deepEqual(result, { start: iso(2027, 2, 5), end: iso(2027, 2, 10) });
});

test('compares a running custom range using only elapsed days', () => {
  const result = getPreviousComparisonRange(
    [new Date(2027, 1, 10), new Date(2027, 1, 20)],
    new Date(2027, 1, 13, 12),
  );

  assert.deepEqual(result, { start: iso(2027, 2, 6), end: iso(2027, 2, 10) });
});

test('compares a future custom range using its full duration', () => {
  const result = getPreviousComparisonRange(
    [new Date(2027, 1, 10), new Date(2027, 1, 14)],
    new Date(2027, 1, 1),
  );

  assert.deepEqual(result, { start: iso(2027, 2, 5), end: iso(2027, 2, 10) });
});
