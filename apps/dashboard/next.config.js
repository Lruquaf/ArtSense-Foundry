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
};

export default nextConfig;
