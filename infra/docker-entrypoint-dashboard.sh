#!/bin/sh
set -e

cd /repo

# Volume mount nedeniyle node_modules boş olabilir – gerekli paketleri yükle
echo "📦 Installing dependencies (node_modules may be empty from volume mount)..."
npm install --prefer-offline --no-audit

echo "🔨 Building @fragmented-art/contracts package..."
npm -w @fragmented-art/contracts run build

echo "📦 Building @fragmented-art/db package..."
npm -w @fragmented-art/db run build

echo "📦 Building @fragmented-art/event-grouping package..."
rm -rf packages/event-grouping/dist packages/event-grouping/tsconfig.tsbuildinfo 2>/dev/null || true
npm -w @fragmented-art/event-grouping run build

echo "🏗️  Building dashboard (next build — 15k+ modül, 2-3 dk sürebilir)..."
# NODE_ENV=production: next build bunu zaten zorlar ama docker-compose development
# set ettiğinden explicit override edilmezse Next.js non-standard warning verir.
# 4 GB heap: 15k+ modül build sırasında varsayılan ~1.7 GB yetersiz kalıyor.
NODE_ENV=production NODE_OPTIONS=--max-old-space-size=4096 npm -w @fragmented-art/dashboard run build

echo "🚀 Starting dashboard server (all pages pre-compiled)..."
exec npm -w @fragmented-art/dashboard run start
