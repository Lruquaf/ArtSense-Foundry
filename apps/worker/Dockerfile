FROM node:20-alpine AS builder
WORKDIR /repo

# Build dependencies (cache layer)
RUN apk add --no-cache python3 make g++

# Copy only package files first for better caching
COPY package.json package-lock.json* ./
COPY packages/contracts/package.json packages/contracts/tsconfig.json ./packages/contracts/
COPY packages/db/package.json packages/db/tsconfig.json ./packages/db/
COPY apps/worker/package.json apps/worker/tsconfig.json ./apps/worker/

# Install dependencies (BuildKit cache mount for faster rebuilds)
RUN --mount=type=cache,target=/root/.npm \
	npm ci --prefer-offline --no-audit

# Copy source code
COPY packages/contracts ./packages/contracts
COPY packages/db ./packages/db
COPY apps/worker ./apps/worker
# Copy LatestDeployment.json (single source of truth for contract addresses and ABIs)
COPY foundry/LatestDeployment.json ./foundry/LatestDeployment.json
# Copy only the required ABI file (foundry project lives in foundry/)
COPY foundry/out/ArtSenseV2Optimized.sol/ArtSenseV2.json ./foundry/out/ArtSenseV2Optimized.sol/ArtSenseV2.json

# Build packages (db before worker – worker depends on db)
RUN npm -w @fragmented-art/contracts run build
RUN npm -w @fragmented-art/db run build
# Generate Prisma client (required at runtime)
RUN npm -w @fragmented-art/worker run db:generate
RUN npm -w @fragmented-art/worker run build

# Prepare production node_modules (with native modules already built)
# Create a clean production install to copy later
RUN mkdir -p /repo/prod-deps/packages/contracts && \
	mkdir -p /repo/prod-deps/packages/db && \
	mkdir -p /repo/prod-deps/apps/worker && \
	cp package.json package-lock.json* /repo/prod-deps/ && \
	cp packages/contracts/package.json /repo/prod-deps/packages/contracts/ && \
	cp packages/db/package.json /repo/prod-deps/packages/db/ && \
	cp apps/worker/package.json /repo/prod-deps/apps/worker/ && \
	cd /repo/prod-deps && \
	npm ci --omit=dev --prefer-offline --no-audit && \
	npm cache clean --force

FROM node:20-alpine
WORKDIR /repo
ENV NODE_ENV=production

# Copy package files for workspace resolution
COPY --from=builder /repo/package.json /repo/package-lock.json* ./
COPY --from=builder /repo/packages/contracts/package.json ./packages/contracts/
COPY --from=builder /repo/packages/db/package.json ./packages/db/
COPY --from=builder /repo/apps/worker/package.json ./apps/worker/

# Copy built packages (dist folders only)
COPY --from=builder /repo/packages/contracts/dist ./packages/contracts/dist
COPY --from=builder /repo/packages/db/dist ./packages/db/dist
COPY --from=builder /repo/packages/db/prisma ./packages/db/prisma
COPY --from=builder /repo/apps/worker/dist ./apps/worker/dist

# Copy LatestDeployment.json (required at runtime for JSON imports)
COPY --from=builder /repo/foundry/LatestDeployment.json ./foundry/LatestDeployment.json

# Copy production node_modules from builder (native modules already built)
COPY --from=builder /repo/prod-deps/node_modules ./node_modules

# Copy generated Prisma client from builder (required at runtime)
# Prisma client is generated in /repo/node_modules/.prisma/client during db:generate
COPY --from=builder /repo/node_modules/.prisma ./node_modules/.prisma

CMD ["node","apps/worker/dist/index.js"]
