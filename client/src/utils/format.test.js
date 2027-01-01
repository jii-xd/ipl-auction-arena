import test from 'node:test';
import assert from 'node:assert/strict';
import { CRORE, LAKH, formatRupees, generateRequestId, nextIncrement, nextNormalBid } from './format.js';
import { playBidSfx, playCountdownBeepSfx, playRtmPromptSfx, playSoldSfx, playUnsoldSfx } from './sfx.js';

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

test('generateRequestId returns unique IDs even without crypto.randomUUID', () => {
  const id1 = generateRequestId();
  const id2 = generateRequestId();
  assert.ok(typeof id1 === 'string' && id1.length >= 12);
  assert.notEqual(id1, id2);
});

test('sfx helpers are safe no-ops in non-browser runtimes without throwing', () => {
  assert.doesNotThrow(() => {
    playBidSfx('b1');
    playCountdownBeepSfx('c5', 5);
    playRtmPromptSfx('r1');
    playSoldSfx('s1');
    playUnsoldSfx('u1');
  });
});
