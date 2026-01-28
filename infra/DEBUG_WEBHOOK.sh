#!/bin/bash
# Webhook debug script

echo "🔍 Webhook Debug Kontrolü"
echo ""

cd "$(dirname "$0")"

# 1. ngrok URL kontrolü
echo "1️⃣  ngrok URL kontrolü:"
NGROK_URL=$(curl -s http://localhost:4040/api/tunnels | jq -r '.tunnels[0].public_url' 2>/dev/null)
if [ -z "$NGROK_URL" ] || [ "$NGROK_URL" = "null" ]; then
    echo "   ❌ ngrok URL bulunamadı!"
else
    echo "   ✅ ngrok URL: $NGROK_URL"
    echo "   📋 Webhook URL olmalı: $NGROK_URL/api/webhook"
fi
echo ""

# 2. Webhook endpoint testi
echo "2️⃣  Webhook endpoint testi:"
WEBHOOK_RESPONSE=$(curl -s http://localhost:5173/api/webhook)
if echo "$WEBHOOK_RESPONSE" | grep -q "ok"; then
    echo "   ✅ Webhook endpoint çalışıyor"
else
    echo "   ❌ Webhook endpoint çalışmıyor: $WEBHOOK_RESPONSE"
fi
echo ""

# 3. Contract address kontrolü
echo "3️⃣  Contract address kontrolü:"
CONTRACT_ADDR=$(grep "NEXT_PUBLIC_CONTRACT_ADDRESS" ../apps/dashboard/.env.local 2>/dev/null | cut -d'=' -f2)
if [ -z "$CONTRACT_ADDR" ]; then
    echo "   ⚠️  .env.local'de contract address bulunamadı"
else
    echo "   ✅ Contract address: $CONTRACT_ADDR"
    if [ "$CONTRACT_ADDR" = "0x9B05ebaa9Df2a6cB556639e6E56fA66c6448D0eb" ]; then
        echo "   ✅ Güncel address kullanılıyor"
    else
        echo "   ⚠️  Eski address kullanılıyor olabilir!"
    fi
fi
echo ""

# 4. Event store kontrolü
echo "4️⃣  Event store kontrolü:"
EVENTS_RESPONSE=$(curl -s http://localhost:5173/api/events)
TOTAL_EVENTS=$(echo "$EVENTS_RESPONSE" | jq -r '.total' 2>/dev/null)
if [ "$TOTAL_EVENTS" = "null" ] || [ -z "$TOTAL_EVENTS" ]; then
    echo "   ⚠️  Event API'ye erişilemiyor"
else
    echo "   ✅ Toplam event sayısı: $TOTAL_EVENTS"
    if [ "$TOTAL_EVENTS" = "0" ]; then
        echo "   ⚠️  Henüz event yok - webhook çağrılmamış olabilir"
    fi
fi
echo ""

# 5. Dashboard log kontrolü
echo "5️⃣  Son dashboard log'ları (webhook ile ilgili):"
docker-compose logs dashboard --tail=20 | grep -E "webhook|event|SaleEnabled" || echo "   ⚠️  Webhook log'u bulunamadı"
echo ""

echo "📋 Yapılacaklar:"
echo "   1. Alchemy Dashboard'da webhook GraphQL query'sini kontrol edin"
echo "   2. Contract address'in 0x9B05ebaa9Df2a6cB556639e6E56fA66c6448D0eb olduğundan emin olun"
echo "   3. Webhook URL'inin $NGROK_URL/api/webhook olduğundan emin olun"
echo "   4. Webhook'un aktif olduğundan emin olun"
echo "   5. setSaleEnabled çalıştırın ve log'ları izleyin:"
echo "      docker-compose logs -f dashboard"
