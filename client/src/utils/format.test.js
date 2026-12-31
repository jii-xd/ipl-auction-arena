import test from 'node:test';
import assert from 'node:assert/strict';
import { CRORE, LAKH, formatRupees, nextIncrement, nextNormalBid } from './format.js';

test('client currency helpers match server increment boundaries', () => {
  assert.equal(nextIncrement(30 * LAKH), 5 * LAKH);
  assert.equal(nextIncrement(95 * LAKH), 5 * LAKH);
  assert.equal(nextIncrement(1 * CRORE), 10 * LAKH);
  assert.equal(nextIncrement(190 * LAKH), 10 * LAKH);
  assert.equal(nextIncrement(2 * CRORE), 25 * LAKH);

  assert.equal(nextNormalBid({ currentPrice: 2 * CRORE, basePrice: 2 * CRORE, hasLeader: false }), 2 * CRORE);
  assert.equal(nextNormalBid({ currentPrice: 2 * CRORE, basePrice: 2 * CRORE, hasLeader: true }), 225 * LAKH);
  assert.equal(formatRupees(150 * CRORE), '₹150 Cr');
});
