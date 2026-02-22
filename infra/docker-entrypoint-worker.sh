#!/bin/sh
set -e

cd /repo

# Volume mount nedeniyle node_modules boş olabilir – gerekli paketleri yükle
echo "📦 Installing dependencies (node_modules may be empty from volume mount)..."
npm install --prefer-offline --no-audit

# LatestDeployment.json kontrolü
if [ ! -f "foundry/LatestDeployment.json" ]; then
    echo "❌ ERROR: foundry/LatestDeployment.json bulunamadı!"
    echo "   Bu dosya contract adresleri için gereklidir."
    echo "   Volume mount kontrol ediliyor..."
    ls -la foundry/ || echo "   foundry/ klasörü bile yok!"
    exit 1
fi
echo "✅ LatestDeployment.json bulundu"

# Eski build'leri temizle (volume mount ile eski dist gelebilir)
echo "🧹 Eski build'leri temizliyorum..."
rm -rf packages/contracts/dist packages/db/dist 2>/dev/null || true

echo "🔨 Building @fragmented-art/contracts package..."
npm -w @fragmented-art/contracts run build

# Kontrol: Build başarılı mı?
if [ ! -f "packages/contracts/dist/deployment.js" ]; then
    echo "❌ ERROR: packages/contracts/dist/deployment.js build edilemedi!"
    exit 1
fi

# Debug: Build edilen adresi kontrol et
echo "🔍 Build edilen adresi kontrol ediyorum..."
node -e "const { ARTSENSE_V3_SEPOLIA_ADDRESS } = require('./packages/contracts/dist/addresses.js'); console.log('Built ARTSENSE_V3_SEPOLIA_ADDRESS:', ARTSENSE_V3_SEPOLIA_ADDRESS || 'EMPTY!');" || echo "⚠️  Adres kontrolü başarısız"

echo "✅ Contracts package build edildi"

echo "📦 Building @fragmented-art/db package..."
npm -w @fragmented-art/db run build

echo "🗄️  Generating Prisma client..."
npm -w @fragmented-art/worker run db:generate

# Dev: db push kullan (migration state / P3009 sorunlarından kaçınır)
echo "🗄️  Syncing database schema (db push)..."
npm -w @fragmented-art/db run db:push -- --accept-data-loss

echo "🚀 Starting worker dev server..."
exec npm -w @fragmented-art/worker run dev
