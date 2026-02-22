#!/bin/bash
# Docker disk alanını temizlemek için script
# Kullanım: ./docker-prune.sh

set -e

echo "🧹 Docker disk alanını temizliyorum..."
echo ""

# Durdurulmuş container'ları sil
echo "📦 Durdurulmuş container'ları temizliyorum..."
docker container prune -f

# Kullanılmayan image'ları sil
echo "🖼️  Kullanılmayan image'ları temizliyorum..."
docker image prune -a -f

# Kullanılmayan volume'ları sil (dikkatli!)
echo "💾 Kullanılmayan volume'ları temizliyorum..."
docker volume prune -f

# Build cache'i temizle
echo "🗑️  Build cache'i temizliyorum..."
docker builder prune -a -f

# Sistem temizliği
echo "🧽 Sistem temizliği yapıyorum..."
docker system prune -a -f --volumes

echo ""
echo "✅ Temizlik tamamlandı!"
echo ""
echo "📊 Disk kullanımı:"
docker system df
