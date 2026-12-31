import test from 'node:test';
import assert from 'node:assert/strict';
import { CRORE, LAKH } from '../config/constants.js';
import { formatRupees, nextIncrement, nextNormalBid, parseCurrencyToRupees } from '../utils/currency.js';
import { calculateRetentionPlan } from '../services/retentionService.js';
import { parseCSV } from '../utils/csvXlsx.js';

test('increment boundaries follow exact IPL rules', () => {
  // ₹30L -> ₹35L
  assert.equal(nextIncrement(30 * LAKH), 5 * LAKH);
  // ₹95L -> ₹1 Cr -> ₹1.10 Cr
  assert.equal(nextIncrement(95 * LAKH), 5 * LAKH);
  assert.equal(nextIncrement(1 * CRORE), 10 * LAKH);
  // ₹1.90 Cr -> ₹2 Cr -> ₹2.25 Cr
  assert.equal(nextIncrement(190 * LAKH), 10 * LAKH);
  assert.equal(nextIncrement(2 * CRORE), 25 * LAKH);
  assert.equal(nextIncrement(15 * CRORE), 25 * LAKH);
});

test('nextNormalBid uses basePrice for opening bid and increment thereafter', () => {
  assert.equal(nextNormalBid({ currentPrice: 2 * CRORE, basePrice: 2 * CRORE, hasLeader: false }), 2 * CRORE);
  assert.equal(nextNormalBid({ currentPrice: 2 * CRORE, basePrice: 2 * CRORE, hasLeader: true }), 225 * LAKH);
});

test('currency parsing and formatting use exact integer rupees', () => {
  assert.equal(parseCurrencyToRupees('2 Cr'), 2 * CRORE);
  assert.equal(parseCurrencyToRupees('30L'), 30 * LAKH);
  assert.equal(formatRupees(150 * CRORE), '₹150 Cr');
  assert.equal(formatRupees(35 * LAKH), '₹35 L');
});

test('2025 IPL retention slab calculation assigns fixed slots accurately', () => {
  const players = [
    { _id: '1', player: { _id: 'p1', name: 'Capped 1', capped: true } },
    { _id: '2', player: { _id: 'p2', name: 'Capped 2', capped: true } },
    { _id: '3', player: { _id: 'p3', name: 'Uncapped 1', capped: false } },
    { _id: '4', player: { _id: 'p4', name: 'Capped 3', capped: true } },
    { _id: '5', player: { _id: 'p5', name: 'Capped 4', capped: true } },
    { _id: '6', player: { _id: 'p6', name: 'Capped 5', capped: true } }
  ];

  const plan = calculateRetentionPlan(players);
  assert.equal(plan.totalCost, (18 + 14 + 4 + 11 + 18 + 14) * CRORE);
  assert.deepEqual(
    plan.assignments.map((a) => a.cost),
    [18 * CRORE, 14 * CRORE, 4 * CRORE, 11 * CRORE, 18 * CRORE, 14 * CRORE]
  );
});

test('CSV parser handles quoted fields and normalized headers', () => {
  const rows = parseCSV('Name,Role,Nationality,Base Price,Skillset\n"Virat Kohli",Batter,India,2 Cr,"Top order, Anchor"');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'Virat Kohli');
  assert.equal(rows[0].skillset, 'Top order, Anchor');
});
