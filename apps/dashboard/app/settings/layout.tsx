import Link from "next/link";
import type { ReactNode } from "react";

const settingsTabs = [
	{ href: "/settings/address-book", label: "Address Book" },
];

export default function SettingsLayout({ children }: { children: ReactNode }) {
	return (
		<div className="mx-auto max-w-5xl px-4 py-8">
			<div className="mb-6">
				<h1 className="text-2xl font-bold text-neutral-900 dark:text-neutral-100">Settings</h1>
				<p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
					Uygulama yapılandırması ve tercihler
				</p>
			</div>
			<div className="flex gap-6">
				{/* Sidebar nav */}
				<nav className="w-44 shrink-0">
					<ul className="space-y-1">
						{settingsTabs.map((tab) => (
							<li key={tab.href}>
								<Link
									href={tab.href}
									className="flex items-center rounded-md px-3 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
								>
									{tab.label}
								</Link>
							</li>
						))}
					</ul>
				</nav>
				{/* Content */}
				<div className="min-w-0 flex-1">{children}</div>
			</div>
		</div>
	);
}
