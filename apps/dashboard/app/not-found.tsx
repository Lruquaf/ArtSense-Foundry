import Link from "next/link";

export default function NotFound() {
	return (
		<div className="min-h-screen flex items-center justify-center bg-neutral-100 dark:bg-gray-950 px-4">
			<div className="text-center space-y-4">
				<p className="text-6xl font-bold text-neutral-300 dark:text-white/10">404</p>
				<h2 className="text-lg font-semibold text-neutral-900 dark:text-white">Sayfa bulunamadı</h2>
				<p className="text-sm text-neutral-500 dark:text-gray-400">
					Aradığınız sayfa mevcut değil veya taşınmış olabilir.
				</p>
				<Link
					href="/dashboard"
					className="inline-block mt-2 px-4 py-2 bg-neutral-900 hover:bg-neutral-800 text-white text-sm rounded-lg transition-colors dark:bg-white/10 dark:hover:bg-white/20 dark:text-white"
				>
					Dashboard&apos;a dön
				</Link>
			</div>
		</div>
	);
}
