/** In-process waiters — wakes client long-polls on pending publish or fulfill complete. */

type Waiter = {
  resolve: () => void;
  timer: ReturnType<typeof setTimeout>;
};

const waitersByVin = new Map<string, Set<Waiter>>();

function vinKey(vin: string): string {
  return vin.trim().toUpperCase();
}

/** Hold until admin publish signals this VIN or timeout (then client reconnects). */
export function waitForVinLookupPublish(vin: string, timeoutMs: number): Promise<void> {
  const key = vinKey(vin);
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const set = waitersByVin.get(key);
      set?.delete(waiter);
      if (set?.size === 0) waitersByVin.delete(key);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    const waiter: Waiter = { resolve: finish, timer };
    if (!waitersByVin.has(key)) waitersByVin.set(key, new Set());
    waitersByVin.get(key)!.add(waiter);
  });
}

/** Call after pending publish or provider fulfill finishes — releases waiting report tabs. */
export function notifyVinLookupPublished(vin: string): void {
  const key = vinKey(vin);
  const set = waitersByVin.get(key);
  if (!set?.size) return;
  for (const waiter of set) {
    clearTimeout(waiter.timer);
    waiter.resolve();
  }
  waitersByVin.delete(key);
}
