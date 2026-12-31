const pendingAutoNextTimers = new Map();

export function hasPendingAutoTimer(roomId) {
  return pendingAutoNextTimers.has(String(roomId));
}

export function cancelAutoNextPlayer(roomId) {
  const key = String(roomId);
  const timerId = pendingAutoNextTimers.get(key);
  if (timerId) {
    clearTimeout(timerId);
    pendingAutoNextTimers.delete(key);
  }
}

export function registerAutoNextTimer(roomId, delayMs, task) {
  const key = String(roomId);
  if (pendingAutoNextTimers.has(key)) return;

  const timerId = setTimeout(async () => {
    try {
      await task();
    } finally {
      pendingAutoNextTimers.delete(key);
    }
  }, delayMs);

  pendingAutoNextTimers.set(key, timerId);
}
