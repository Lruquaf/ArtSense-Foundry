"use client";

import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";

const ThirdwebProvider = dynamic(
	() => import("thirdweb/react").then((m) => m.ThirdwebProvider),
	{ ssr: false },
);
const Navigation = dynamic(
	() => import("@/components/Navigation").then((m) => m.Navigation),
	{ ssr: false },
);
const AlertsSidebar = dynamic(
	() => import("@/components/AlertsSidebar").then((m) => m.AlertsSidebar),
	{ ssr: false },
);
const SelectedContractProvider = dynamic(
	() =>
		import("@/lib/context/SelectedContractContext").then(
			(m) => m.SelectedContractProvider,
		),
	{ ssr: false },
);
const AddressBookProvider = dynamic(
	() =>
		import("@/lib/context/AddressBookContext").then(
			(m) => m.AddressBookProvider,
		),
	{ ssr: false },
);

function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
	const pathname = usePathname();
	const isAlertsPage = pathname === "/alerts";
	const isSettingsPage = pathname.startsWith("/settings");
	const needsAddressBook =
		pathname === "/logs" ||
		pathname.startsWith("/logs/") ||
		pathname === "/actions" ||
		pathname.startsWith("/actions/");

	return (
		<ThirdwebProvider>
			<SelectedContractProvider>
				{needsAddressBook ? (
					<AddressBookProvider>
						<div className="relative">
							<Navigation />
							<div className="flex">
								<main
									className={`flex-1 min-h-screen ${
										isAlertsPage || isSettingsPage ? "" : "pr-80"
									}`}
								>
									{children}
								</main>
								{!isAlertsPage && !isSettingsPage && <AlertsSidebar />}
							</div>
						</div>
					</AddressBookProvider>
				) : (
					<div className="relative">
						<Navigation />
						<div className="flex">
							<main
								className={`flex-1 min-h-screen ${
									isAlertsPage || isSettingsPage ? "" : "pr-80"
								}`}
							>
								{children}
							</main>
							{!isAlertsPage && !isSettingsPage && <AlertsSidebar />}
						</div>
					</div>
				)}
			</SelectedContractProvider>
		</ThirdwebProvider>
	);
}

export function LayoutContent({ children }: { children: React.ReactNode }) {
	const pathname = usePathname();

	// Login sayfasında minimal layout – SelectedContractProvider ve AddressBookProvider
	// mount edilmez; gereksiz API istekleri (known-contracts, address-book) atılmaz.
	const isLoginPage = pathname === "/login" || pathname.startsWith("/login/");
	if (isLoginPage) {
		return <>{children}</>;
	}

	return <AuthenticatedLayout>{children}</AuthenticatedLayout>;
}
