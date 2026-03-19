import "./globals.css";
import { Suspense } from "react";
import { ThirdwebProvider } from "thirdweb/react";
import { QueryProvider } from "@/lib/providers/QueryProvider";
import { SelectedContractProvider } from "@/lib/context/SelectedContractContext";
import { AddressBookProvider } from "@/lib/context/AddressBookContext";
import { LayoutContent } from "./LayoutContent";

export default function RootLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<html lang="tr">
			<body suppressHydrationWarning>
				<QueryProvider>
					<ThirdwebProvider>
						<Suspense fallback={null}>
							<SelectedContractProvider>
								<AddressBookProvider>
									<LayoutContent>{children}</LayoutContent>
								</AddressBookProvider>
							</SelectedContractProvider>
						</Suspense>
					</ThirdwebProvider>
				</QueryProvider>
			</body>
		</html>
	);
}
