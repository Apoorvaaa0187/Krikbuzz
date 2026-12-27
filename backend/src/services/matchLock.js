const locks = new Map();

/** Serialize simulator and prediction-window writes for a match in this server process. */
export async function withMatchLock(matchId, operation) {
  const previous = locks.get(matchId) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  locks.set(matchId, current);

  await previous.catch(() => {});
  try {
    return await operation();
  } finally {
    release();
    if (locks.get(matchId) === current) locks.delete(matchId);
  }
}
