#!/bin/bash
# Docker dashboard container'ını rebuild etmek için script

set -e

echo "🔄 Dashboard container'ını rebuild ediyoruz..."

cd "$(dirname "$0")"

# Container'ı durdur
echo "📦 Container'ı durduruyoruz..."
docker-compose stop dashboard

# Container'ı rebuild et
echo "🔨 Container'ı rebuild ediyoruz..."
docker-compose build dashboard

# Container'ı başlat
echo "🚀 Container'ı başlatıyoruz..."
docker-compose up -d dashboard

# Log'ları göster
echo "📋 Container log'ları:"
docker-compose logs -f dashboard
