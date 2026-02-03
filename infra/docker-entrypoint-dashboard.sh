#!/bin/sh
set -e

echo "🔨 Building @fragmented-art/contracts package..."
cd /repo
npm -w @fragmented-art/contracts run build

echo "🚀 Starting dashboard dev server..."
exec npm -w @fragmented-art/dashboard run dev
