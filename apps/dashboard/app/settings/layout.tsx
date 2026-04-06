"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const settingsTabs = [
	{ href: "/settings/address-book", label: "Address Book" },
	{ href: "/settings/admin-wallets", label: "Admin Wallets" },
];

export default function SettingsLayout({ children }: { children: ReactNode }) {
	const pathname = usePathname();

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
						{settingsTabs.map((tab) => {
							const isActive = pathname.startsWith(tab.href);
							return (
								<li key={tab.href}>
									<Link
										href={tab.href}
										className={`flex items-center rounded-md px-3 py-2 text-sm font-medium transition-colors ${
											isActive
												? "bg-blue-200 text-blue-900 dark:bg-blue-950/40 dark:text-blue-300"
												: "text-neutral-700 hover:bg-neutral-200 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-700 dark:hover:text-neutral-100"
										}`}
									>
										{tab.label}
									</Link>
								</li>
							);
						})}
					</ul>
				</nav>
				{/* Content */}
				<div className="min-w-0 flex-1">{children}</div>
			</div>
		</div>
	);
}
