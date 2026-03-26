import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** @type {import('next').NextConfig} */
const nextConfig = {
	output: "standalone",
	outputFileTracingRoot: path.join(__dirname, "../../"),
	transpilePackages: ["@fragmented-art/contracts"],
	serverExternalPackages: ["@fragmented-art/db", "@prisma/client", "prisma"],
	experimental: {
		optimizePackageImports: ["thirdweb", "viem", "ethers", "@tanstack/react-query"],
	},
	// Allow runtime environment variables in Docker
	// NEXT_PUBLIC_CONTRACT_ADDRESS removed - using LatestDeployment.json instead
	env: {
		NEXT_PUBLIC_THIRDWEB_CLIENT_ID:
			process.env.NEXT_PUBLIC_THIRDWEB_CLIENT_ID,
		NEXT_PUBLIC_ALCHEMY_API_KEY: process.env.NEXT_PUBLIC_ALCHEMY_API_KEY,
		// NEXT_PUBLIC_CONTRACT_ADDRESS removed - LatestDeployment.json is the single source of truth
	},
	webpack: (config, { isServer, webpack }) => {
		// @fragmented-art/contracts içindeki JSON importları pnpm symlink nedeniyle
		// .pnpm store'un gerçek yolundan resolve edilir ve kırılır.
		// NormalModuleReplacementPlugin ile bu importları mutlak yola yönlendiriyoruz.
		config.plugins.push(
			new webpack.NormalModuleReplacementPlugin(
				/[/\\]foundry[/\\]LatestDeployment\.json/,
				path.resolve(__dirname, "../../foundry/LatestDeployment.json")
			),
			new webpack.NormalModuleReplacementPlugin(
				/[/\\]foundry[/\\]ArtSenseV1Deployment\.json/,
				path.resolve(__dirname, "../../foundry/ArtSenseV1Deployment.json")
			)
		);

		// pino-pretty is Node-only (WalletConnect/thirdweb); stub for browser
		if (!isServer) {
			config.resolve.alias = {
				...config.resolve.alias,
				"pino-pretty": path.resolve(__dirname, "./webpack-pino-pretty-stub.js"),
			};
			config.plugins.push(
				new webpack.NormalModuleReplacementPlugin(
					/^pino-pretty$/,
					path.resolve(__dirname, "./webpack-pino-pretty-stub.js")
				)
			);
		}

		// Dev watch invalidation'i daralt:
		// - worker/build çıktıları dashboard'ı gereksiz yere tekrar derletmesin
		// - tsbuildinfo churn'i HMR compile dalgaları üretmesin
		config.watchOptions = {
			...(config.watchOptions || {}),
			ignored: [
				"**/.git/**",
				"**/node_modules/**",
				"**/.next/**",
				"**/dist/**",
				"**/*.tsbuildinfo",
				"**/apps/worker/**",
				"**/infra/**",
			],
		};
		return config;
	},
};

export default nextConfig;
