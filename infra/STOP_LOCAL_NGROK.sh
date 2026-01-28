#!/bin/bash
# Local'de çalışan ngrok process'lerini durdurmak için script

echo "🔍 Local'de çalışan ngrok process'lerini arıyoruz..."

NGROK_PIDS=$(ps aux | grep ngrok | grep -v grep | awk '{print $2}')

if [ -z "$NGROK_PIDS" ]; then
    echo "✅ Local'de çalışan ngrok process'i bulunamadı."
    exit 0
fi

echo "📋 Bulunan ngrok process'leri:"
ps aux | grep ngrok | grep -v grep

echo ""
read -p "Bu process'leri durdurmak istiyor musunuz? (y/N): " -n 1 -r
echo

if [[ $REPLY =~ ^[Yy]$ ]]; then
    echo "🛑 ngrok process'lerini durduruyoruz..."
    for PID in $NGROK_PIDS; do
        echo "   Killing PID: $PID"
        kill $PID 2>/dev/null || true
    done
    sleep 2
    
    # Force kill if still running
    for PID in $NGROK_PIDS; do
        if ps -p $PID > /dev/null 2>&1; then
            echo "   Force killing PID: $PID"
            kill -9 $PID 2>/dev/null || true
        fi
    done
    
    echo "✅ ngrok process'leri durduruldu."
else
    echo "❌ İptal edildi."
    exit 1
fi
