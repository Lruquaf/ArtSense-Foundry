#!/bin/bash
# ngrok public URL'ini almak için script

echo "🔍 ngrok public URL'ini alıyoruz..."
echo ""

NGROK_URL=$(curl -s http://localhost:4040/api/tunnels | grep -o '"public_url":"https://[^"]*' | head -1 | cut -d'"' -f4)

if [ -z "$NGROK_URL" ]; then
    echo "❌ ngrok URL bulunamadı!"
    echo ""
    echo "Kontrol edin:"
    echo "  1. ngrok container çalışıyor mu? (docker compose ps)"
    echo "  2. ngrok web interface: http://localhost:4040"
    echo "  3. ngrok log'ları: docker compose logs ngrok"
    exit 1
fi

echo "✅ ngrok Public URL:"
echo ""
echo "   $NGROK_URL"
echo ""
echo "📋 Webhook URL için:"
echo ""
echo "   $NGROK_URL/api/webhook"
echo ""
echo "🔗 ngrok Web Interface:"
echo ""
echo "   http://localhost:4040"
echo ""
