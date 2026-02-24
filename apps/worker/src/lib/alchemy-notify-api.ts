/**
 * Alchemy Notify API client – Custom GraphQL webhook variable güncelleme.
 * Yeni ArtSense kontratı deploy edildiğinde Custom webhook variable'ına adres eklemek için kullanılır.
 *
 * @see https://www.alchemy.com/docs/data/webhooks/webhooks-api-endpoints/notify-api-endpoints/update-custom-webhook-variable
 */

const NOTIFY_BASE = "https://dashboard.alchemy.com/api/graphql/variables";

export interface UpdateVariableOptions {
	/** Eklenecek adresler (veya string değerler) */
	add?: string[];
	/** Kaldırılacak adresler. Not: Alchemy API aynı istekte add ve delete kabul etmez; iki ayrı çağrı yapılır. */
	remove?: string[];
}

/**
 * Alchemy Notify API token'ını env'den döner.
 * Variable güncelleme için ALCHEMY_NOTIFY_TOKEN gereklidir (Dashboard → Notify → API token).
 */
export function getAlchemyNotifyToken(): string | null {
	return process.env.ALCHEMY_NOTIFY_TOKEN ?? null;
}

/**
 * Custom GraphQL webhook variable'ına eleman ekler veya çıkarır.
 * Alchemy kuralı: Aynı istekte hem add hem delete gönderilemez; ikisi verilirse önce add, sonra delete için ayrı PATCH atılır.
 *
 * @param variableName - Custom webhook'taki variable adı (örn. "artsenseAddresses")
 * @param options - add ve/veya remove listesi
 * @returns Her iki işlem de başarılıysa true, token yoksa false, API hata verirse exception
 */
export async function updateCustomWebhookVariable(
	variableName: string,
	options: UpdateVariableOptions,
): Promise<boolean> {
	const token = getAlchemyNotifyToken();
	if (!token) {
		console.warn(
			"[alchemy-notify-api] ALCHEMY_NOTIFY_TOKEN not set; skipping custom webhook variable update",
		);
		return false;
	}

	const { add = [], remove = [] } = options;
	const toAdd = Array.isArray(add) ? add.filter(Boolean) : [];
	const toRemove = Array.isArray(remove) ? remove.filter(Boolean) : [];

	if (toAdd.length === 0 && toRemove.length === 0) {
		return true;
	}

	const url = `${NOTIFY_BASE}/${encodeURIComponent(variableName)}`;
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
		"X-Alchemy-Token": token,
	};

	// Alchemy: aynı istekte add ve delete gönderilirse 400 dönüyor; ayrı çağrı yapıyoruz.
	if (toAdd.length > 0) {
		const ok = await patchVariable(url, headers, { add: toAdd });
		if (!ok) return false;
	}
	if (toRemove.length > 0) {
		const ok = await patchVariable(url, headers, { delete: toRemove });
		if (!ok) return false;
	}

	return true;
}

/**
 * Tek bir PATCH isteği atar (sadece add veya sadece delete).
 */
async function patchVariable(
	url: string,
	headers: Record<string, string>,
	body: { add?: string[]; delete?: string[] },
): Promise<boolean> {
	const res = await fetch(url, {
		method: "PATCH",
		headers,
		body: JSON.stringify(body),
	});

	if (!res.ok) {
		const text = await res.text();
		console.error(
			`[alchemy-notify-api] PATCH ${url} failed: ${res.status} ${res.statusText}`,
			text,
		);
		throw new Error(`Alchemy Notify API error: ${res.status} - ${text}`);
	}

	return true;
}

/**
 * Custom webhook variable adını env'den döner.
 * Varsayılan: "artsenseAddresses" (migration plan ile uyumlu).
 */
export function getCustomWebhookVariableName(): string {
	return process.env.ALCHEMY_CUSTOM_WEBHOOK_VARIABLE_NAME ?? "artsenseAddresses";
}
