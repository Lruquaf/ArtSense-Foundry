import "./globals.css";
import { ThirdwebProvider } from "thirdweb/react";
import { Navigation } from "@/components/Navigation";
import { AlertsSidebar } from "@/components/AlertsSidebar";
import { QueryProvider } from "@/lib/providers/QueryProvider";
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
						<LayoutContent>{children}</LayoutContent>
					</ThirdwebProvider>
				</QueryProvider>
			</body>
		</html>
	);
}
