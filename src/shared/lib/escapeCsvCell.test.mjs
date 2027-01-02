import assert from 'node:assert/strict';
import test from 'node:test';
import { escapeCsvCell } from './escapeCsvCell.mjs';

test('quotes every cell and doubles embedded quotes', () => {
  assert.equal(escapeCsvCell('Кафе "У дома"'), '"Кафе ""У дома"""');
});

test('protects formula-like text values', () => {
  for (const value of ['=1+1', '+SUM(A1:A2)', '-1+2', '@SUM(A1)', '  =HYPERLINK("x")']) {
    assert.equal(escapeCsvCell(value).startsWith('"\''), true, value);
  }
});

test('does not alter numeric negative amounts', () => {
  assert.equal(escapeCsvCell(-125.5), '"-125.5"');
});

test('preserves ordinary text and empty values', () => {
  assert.equal(escapeCsvCell('Продукты'), '"Продукты"');
  assert.equal(escapeCsvCell(''), '""');
});
