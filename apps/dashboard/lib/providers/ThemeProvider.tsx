"use client";

import { createContext, useContext, useEffect, useState } from "react";

type Theme = "light" | "dark";

interface ThemeContextValue {
	theme: Theme;
	toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
	theme: "light",
	toggleTheme: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
	const [theme, setTheme] = useState<Theme>("light");

	useEffect(() => {
		const saved = localStorage.getItem("theme") as Theme | null;
		const resolved = saved === "dark" ? "dark" : "light";
		setTheme(resolved);
		applyTheme(resolved);
	}, []);

	const toggleTheme = () => {
		setTheme((prev) => {
			const next: Theme = prev === "light" ? "dark" : "light";
			localStorage.setItem("theme", next);
			applyTheme(next);
			return next;
		});
	};

	return (
		<ThemeContext.Provider value={{ theme, toggleTheme }}>
			{children}
		</ThemeContext.Provider>
	);
}

function applyTheme(theme: Theme) {
	const root = document.documentElement;
	if (theme === "dark") {
		root.classList.add("dark");
	} else {
		root.classList.remove("dark");
	}
}

export function useTheme() {
	return useContext(ThemeContext);
}
