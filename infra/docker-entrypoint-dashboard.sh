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

echo "🚀 Starting dashboard dev server..."
npm -w @fragmented-art/dashboard run dev &
NEXT_PID=$!

# Sunucu hazır olana kadar bekle, sonra kritik rotaları ısıt (on-demand compilation tetikle)
echo "⏳ Waiting for Next.js dev server to be ready..."
until curl -sf "http://localhost:${PORT:-5173}/api/health" > /dev/null 2>&1 || \
      curl -sf "http://localhost:${PORT:-5173}/" > /dev/null 2>&1; do
  sleep 2
done

echo "🔥 Pre-warming critical routes (login, challenge, dashboard)..."
curl -sf "http://localhost:${PORT:-5173}/login" > /dev/null 2>&1 &
curl -sf "http://localhost:${PORT:-5173}/api/auth/challenge?address=0x0000000000000000000000000000000000000001" > /dev/null 2>&1 &
# /api/auth/me is public to middleware, so route handler compilation can be warmed too.
curl -sf "http://localhost:${PORT:-5173}/api/auth/me" > /dev/null 2>&1 &
# Verify route is public as well; send empty JSON to trigger compilation without heavy DB work.
curl -sf -X POST "http://localhost:${PORT:-5173}/api/auth/verify" \
  -H "Content-Type: application/json" \
  -d "{}" > /dev/null 2>&1 &
# Dashboard warmup in background (slow, don't block)
(sleep 5 && curl -sf "http://localhost:${PORT:-5173}/dashboard" > /dev/null 2>&1) &
echo "✅ Warmup initiated (routes compiling in background)"

wait $NEXT_PID
