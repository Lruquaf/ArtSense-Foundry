import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** @type {import('next').NextConfig} */
const nextConfig = {
	output: "standalone",
	outputFileTracingRoot: path.join(__dirname, "../../"),
	transpilePackages: ["@fragmented-art/contracts"],
	// Allow runtime environment variables in Docker
	// NEXT_PUBLIC_CONTRACT_ADDRESS removed - using LatestDeployment.json instead
	env: {
		NEXT_PUBLIC_THIRDWEB_CLIENT_ID:
			process.env.NEXT_PUBLIC_THIRDWEB_CLIENT_ID,
		NEXT_PUBLIC_ALCHEMY_API_KEY: process.env.NEXT_PUBLIC_ALCHEMY_API_KEY,
		// NEXT_PUBLIC_CONTRACT_ADDRESS removed - LatestDeployment.json is the single source of truth
	},
	webpack: (config, { isServer, webpack }) => {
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
		return config;
	},
};

export default nextConfig;
