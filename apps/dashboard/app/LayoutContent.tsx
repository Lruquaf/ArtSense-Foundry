"use client";

import { usePathname } from "next/navigation";
import { Navigation } from "@/components/Navigation";
import { AlertsSidebar } from "@/components/AlertsSidebar";

export function LayoutContent({ children }: { children: React.ReactNode }) {
	const pathname = usePathname();
	const isAlertsPage = pathname === "/alerts";
	const isSettingsPage = pathname.startsWith("/settings");

	return (
		<div className="relative">
			<Navigation />
			<div className="flex">
				<main className={`flex-1 min-h-screen ${isAlertsPage || isSettingsPage ? "" : "pr-80"}`}>
					{children}
				</main>
				{!isAlertsPage && !isSettingsPage && <AlertsSidebar />}
			</div>
		</div>
	);
}
