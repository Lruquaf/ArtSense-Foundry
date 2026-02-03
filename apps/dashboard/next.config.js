import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** @type {import('next').NextConfig} */
const nextConfig = {
	transpilePackages: ["@fragmented-art/contracts"],
	// Allow runtime environment variables in Docker
	env: {
		NEXT_PUBLIC_THIRDWEB_CLIENT_ID:
			process.env.NEXT_PUBLIC_THIRDWEB_CLIENT_ID,
		NEXT_PUBLIC_ALCHEMY_API_KEY: process.env.NEXT_PUBLIC_ALCHEMY_API_KEY,
		NEXT_PUBLIC_CONTRACT_ADDRESS: process.env.NEXT_PUBLIC_CONTRACT_ADDRESS,
	},
	webpack: (config, { isServer, webpack }) => {
		// Ignore pino-pretty in browser (it's a Node.js only dependency)
		// pino-pretty is used by WalletConnect/thirdweb but only needed server-side
		if (!isServer) {
			// Replace pino-pretty with an empty module in browser builds
			config.plugins.push(
				new webpack.NormalModuleReplacementPlugin(
					/pino-pretty/,
					path.resolve(__dirname, "./webpack-pino-pretty-stub.js")
				)
			);
			
			// Also add to resolve.fallback as backup
			config.resolve.fallback = {
				...config.resolve.fallback,
				"pino-pretty": false,
			};
		}
		return config;
	},
};

export default nextConfig;
