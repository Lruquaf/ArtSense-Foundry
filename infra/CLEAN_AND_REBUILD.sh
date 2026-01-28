#!/bin/bash
# Docker kurulumunu temizleyip yeniden kurmak için script

set -e

echo "🧹 Mevcut Docker container'larını temizliyoruz..."

cd "$(dirname "$0")"

# Tüm container'ları durdur ve kaldır
echo "📦 Container'ları durduruyoruz..."
docker-compose down

# Eski image'ları temizle (opsiyonel, disk alanı için)
read -p "Eski image'ları da silmek ister misiniz? (y/N): " -n 1 -r
echo
if [[ $REPLY =~ ^[Yy]$ ]]; then
    echo "🗑️  Eski image'ları siliyoruz..."
    docker-compose rm -f
    docker image prune -f
fi

# Yeni build
echo "🔨 Container'ları yeniden build ediyoruz..."
docker-compose build --no-cache

# Container'ları başlat
echo "🚀 Container'ları başlatıyoruz..."
docker-compose up -d

# Log'ları göster
echo "📋 Container log'ları:"
echo "Dashboard:"
docker-compose logs dashboard | tail -20
echo ""
echo "Worker:"
docker-compose logs worker | tail -20

echo ""
echo "✅ Kurulum tamamlandı!"
echo ""
echo "📌 Önemli:"
echo "   - Dashboard: http://localhost:5173"
echo "   - Worker: http://localhost:3000"
echo ""
echo "🔍 Log'ları görmek için:"
echo "   docker-compose logs -f dashboard"
echo "   docker-compose logs -f worker"
