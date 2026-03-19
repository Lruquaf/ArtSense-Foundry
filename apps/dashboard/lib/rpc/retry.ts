type UnknownRecord = Record<string, unknown>;

function normalizeError(err: unknown): { message: string; status?: number; code?: string } {
	if (err instanceof Error) {
		return { message: err.message, status: (err as any).status, code: (err as any).code };
	}

	if (typeof err === "string") {
		return { message: err };
	}

	if (err && typeof err === "object") {
		const obj = err as UnknownRecord;
		const message =
			(typeof obj.message === "string" && obj.message) ||
			(typeof obj.error === "string" && obj.error) ||
			(typeof obj.reason === "string" && obj.reason) ||
			JSON.stringify(obj);
		const status =
			(typeof obj.status === "number" && obj.status) ||
			(typeof obj.statusCode === "number" && obj.statusCode) ||
			(typeof obj.response === "object" && obj.response && typeof (obj.response as any).status === "number"
				? (obj.response as any).status
				: undefined);
		const code = typeof obj.code === "string" ? obj.code : undefined;
		return { message: String(message), status, code };
	}

	return { message: String(err) };
}

export function isRateLimitError(err: unknown): boolean {
	const { message, status, code } = normalizeError(err);
	const m = message.toLowerCase();

	if (status === 429 || status === 503 || status === 504) return true;
	if (code === "429" || code === "RATE_LIMIT") return true;

	// Common wording across providers
	return (
		m.includes("rate limit") ||
		m.includes("too many requests") ||
		m.includes("throttl") ||
		m.includes("exceeded") && m.includes("limit") ||
		m.includes("429")
	);
}

export function toError(err: unknown): Error {
	if (err instanceof Error) return err;
	const { message } = normalizeError(err);
	return new Error(message);
}

function sleep(ms: number): Promise<void> {
	return new Promise((r) => setTimeout(r, ms));
}

// Global concurrency limiter for RPC calls to avoid multi-hook bursts.
const RPC_CONCURRENCY_LIMIT = 4;
let rpcInFlight = 0;
const rpcWaiters: Array<() => void> = [];

async function acquireRpcSlot(): Promise<void> {
	if (rpcInFlight < RPC_CONCURRENCY_LIMIT) {
		rpcInFlight++;
		return;
	}

	await new Promise<void>((resolve) => {
		rpcWaiters.push(() => {
			rpcInFlight++;
			resolve();
		});
	});
}

function releaseRpcSlot(): void {
	rpcInFlight = Math.max(0, rpcInFlight - 1);
	const next = rpcWaiters.shift();
	if (next) next();
}

let lastRateLimitWarnAt = 0;
const RATE_LIMIT_WARN_COOLDOWN_MS = 20_000;

function maybeWarnRateLimit(err: unknown, attempt: number): void {
	if (!isRateLimitError(err)) return;
	const now = Date.now();
	if (now - lastRateLimitWarnAt < RATE_LIMIT_WARN_COOLDOWN_MS) return;
	lastRateLimitWarnAt = now;

	const { message, status } = normalizeError(err);
	console.warn(`[rpc] rate limited (status=${status ?? "?"}) — retrying (attempt ${attempt})`, message);
}

export async function withRetry<T>(
	fn: () => Promise<T>,
	opts?: {
		retries?: number;
		baseDelayMs?: number;
		maxDelayMs?: number;
		retryOn?: (err: unknown) => boolean;
	}
): Promise<T> {
	const retries = opts?.retries ?? 3;
	const baseDelayMs = opts?.baseDelayMs ?? 400;
	const maxDelayMs = opts?.maxDelayMs ?? 5_000;
	const retryOn = opts?.retryOn ?? ((e) => isRateLimitError(e));

	let lastErr: unknown = null;
	for (let attempt = 0; attempt <= retries; attempt++) {
		try {
			await acquireRpcSlot();
			try {
				return await fn();
			} finally {
				releaseRpcSlot();
			}
		} catch (err) {
			lastErr = err;
			const shouldRetry = attempt < retries && retryOn(err);
			if (!shouldRetry) throw err;

			maybeWarnRateLimit(err, attempt + 1);

			const exp = baseDelayMs * 2 ** attempt;
			const jitter = Math.floor(Math.random() * 120);
			const delayMs = Math.min(maxDelayMs, exp) + jitter;
			await sleep(delayMs);
		}
	}

	throw lastErr instanceof Error ? lastErr : toError(lastErr);
}

export async function mapWithConcurrency<T, R>(
	items: readonly T[],
	concurrency: number,
	mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> {
	const limit = Math.max(1, concurrency);
	const results = new Array<R>(items.length);
	let nextIndex = 0;

	async function worker(): Promise<void> {
		while (true) {
			const idx = nextIndex++;
			if (idx >= items.length) return;
			results[idx] = await mapper(items[idx] as T, idx);
		}
	}

	const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
	await Promise.all(workers);
	return results;
}

