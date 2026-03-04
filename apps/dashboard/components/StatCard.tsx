export function StatCard({
	title,
	value,
	subValue,
	loading,
	right,
	error,
	onRetry,
}: {
	title: string;
	value: React.ReactNode;
	subValue?: React.ReactNode;
	loading?: boolean;
	right?: React.ReactNode;
	error?: Error | null;
	onRetry?: () => void;
}) {
	// Error durumunda error display göster
	if (error) {
		return (
			<div className="rounded-2xl border border-red-300 bg-red-50 p-5 shadow-sm dark:border-red-900/30 dark:bg-red-950/20">
				<div className="flex items-start justify-between gap-3">
					<div className="text-sm font-medium text-red-800 dark:text-red-200">
						{title}
					</div>
					<div className="flex items-center gap-2">
						{onRetry && (
							<button
								onClick={onRetry}
								disabled={loading}
								className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
								title="Retry"
							>
								Retry
							</button>
						)}
						{right}
					</div>
				</div>

				<div className="mt-2">
					<div className="text-sm text-red-700 dark:text-red-300">
						Error: {error.message || "Failed to load data"}
					</div>
				</div>
			</div>
		);
	}

	return (
		<div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-950">
			<div className="flex items-start justify-between gap-3">
				<div className="text-sm text-neutral-500 dark:text-neutral-400">
					{title}
				</div>
				<div className="flex items-center gap-2">
					{onRetry && (
						<button
							onClick={onRetry}
							disabled={loading}
							className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-600 disabled:opacity-50 disabled:cursor-not-allowed dark:hover:bg-neutral-800 dark:hover:text-neutral-300 transition-colors"
							title="Refresh"
							aria-label="Refresh data"
						>
							<svg
								xmlns="http://www.w3.org/2000/svg"
								className="h-4 w-4"
								fill="none"
								viewBox="0 0 24 24"
								stroke="currentColor"
								strokeWidth={2}
							>
								<path
									strokeLinecap="round"
									strokeLinejoin="round"
									d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
								/>
							</svg>
						</button>
					)}
					{right}
				</div>
			</div>

			<div className="mt-2">
				{loading ? (
					<div className="h-7 w-24 rounded-md bg-neutral-200 animate-pulse dark:bg-neutral-800" />
				) : (
					<div className="text-2xl font-semibold text-neutral-900 dark:text-neutral-50">
						{value}
					</div>
				)}
			</div>

			{subValue ? (
				<div className="mt-2 text-sm text-neutral-600 dark:text-neutral-300">
					{subValue}
				</div>
			) : null}
		</div>
	);
}
