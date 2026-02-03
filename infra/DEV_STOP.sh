#!/bin/bash
# Development modunda servisleri durdurmak için script

set -e

cd "$(dirname "$0")"

echo "🛑 Development servislerini durduruyoruz..."

docker-compose -f docker-compose.dev.yaml down

echo "✅ Servisler durduruldu!"
