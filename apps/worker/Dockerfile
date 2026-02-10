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
# Copy only the required ABI file (foundry project lives in foundry/)
COPY foundry/out/ArtSenseV2Optimized.sol/ArtSenseV2.json ./foundry/out/ArtSenseV2Optimized.sol/ArtSenseV2.json

# Build packages (db before worker – worker depends on db)
RUN npm -w @fragmented-art/contracts run build
RUN npm -w @fragmented-art/db run build
RUN npm -w @fragmented-art/worker run build

FROM node:20-alpine
WORKDIR /repo
ENV NODE_ENV=production

COPY --from=builder /repo ./

CMD ["npm","-w","@fragmented-art/worker","run","start"]
