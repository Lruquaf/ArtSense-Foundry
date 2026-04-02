import "./globals.css";
import { QueryProvider } from "@/lib/providers/QueryProvider";
import { ThemeProvider } from "@/lib/providers/ThemeProvider";
import { LayoutContent } from "./LayoutContent";

export default function RootLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<html lang="tr" suppressHydrationWarning>
			<head>
				{/* Inline script to apply saved theme before first paint — prevents flash */}
				<script
					dangerouslySetInnerHTML={{
						__html: `(function(){try{var t=localStorage.getItem('theme');if(t==='dark')document.documentElement.classList.add('dark');}catch(e){}})();`,
					}}
				/>
			</head>
			<body suppressHydrationWarning>
				<ThemeProvider>
					<QueryProvider>
						<LayoutContent>{children}</LayoutContent>
					</QueryProvider>
				</ThemeProvider>
			</body>
		</html>
	);
}
