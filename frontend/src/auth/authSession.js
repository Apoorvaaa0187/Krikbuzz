export function shouldClearStoredSession(error) {
  return error?.status === 401;
}
