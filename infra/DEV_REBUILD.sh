#!/bin/bash
# Development modunda sadece container'ları rebuild etmek için script
# (Dependencies değiştiğinde kullanın)

set -e

cd "$(dirname "$0")"

echo "🔨 Development container'larını rebuild ediyoruz..."

# Cache olmadan rebuild (dependencies değiştiyse)
docker-compose -f docker-compose.dev.yaml build --no-cache

echo "✅ Rebuild tamamlandı!"
echo "🚀 Servisleri başlatmak için: ./DEV_START.sh"
