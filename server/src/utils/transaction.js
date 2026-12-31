import mongoose from 'mongoose';
import { isTransactionsSupported } from '../config/db.js';

const locks = new Map();

/**
 * Per-key asynchronous mutex to serialize concurrent operations (bids, settlements, trades)
 * even when running against standalone MongoDB where multi-doc transactions are unavailable.
 */
export async function withLock(key, fn) {
  const k = String(key);
  const previous = locks.get(k) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => current, () => current);
  locks.set(k, tail);

  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(k) === tail) {
      locks.delete(k);
    }
  }
}

/**
 * Runs work inside a MongoDB transaction if supported (replica set / mongos),
 * otherwise executes directly (protected by the caller's room/entity lock).
 */
export async function runAtomic(work, lockKey = null) {
  const exec = async () => {
    if (!isTransactionsSupported()) {
      return work(null);
    }
    const session = await mongoose.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        result = await work(session);
      });
      return result;
    } finally {
      await session.endSession();
    }
  };

  if (lockKey) {
    return withLock(lockKey, exec);
  }
  return exec();
}

export function sessionOpt(session) {
  return session ? { session } : {};
}
