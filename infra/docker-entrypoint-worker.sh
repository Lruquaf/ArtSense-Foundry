#!/bin/sh
set -e

echo "🔨 Building @fragmented-art/contracts package..."
cd /repo
npm -w @fragmented-art/contracts run build

echo "📦 Building @fragmented-art/db package..."
npm -w @fragmented-art/db run build

echo "🗄️  Running database migrations..."
npm -w @fragmented-art/worker run db:migrate

echo "🚀 Starting worker dev server..."
exec npm -w @fragmented-art/worker run dev
