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
docker-compose rm -f 2>/dev/null || true

# Dashboard image'ını bul ve sil
DASHBOARD_IMAGE=$(docker images | grep "artsense-infra-dashboard" | awk '{print $3}' | head -1)
if [ ! -z "$DASHBOARD_IMAGE" ]; then
    echo "🗑️  Dashboard image'ını siliyoruz: $DASHBOARD_IMAGE"
    docker rmi -f "$DASHBOARD_IMAGE" 2>/dev/null || true
fi

# Worker image'ını bul ve sil
WORKER_IMAGE=$(docker images | grep "artsense-infra-worker" | awk '{print $3}' | head -1)
if [ ! -z "$WORKER_IMAGE" ]; then
    echo "🗑️  Worker image'ını siliyoruz: $WORKER_IMAGE"
    docker rmi -f "$WORKER_IMAGE" 2>/dev/null || true
fi

# Kullanılmayan image'ları temizle
echo "🧹 Kullanılmayan image'ları temizliyoruz..."
docker image prune -f

# Build cache'i temizle
echo "🧹 Build cache'i temizliyoruz..."
docker builder prune -f

# Yeni build (cache olmadan)
echo "🔨 Container'ları yeniden build ediyoruz (cache olmadan)..."
docker-compose build --no-cache --pull

# Container'ları başlat
echo "🚀 Container'ları başlatıyoruz..."
docker-compose up -d

# Biraz bekle
echo "⏳ Container'ların başlamasını bekliyoruz..."
sleep 5

# Log'ları göster
echo ""
echo "📋 Container log'ları:"
echo "===================="
echo ""
echo "Dashboard:"
docker-compose logs dashboard | tail -30
echo ""
echo "Worker:"
docker-compose logs worker | tail -20
echo ""
echo "ngrok:"
docker-compose logs ngrok | tail -20

echo ""
echo "✅ Kurulum tamamlandı!"
echo ""
echo "📌 Önemli:"
echo "   - Dashboard: http://localhost:5173"
echo "   - Dashboard: http://localhost:5173/dashboard"
echo "   - Events: http://localhost:5173/events"
echo "   - Worker: http://localhost:3000"
echo "   - ngrok Web Interface: http://localhost:4040"
echo ""
echo "🌐 ngrok Public URL'ini almak için:"
echo "   ./GET_NGROK_URL.sh"
echo "   veya"
echo "   curl -s http://localhost:4040/api/tunnels | jq -r '.tunnels[0].public_url'"
echo ""
echo "🔍 Log'ları görmek için:"
echo "   docker-compose logs -f dashboard"
echo "   docker-compose logs -f worker"
echo "   docker-compose logs -f ngrok"
echo ""
echo "🧪 Test etmek için:"
echo "   curl http://localhost:5173/dashboard"
echo "   curl http://localhost:5173/events"
