import "./globals.css";
import { ThirdwebProvider } from "thirdweb/react";

export default function RootLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<html lang="tr">
			<body>
				<ThirdwebProvider>{children}</ThirdwebProvider>
			</body>
		</html>
	);
}
