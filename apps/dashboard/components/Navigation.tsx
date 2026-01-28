"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function Navigation() {
	const pathname = usePathname();

	const navItems = [
		{ href: "/dashboard", label: "Dashboard" },
		{ href: "/events", label: "Events" },
	];

	return (
		<nav className="mb-6 border-b border-neutral-200 dark:border-neutral-800">
			<div className="flex gap-4">
				{navItems.map((item) => {
					const isActive = pathname === item.href;
					return (
						<Link
							key={item.href}
							href={item.href}
							className={`border-b-2 px-4 py-3 text-sm font-medium transition-colors ${
								isActive
									? "border-blue-500 text-blue-600 dark:text-blue-400"
									: "border-transparent text-neutral-600 hover:border-neutral-300 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-200"
							}`}
						>
							{item.label}
						</Link>
					);
				})}
			</div>
		</nav>
	);
}
