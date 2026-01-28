#!/bin/bash
# ngrok sorunlarını düzeltmek için script

set -e

echo "🔧 ngrok sorunlarını düzeltiyoruz..."

cd "$(dirname "$0")"

# Manuel ngrok process'lerini durdur
echo "🛑 Manuel ngrok process'lerini durduruyoruz..."
pkill -f "ngrok http" 2>/dev/null || echo "Manuel ngrok process bulunamadı"

# ngrok container'ını durdur
echo "📦 ngrok container'ını durduruyoruz..."
docker-compose stop ngrok 2>/dev/null || true

# ngrok container'ını kaldır
echo "🗑️  ngrok container'ını kaldırıyoruz..."
docker-compose rm -f ngrok 2>/dev/null || true

# Biraz bekle
sleep 2

# ngrok container'ını yeniden başlat
echo "🚀 ngrok container'ını yeniden başlatıyoruz..."
# Dashboard'un çalıştığından emin ol
docker-compose up -d dashboard
sleep 3
docker-compose up -d ngrok

# Biraz bekle
echo "⏳ ngrok'un başlamasını bekliyoruz..."
sleep 5

# Log'ları göster
echo ""
echo "📋 ngrok log'ları:"
echo "===================="
docker-compose logs ngrok | tail -30

echo ""
echo "🌐 ngrok URL'ini kontrol ediyoruz..."
NGROK_URL=$(curl -s http://localhost:4040/api/tunnels 2>/dev/null | grep -o '"public_url":"https://[^"]*' | head -1 | cut -d'"' -f4)

if [ -z "$NGROK_URL" ]; then
    echo "❌ ngrok URL bulunamadı!"
    echo ""
    echo "Kontrol edin:"
    echo "  1. NGROK_AUTHTOKEN doğru mu? (infra/.env dosyasında)"
    echo "  2. ngrok log'ları: docker-compose logs ngrok"
    echo "  3. ngrok web interface: http://localhost:4040"
else
    echo "✅ ngrok Public URL:"
    echo ""
    echo "   $NGROK_URL"
    echo ""
    echo "📋 Webhook URL için:"
    echo ""
    echo "   $NGROK_URL/api/webhook"
fi
