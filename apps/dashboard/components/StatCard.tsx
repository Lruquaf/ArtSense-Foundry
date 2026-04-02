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
	if (error) {
		return (
			<div className="rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-900/40 dark:bg-red-950/20">
				<div className="flex items-start justify-between gap-2">
			<p className="text-xs font-medium text-red-400 dark:text-red-500">
					{title}
				</p>
					<div className="flex items-center gap-1.5">
						{onRetry && (
							<button
								onClick={onRetry}
								disabled={loading}
								className="rounded bg-red-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
								title="Retry"
							>
								Retry
							</button>
						)}
						{right}
					</div>
				</div>
				<p className="mt-1.5 text-sm text-red-700 dark:text-red-300">
					{error.message || "Failed to load data"}
				</p>
			</div>
		);
	}

	return (
		<div className="rounded-xl border border-neutral-500 bg-neutral-100 p-4 shadow-sm ring-1 ring-black/[0.03] dark:border-neutral-500 dark:bg-neutral-900 dark:ring-0">
			<div className="flex items-start justify-between gap-2">
			<p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
				{title}
			</p>
				<div className="flex items-center gap-1.5">
					{onRetry && (
						<button
							onClick={onRetry}
							disabled={loading}
							className="rounded p-1 text-neutral-400 hover:bg-neutral-200 hover:text-neutral-600 disabled:opacity-50 disabled:cursor-not-allowed dark:hover:bg-neutral-700 dark:hover:text-neutral-300 transition-colors"
							title="Refresh"
							aria-label="Refresh data"
						>
							<svg
								xmlns="http://www.w3.org/2000/svg"
								className="h-3.5 w-3.5"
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
					<div className="h-6 w-20 rounded bg-neutral-100 animate-pulse dark:bg-neutral-900" />
				) : (
					<div className="text-xl font-semibold leading-tight text-neutral-900 dark:text-neutral-50">
						{value}
					</div>
				)}
			</div>

			{subValue ? (
				<div className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
					{subValue}
				</div>
			) : null}
		</div>
	);
}
