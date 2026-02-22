export function Skeleton({ className = "" }: { className?: string }) {
	return (
		<div
			className={`animate-pulse rounded-xl bg-neutral-200/60 dark:bg-neutral-800/60 ${className}`}
		/>
	);
}
