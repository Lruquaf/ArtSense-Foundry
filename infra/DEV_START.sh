#!/bin/bash
# Development modunda servisleri başlatmak için script
# Hot reload aktif - kod değişiklikleri anında yansır!

set -e

echo "🚀 Development modunda servisleri başlatıyoruz..."
echo "📝 Kod değişiklikleri otomatik olarak yansıyacak (hot reload aktif)"
echo ""

cd "$(dirname "$0")"

# Development compose dosyasını kullanarak başlat
echo "🔨 Container'ları build ediyoruz (ilk seferde biraz zaman alabilir)..."
DOCKER_BUILDKIT=1 docker compose -f docker-compose.dev.yaml build

echo "🚀 Container'ları başlatıyoruz..."
docker compose -f docker-compose.dev.yaml up -d

echo ""
echo "✅ Servisler başlatıldı!"
echo ""
echo "📋 Container durumları:"
docker compose -f docker-compose.dev.yaml ps

echo ""
echo "📝 Log'ları görmek için:"
echo "   docker compose -f docker-compose.dev.yaml logs -f dashboard"
echo "   docker compose -f docker-compose.dev.yaml logs -f worker"
echo ""
echo "🛑 Durdurmak için:"
echo "   docker compose -f docker-compose.dev.yaml down"
echo ""
echo "💡 İpucu: Kod değişiklikleriniz otomatik olarak yansıyacak!"
echo "   Dashboard: http://localhost:5173"
echo "   Ngrok UI: http://localhost:4040"
