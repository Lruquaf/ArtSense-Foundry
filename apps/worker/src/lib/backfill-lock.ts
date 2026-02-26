/**
 * Global backfill lock: aynı anda yalnızca bir backfill (gap veya incremental) çalışsın.
 * Provider rate limit'lerine takılmamak için cron gap backfill ile API backfill'in çakışması engellenir.
 */

const BACKFILL_LOCK_TIMEOUT_MS = 5 * 60 * 1000; // 5 dakika

let backfillLock = {
	isLocked: false,
	lockedAt: null as number | null,
};

export function acquireBackfillLock(): boolean {
	const now = Date.now();
	if (backfillLock.isLocked && backfillLock.lockedAt !== null) {
		const lockAge = now - backfillLock.lockedAt;
		if (lockAge < BACKFILL_LOCK_TIMEOUT_MS) return false;
		console.warn("[backfill-lock] Timeout, clearing stale lock");
		backfillLock.isLocked = false;
		backfillLock.lockedAt = null;
	}
	backfillLock.isLocked = true;
	backfillLock.lockedAt = now;
	return true;
}

export function releaseBackfillLock(): void {
	backfillLock.isLocked = false;
	backfillLock.lockedAt = null;
}
