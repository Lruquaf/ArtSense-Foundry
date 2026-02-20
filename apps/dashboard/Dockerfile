FROM node:20-alpine AS builder
WORKDIR /repo

# Build dependencies (cache layer)
RUN apk add --no-cache python3 make g++

# Copy only package files first for better caching
COPY package.json package-lock.json* ./
COPY packages/contracts/package.json packages/contracts/tsconfig.json ./packages/contracts/
COPY packages/db/package.json packages/db/tsconfig.json ./packages/db/
COPY apps/dashboard/package.json apps/dashboard/tsconfig.json apps/dashboard/next.config.js apps/dashboard/postcss.config.js apps/dashboard/tailwind.config.ts ./apps/dashboard/

# Install dependencies (BuildKit cache mount for faster rebuilds)
RUN --mount=type=cache,target=/root/.npm \
	npm ci --prefer-offline --no-audit

# Copy source code
COPY packages/contracts ./packages/contracts
COPY packages/db ./packages/db
COPY apps/dashboard ./apps/dashboard
# Copy LatestDeployment.json (single source of truth for contract addresses and ABIs)
COPY foundry/LatestDeployment.json ./foundry/LatestDeployment.json
# Copy only the required ABI file (foundry project lives in foundry/)
COPY foundry/out/ArtSenseV2Optimized.sol/ArtSenseV2.json ./foundry/out/ArtSenseV2Optimized.sol/ArtSenseV2.json

# Build packages
# Accept build args for environment variables (passed from docker-compose)
# NEXT_PUBLIC_CONTRACT_ADDRESS is optional - if not provided, LatestDeployment.json will be used
ARG NEXT_PUBLIC_THIRDWEB_CLIENT_ID
ARG NEXT_PUBLIC_ALCHEMY_API_KEY
ARG NEXT_PUBLIC_CONTRACT_ADDRESS=
ARG NEXT_PUBLIC_SAFE_ADDRESS
ARG NEXT_PUBLIC_SAFE_SIGNER_1
ARG NEXT_PUBLIC_SAFE_SIGNER_2
ARG NEXT_PUBLIC_SAFE_SIGNER_3

# Set as environment variables for Next.js build
# Only set NEXT_PUBLIC_CONTRACT_ADDRESS if provided (non-empty)
ENV NEXT_PUBLIC_THIRDWEB_CLIENT_ID=${NEXT_PUBLIC_THIRDWEB_CLIENT_ID}
ENV NEXT_PUBLIC_ALCHEMY_API_KEY=${NEXT_PUBLIC_ALCHEMY_API_KEY}
ENV NEXT_PUBLIC_SAFE_ADDRESS=${NEXT_PUBLIC_SAFE_ADDRESS}
ENV NEXT_PUBLIC_SAFE_SIGNER_1=${NEXT_PUBLIC_SAFE_SIGNER_1}
ENV NEXT_PUBLIC_SAFE_SIGNER_2=${NEXT_PUBLIC_SAFE_SIGNER_2}
ENV NEXT_PUBLIC_SAFE_SIGNER_3=${NEXT_PUBLIC_SAFE_SIGNER_3}
# Only set if non-empty (allows LatestDeployment.json to be used as fallback)
ENV NEXT_PUBLIC_CONTRACT_ADDRESS=${NEXT_PUBLIC_CONTRACT_ADDRESS}

RUN npm -w @fragmented-art/contracts run build
RUN npm -w @fragmented-art/db run build
RUN npm -w @fragmented-art/dashboard run build

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5173
ENV HOSTNAME=0.0.0.0

# Standalone output – sadece gerekli dosyalar (image boyutu ~%70 daha küçük)
# Standalone zaten apps/dashboard yapısını içeriyor
COPY --from=builder /repo/apps/dashboard/.next/standalone ./
# Static dosyalarını server.js'in beklediği yere kopyala
COPY --from=builder /repo/apps/dashboard/.next/static ./apps/dashboard/.next/static

EXPOSE 5173
# server.js standalone içinde apps/dashboard/server.js konumunda
CMD ["node", "apps/dashboard/server.js"]
