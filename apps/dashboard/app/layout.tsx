import "./globals.css";
import { ThirdwebProvider } from "thirdweb/react";
import { Navigation } from "@/components/Navigation";

export default function RootLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<html lang="tr">
			<body>
				<ThirdwebProvider>
					<Navigation />
					{children}
				</ThirdwebProvider>
			</body>
		</html>
	);
}
