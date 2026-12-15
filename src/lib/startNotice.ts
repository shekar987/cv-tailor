// Carry just the count to the welcome screen, once, in this tab and account.
const key = (userId: string) => "start-omitted:" + userId;

export function rememberOmissions(userId: string, count: number) {
  try {
    if (count) sessionStorage.setItem(key(userId), String(count));
    else sessionStorage.removeItem(key(userId));
  } catch { /* Storage may be disabled. The profile is already saved. */ }
}

export function takeOmissions(userId: string) {
  try {
    const count = Number(sessionStorage.getItem(key(userId)));
    sessionStorage.removeItem(key(userId));
    return Number.isSafeInteger(count) && count > 0 ? count : 0;
  } catch {
    return 0;
  }
}
