import mongoose from 'mongoose';
import { env } from './env.js';

let transactionsSupported = false;

export async function connectDB(uri = env.mongoUri) {
  await mongoose.connect(uri);
  await detectTransactionSupport();
  return mongoose.connection;
}

export async function detectTransactionSupport() {
  try {
    const admin = mongoose.connection.db.admin();
    const hello = await admin.command({ hello: 1 });
    transactionsSupported = Boolean(hello.setName || hello.msg === 'isdbgrid');
  } catch {
    transactionsSupported = false;
  }
  return transactionsSupported;
}

export function isTransactionsSupported() {
  return transactionsSupported;
}

export async function disconnectDB() {
  await mongoose.disconnect();
}
