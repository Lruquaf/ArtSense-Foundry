#!/bin/bash
# Docker dev ortamını tamamen temizleyip yeniden kurar (docker-compose.dev.yaml)

set -e

COMPOSE_FILE="docker-compose.dev.yaml"
PROJECT_NAME="artsense-infra-dev"

echo "🧹 Docker dev ortamını tamamen temizliyoruz..."

cd "$(dirname "$0")"

# 1. Çalışan container'ları durdur ve kaldır
echo "📦 Çalışan container'ları durdurup kaldırıyoruz..."
docker compose -p "$PROJECT_NAME" -f "$COMPOSE_FILE" down -v --remove-orphans 2>/dev/null || true
# İsimle de zorla kapat (compose bazen farklı proje adı kullanabilir)
for name in artsense-infra-postgres-dev artsense-infra-worker-dev artsense-infra-dashboard-dev artsense-infra-ngrok-dev; do
  docker stop "$name" 2>/dev/null || true
  docker rm -f "$name" 2>/dev/null || true
done

# 2. Bu projeye ait image'ları sil
echo "🗑️  Proje image'larını siliyoruz..."
for img in $(docker images --format '{{.Repository}}:{{.Tag}}' | grep -E 'artsense-infra|fragmented-art' || true); do
  docker rmi -f "$img" 2>/dev/null || true
done

# 3. Build cache temizle
echo "🧹 Build cache temizleniyor..."
docker builder prune -a -f

# 4. Kullanılmayan image/container/volume temizle
echo "🗑️  Kullanılmayan Docker kaynakları temizleniyor..."
docker system prune -a -f --volumes

# 5. Yeniden build
echo "🔨 Sistemi yeniden build ediyoruz (dev)..."
DOCKER_BUILDKIT=1 docker compose -p "$PROJECT_NAME" -f "$COMPOSE_FILE" build --no-cache

# 6. Başlat
echo "🚀 Servisleri başlatıyoruz..."
docker compose -p "$PROJECT_NAME" -f "$COMPOSE_FILE" up -d

# 7. Log'ları göster
echo ""
echo "📋 Container log'ları:"
echo "Postgres:"
docker compose -p "$PROJECT_NAME" -f "$COMPOSE_FILE" logs postgres | tail -10
echo ""
echo "Worker:"
docker compose -p "$PROJECT_NAME" -f "$COMPOSE_FILE" logs worker | tail -10
echo ""
echo "Dashboard:"
docker compose -p "$PROJECT_NAME" -f "$COMPOSE_FILE" logs dashboard | tail -10

echo ""
echo "✅ Dev ortamı kurulumu tamamlandı!"
echo ""
echo "📌 Servisler:"
echo "   - Postgres: localhost:5432 (artsense/artsense_dev)"
echo "   - Worker:  http://localhost:3000"
echo "   - Dashboard: http://localhost:5173"
echo "   - Ngrok UI: http://localhost:4040"
echo ""
echo "🔍 Log'ları görmek için:"
echo "   docker compose -p $PROJECT_NAME -f $COMPOSE_FILE logs -f postgres"
echo "   docker compose -p $PROJECT_NAME -f $COMPOSE_FILE logs -f worker"
echo "   docker compose -p $PROJECT_NAME -f $COMPOSE_FILE logs -f dashboard"
