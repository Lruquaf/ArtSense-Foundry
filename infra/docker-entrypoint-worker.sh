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

# Dev: db push kullan (migration state / P3009 sorunlarından kaçınır)
echo "🗄️  Syncing database schema (db push)..."
npm -w @fragmented-art/db run db:push -- --accept-data-loss

echo "🚀 Starting worker dev server..."
exec npm -w @fragmented-art/worker run dev
