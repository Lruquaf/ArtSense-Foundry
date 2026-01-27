import { Skeleton } from "./Skeleton";

export function StatCard({
	title,
	value,
	subValue,
	loading,
	right,
}: {
	title: string;
	value: React.ReactNode;
	subValue?: React.ReactNode;
	loading?: boolean;
	right?: React.ReactNode;
}) {
	return (
		<div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-950">
			<div className="flex items-start justify-between gap-3">
				<div className="text-sm text-neutral-500 dark:text-neutral-400">
					{title}
				</div>
				{right}
			</div>

			<div className="mt-2">
				{loading ? (
					<Skeleton className="h-8 w-2/3" />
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
