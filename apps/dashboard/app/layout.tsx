import "./globals.css";
import { ThirdwebProvider } from "thirdweb/react";
import { Navigation } from "@/components/Navigation";
import { QueryProvider } from "@/lib/providers/QueryProvider";

export default function RootLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<html lang="tr">
			<body>
				<QueryProvider>
					<ThirdwebProvider>
						<Navigation />
						{children}
					</ThirdwebProvider>
				</QueryProvider>
			</body>
		</html>
	);
}
