import type { Config } from "tailwindcss";

export default {
	content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
	darkMode: "class",
	theme: {
		extend: {
			colors: {
				neutral: {
					150: "#ededed",
					850: "#1e1e1e",
				},
			},
		},
	},
	plugins: [],
} satisfies Config;
