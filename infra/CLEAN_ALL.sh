#!/bin/bash
# Docker'ı tamamen temizleyip yeniden kurmak için script

set -e

echo "🧹 Docker'ı tamamen temizliyoruz..."

cd "$(dirname "$0")"

# Tüm container'ları durdur ve kaldır
echo "📦 Container'ları durduruyoruz..."
docker-compose down -v

# Tüm image'ları temizle
echo "🗑️  Image'ları siliyoruz..."
docker-compose rm -f

# Dashboard image'ını özellikle sil
echo "🗑️  Dashboard image'ını siliyoruz..."
docker rmi artsense-infra-dashboard 2>/dev/null || true
docker rmi fragmented-art-dashboard 2>/dev/null || true

# Build cache'i temizle
echo "🗑️  Build cache'i temizliyoruz..."
docker builder prune -f

# Yeni build (cache olmadan)
echo "🔨 Container'ları yeniden build ediyoruz..."
docker-compose build --no-cache --pull

# Container'ları başlat
echo "🚀 Container'ları başlatıyoruz..."
docker-compose up -d

# Log'ları göster
echo "📋 Container log'ları:"
echo ""
echo "=== Dashboard ==="
docker-compose logs dashboard | tail -30
echo ""
echo "=== Worker ==="
docker-compose logs worker | tail -20

echo ""
echo "✅ Temizleme ve rebuild tamamlandı!"
echo ""
echo "📌 Test etmek için:"
echo "   curl http://localhost:5173/"
echo "   curl http://localhost:5173/dashboard"
echo "   curl http://localhost:5173/events"
