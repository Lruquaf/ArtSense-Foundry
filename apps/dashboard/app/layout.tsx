import "./globals.css";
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
					<LayoutContent>{children}</LayoutContent>
				</QueryProvider>
			</body>
		</html>
	);
}
