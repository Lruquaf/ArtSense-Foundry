"use client";

/**
 * GuardDisplay — Renders UI warnings (amber) and hard block messages (red).
 * L-1: Warnings and blocks use distinct visual styles for clarity.
 */
interface GuardDisplayProps {
	/** Hard block messages — prevent execution (red) */
	uiHardBlockMessages: string[];
	/** Soft warnings — allow execution but inform user (amber) */
	uiWarnings: string[];
}

export function GuardDisplay({
	uiHardBlockMessages,
	uiWarnings,
}: GuardDisplayProps) {
	if (uiHardBlockMessages.length === 0 && uiWarnings.length === 0) {
		return null;
	}

	return (
		<>
			{uiHardBlockMessages.length > 0 && (
				<div className="mb-2 space-y-1 rounded-lg p-2 bg-red-50 border border-red-200 dark:bg-red-900/20 dark:border-red-800">
					{uiHardBlockMessages.map((msg, idx) => (
						<p
							key={`hard-${idx}`}
							className="text-xs text-red-800 dark:text-red-200 font-medium"
						>
							🚫 {msg}
						</p>
					))}
				</div>
			)}
			{uiWarnings.length > 0 && (
				<div className="mb-2 space-y-1">
					{uiWarnings.map((w, idx) => (
						<p
							key={idx}
							className="text-xs text-amber-600 dark:text-amber-400"
						>
							⚠️ {w}
						</p>
					))}
				</div>
			)}
		</>
	);
}
