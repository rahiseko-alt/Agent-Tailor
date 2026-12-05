import { describe, it, expect } from 'vitest';
import { calculateMoney } from './money-calculator.js';

describe('calculateMoney', () => {
  it('calculates 10% tax with floor rounding', () => {
    const r = calculateMoney([{ description: '作業', quantity: 1, unitPrice: 999, taxRate: 10 }]);
    expect(r.subtotal).toBe(999);
    expect(r.taxTotal).toBe(99); // floor(99.9)
    expect(r.total).toBe(1098);
  });
  it('separates 10% and 8% groups', () => {
    const r = calculateMoney([
      { description: 'a', quantity: 2, unitPrice: 10000, taxRate: 10 },
      { description: 'b', quantity: 3, unitPrice: 1000, taxRate: 8 },
    ]);
    expect(r.byRate).toEqual([
      { taxRate: 10, subtotal: 20000, tax: 2000 },
      { taxRate: 8, subtotal: 3000, tax: 240 },
    ]);
    expect(r.total).toBe(25240);
  });
  it('floors fractional line amounts and handles empty lines', () => {
    expect(calculateMoney([{ description: 'x', quantity: 1.5, unitPrice: 333, taxRate: 10 }]).subtotal).toBe(499);
    expect(calculateMoney([])).toEqual({ byRate: [], subtotal: 0, taxTotal: 0, total: 0 });
  });
});
