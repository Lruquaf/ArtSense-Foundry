FROM node:20-alpine AS builder
WORKDIR /repo

# Build dependencies (cache layer)
RUN apk add --no-cache python3 make g++

# Copy only package files first for better caching
COPY package.json package-lock.json* ./
COPY packages/contracts/package.json packages/contracts/tsconfig.json ./packages/contracts/
COPY packages/db/package.json packages/db/tsconfig.json ./packages/db/
COPY packages/event-grouping/package.json packages/event-grouping/tsconfig.json ./packages/event-grouping/
COPY apps/dashboard/package.json apps/dashboard/tsconfig.json apps/dashboard/next.config.js apps/dashboard/postcss.config.js apps/dashboard/tailwind.config.ts ./apps/dashboard/

# Install dependencies (BuildKit cache mount for faster rebuilds)
RUN --mount=type=cache,target=/root/.npm \
	npm ci --prefer-offline --no-audit

# Copy source code
COPY packages/contracts ./packages/contracts
COPY packages/db ./packages/db
COPY packages/event-grouping ./packages/event-grouping
COPY apps/dashboard ./apps/dashboard
# Copy LatestDeployment.json (single source of truth for contract addresses and ABIs)
COPY foundry/LatestDeployment.json ./foundry/LatestDeployment.json
# Copy ArtSenseV1 deployment (address + ABI) used by v1 encoding/actions
COPY foundry/ArtSenseV1Deployment.json ./foundry/ArtSenseV1Deployment.json

# Build packages
# Accept build args for environment variables (passed from docker-compose)
# Faz 8: NEXT_PUBLIC_SAFE_SIGNER_1/2/3 kaldırıldı — signer adresleri artık DB'de yönetilir
ARG NEXT_PUBLIC_THIRDWEB_CLIENT_ID
ARG NEXT_PUBLIC_ALCHEMY_API_KEY
ARG NEXT_PUBLIC_ART_SENSE_FACTORY_ADDRESS=
ARG NEXT_PUBLIC_SAFE_ADDRESS

# Set as environment variables for Next.js build
ENV NEXT_PUBLIC_THIRDWEB_CLIENT_ID=${NEXT_PUBLIC_THIRDWEB_CLIENT_ID}
ENV NEXT_PUBLIC_ALCHEMY_API_KEY=${NEXT_PUBLIC_ALCHEMY_API_KEY}
ENV NEXT_PUBLIC_ART_SENSE_FACTORY_ADDRESS=${NEXT_PUBLIC_ART_SENSE_FACTORY_ADDRESS}
ENV NEXT_PUBLIC_SAFE_ADDRESS=${NEXT_PUBLIC_SAFE_ADDRESS}

RUN npm -w @fragmented-art/contracts run build
RUN npm -w @fragmented-art/db run build
RUN rm -rf packages/event-grouping/dist packages/event-grouping/tsconfig.tsbuildinfo 2>/dev/null || true
RUN npm -w @fragmented-art/event-grouping run build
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

# JSON dosyaları (v1/v3/factory) runtime/import akışları için
RUN mkdir -p ./foundry
COPY --from=builder /repo/foundry/LatestDeployment.json ./foundry/LatestDeployment.json
COPY --from=builder /repo/foundry/ArtSenseV1Deployment.json ./foundry/ArtSenseV1Deployment.json

EXPOSE 5173
# server.js standalone içinde apps/dashboard/server.js konumunda
CMD ["node", "apps/dashboard/server.js"]
