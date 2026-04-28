#!/bin/bash
# Tek Docker yönetim script'i - Tüm servisleri yönetir
# Kullanım: ./docker.sh [dev|prod|start|build|stop|clean|logs|restart|rebuild|prune|df]

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

COMPOSE_FILE="docker-compose.yaml"
COMPOSE_DEV_FILE="docker-compose.dev.yaml"

# Renkler
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Yardım mesajı
show_help() {
    echo -e "${BLUE}Docker Yönetim Script'i${NC}"
    echo ""
    echo "Kullanım: ./docker.sh [komut]"
    echo ""
    echo "Komutlar:"
    echo "  dev       - Dev ortamını başlat (hot reload, volume mount)"
    echo "  prod      - Production ortamını build et ve başlat"
    echo "  start     - Durmuş servisleri build etmeden başlat"
    echo "  build     - Çalışan ortamdaki servis(ler)i sadece build et"
    echo "  stop      - Tüm servisleri durdur"
    echo "  clean     - Tüm servisleri durdur ve temizle (volume'lar hariç)"
    echo "  clean-all - Tüm servisleri durdur, temizle VE volume'ları sil (VERİTABANI SİLİNİR!)"
    echo "  db-migrate   - Prod veritabanına Prisma migration (boş DB / clean-all sonrası zorunlu)"
    echo "  logs      - Logları göster (tüm servisler)"
    echo "  restart   - Servisleri yeniden başlat"
    echo "  rebuild   - Servisleri rebuild et (yeni paketler için)"
    echo "  status    - Container durumlarını göster"
    echo "  prune     - Kullanılmayan Docker verilerini temizle (güvenli)"
    echo "  df        - Docker disk kullanımını göster"
    echo ""
    echo "Örnekler:"
    echo "  ./docker.sh dev          # Dev ortamını başlat"
    echo "  ./docker.sh prod        # Production build ve start (Prisma migrate dahil)"
    echo "  ./docker.sh db-migrate  # Sadece migrate (stack çalışırken; tablo yoksa 500 gider)"
    echo "  ./docker.sh logs worker  # Sadece worker logları"
    echo "  ./docker.sh build dashboard  # Sadece dashboard image'ını build et"
    echo "  ./docker.sh start worker     # Durmuş worker'ı başlat"
    echo "  ./docker.sh rebuild worker  # Worker'ı rebuild et (yeni paketler için)"
    echo "  ./docker.sh prune        # Kullanılmayan volume/image/container temizliği"
    echo "  ./docker.sh prune deep   # Build cache dahil daha agresif temizlik"
    echo "  ./docker.sh stop         # Tüm servisleri durdur"
}

# Docker disk kullanımını göster
show_docker_df() {
    check_requirements
    echo -e "${BLUE}💾 Docker disk kullanımı:${NC}"
    docker system df
}

# Kullanılmayan Docker verilerini güvenli temizle
prune_unused() {
    check_requirements
    PRUNE_MODE="${2:-safe}"

    echo -e "${YELLOW}🧹 Kullanılmayan Docker verilerini temizliyorum...${NC}"
    echo -e "${BLUE}ℹ️  Çalışan container/volume'lar korunur.${NC}"
    echo ""
    echo -e "${BLUE}Önceki durum:${NC}"
    docker system df || true
    echo ""

    # Sadece kullanılmayan (dangling + unreferenced) kaynaklar temizlenir.
    docker container prune -f || true
    docker image prune -f || true
    docker network prune -f || true
    docker volume prune -f || true

    if [ "$PRUNE_MODE" = "deep" ]; then
        echo -e "${BLUE}🧱 Build cache temizliği (deep mode)...${NC}"
        docker builder prune -af || true
    else
        echo -e "${YELLOW}ℹ️  Build cache korunuyor. Derin temizlik için: ./docker.sh prune deep${NC}"
    fi

    echo ""
    echo -e "${GREEN}✅ Prune tamamlandı.${NC}"
    echo -e "${BLUE}Sonraki durum:${NC}"
    docker system df || true
}

# Hata kontrolü
check_requirements() {
    if ! command -v docker &> /dev/null; then
        echo -e "${RED}❌ Docker bulunamadı. Lütfen Docker'ı yükleyin.${NC}"
        exit 1
    fi

    if ! command -v docker-compose &> /dev/null && ! docker compose version &> /dev/null; then
        echo -e "${RED}❌ docker-compose bulunamadı. Lütfen docker-compose'u yükleyin.${NC}"
        exit 1
    fi

    # docker compose (v2) veya docker-compose (v1) kontrolü
    if docker compose version &> /dev/null; then
        COMPOSE_CMD="docker compose"
    else
        COMPOSE_CMD="docker-compose"
    fi
}

# Dev ortamını başlat
start_dev() {
    echo -e "${GREEN}🚀 Dev ortamını başlatıyorum...${NC}"
    echo ""
    
    check_requirements
    
    echo -e "${BLUE}📦 Servisleri build ediyorum (cache ile)...${NC}"
    $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" build
    
    echo -e "${BLUE}🚀 Servisleri başlatıyorum...${NC}"
    $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" up -d
    
    echo ""
    echo -e "${GREEN}✅ Dev ortamı başlatıldı!${NC}"
    echo ""
    echo -e "${BLUE}📊 Servis URL'leri:${NC}"
    echo "   - Dashboard: http://localhost:5173"
    echo "   - Worker API: http://localhost:3000"
    echo "   - Ngrok UI: http://localhost:4040"
    echo "   - PostgreSQL: localhost:5432"
    echo ""
    echo -e "${YELLOW}💡 Logları görmek için: ./docker.sh logs${NC}"
}

# Prisma: container içi schema yolu (worker WORKDIR=/repo)
PRISMA_SCHEMA="packages/db/prisma/schema.prisma"

# Production: boş / yeni veritabanına migration uygular; clean-all sonrası zorunlu
run_prod_migrations() {
    check_requirements
    echo -e "${BLUE}🗄️  Prisma migrasyonları uygulanıyor (prisma migrate deploy)...${NC}"
    if ! $COMPOSE_CMD -f "$COMPOSE_FILE" run -T --rm worker \
        npx prisma migrate deploy --schema="$PRISMA_SCHEMA"; then
        echo -e "${RED}❌ Migrasyon başarısız. Önce: ./docker.sh prod veya en azından postgres+worker imajı hazır olmalı.${NC}"
        exit 1
    fi
    echo -e "${GREEN}✅ Migrasyonlar uygulandı.${NC}"
    echo -e "${BLUE}🔄 Worker yeniden başlatılıyor (tablolar oluştu; bootstrap tekrar denenir)...${NC}"
    $COMPOSE_CMD -f "$COMPOSE_FILE" restart worker
}

# Production ortamını build et ve başlat
start_prod() {
    echo -e "${GREEN}🏗️  Production ortamını build ediyorum...${NC}"
    echo ""
    
    check_requirements
    
    # Prod'da host üzerinde pre-build check yok: doğrulama Docker build aşamasında
    # yapılır; sunucuda npm/node_modules veya Prisma engine izinleri gerekmez.
    # Yerel/CI için: bash scripts/pre-build-check.sh
    
    echo -e "${BLUE}📦 Servisleri build ediyorum (cache olmadan)...${NC}"
    $COMPOSE_CMD -f "$COMPOSE_FILE" build --no-cache
    
    echo -e "${BLUE}🚀 Servisleri başlatıyorum...${NC}"
    $COMPOSE_CMD -f "$COMPOSE_FILE" up -d

    # clean-all / yeni volume: Postgres boş; Prisma tabloları yok. migrate olmadan auth 500 verir.
    run_prod_migrations

    echo ""
    echo -e "${GREEN}✅ Production ortamı başlatıldı!${NC}"
    echo ""
    echo -e "${BLUE}📊 Servis URL'leri:${NC}"
    echo "   - Dashboard (public): http://localhost:3000"
    echo "   - Worker API: internal only (http://worker:3000, Docker network)"
    echo "   - PostgreSQL: internal only (postgres:5432, Docker network)"
    echo ""
    echo -e "${YELLOW}💡 Logları görmek için: ./docker.sh logs${NC}"
    echo -e "${YELLOW}💡 Servis bazlı log: ./docker.sh logs dashboard | ./docker.sh logs worker | ./docker.sh logs postgres${NC}"
}

# Servisleri durdur
stop_services() {
    echo -e "${YELLOW}🛑 Servisleri durduruyorum...${NC}"
    
    check_requirements
    
    # Dev ve prod'u durdur
    $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" down 2>/dev/null || true
    $COMPOSE_CMD -f "$COMPOSE_FILE" down 2>/dev/null || true
    
    echo -e "${GREEN}✅ Tüm servisler durduruldu.${NC}"
}

# Temizle (volume'lar hariç)
clean_services() {
    echo -e "${YELLOW}🧹 Servisleri temizliyorum (volume'lar korunuyor)...${NC}"
    
    check_requirements
    
    stop_services
    
    # Container'ları ve image'ları temizle
    echo -e "${BLUE}🗑️  Container'ları ve image'ları temizliyorum...${NC}"
    $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" down --rmi local 2>/dev/null || true
    $COMPOSE_CMD -f "$COMPOSE_FILE" down --rmi local 2>/dev/null || true
    
    echo -e "${GREEN}✅ Temizlik tamamlandı.${NC}"
}

# Tam temizlik (volume'lar dahil - DİKKAT!)
clean_all() {
    echo -e "${RED}⚠️  DİKKAT: Bu işlem TÜM volume'ları silecek (veritabanı dahil)!${NC}"
    read -p "Devam etmek istediğinizden emin misiniz? (yes/no): " confirm
    
    if [ "$confirm" != "yes" ]; then
        echo -e "${YELLOW}İşlem iptal edildi.${NC}"
        exit 0
    fi
    
    echo -e "${YELLOW}🧹 Tüm servisleri ve volume'ları temizliyorum...${NC}"
    
    check_requirements
    
    stop_services
    
    # Volume'lar dahil temizle
    echo -e "${BLUE}🗑️  Container'ları, image'ları ve volume'ları temizliyorum...${NC}"
    $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" down -v --rmi local 2>/dev/null || true
    $COMPOSE_CMD -f "$COMPOSE_FILE" down -v --rmi local 2>/dev/null || true
    
    echo -e "${GREEN}✅ Tam temizlik tamamlandı.${NC}"
}

# Logları göster
show_logs() {
    check_requirements
    
    SERVICE="${2:-}"
    
    if [ -z "$SERVICE" ]; then
        echo -e "${BLUE}📋 Tüm servislerin logları:${NC}"
        echo -e "${YELLOW}(Ctrl+C ile çıkış)${NC}"
        echo ""
        # Dev veya prod hangisi çalışıyorsa onun loglarını göster
        if $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" ps | grep -q "Up"; then
            $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" logs -f
        elif $COMPOSE_CMD -f "$COMPOSE_FILE" ps | grep -q "Up"; then
            $COMPOSE_CMD -f "$COMPOSE_FILE" logs -f
        else
            echo -e "${YELLOW}⚠️  Çalışan servis bulunamadı.${NC}"
        fi
    else
        echo -e "${BLUE}📋 $SERVICE servisinin logları:${NC}"
        echo -e "${YELLOW}(Ctrl+C ile çıkış)${NC}"
        echo ""
        if $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" ps | grep -q "$SERVICE.*Up"; then
            $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" logs -f "$SERVICE"
        elif $COMPOSE_CMD -f "$COMPOSE_FILE" ps | grep -q "$SERVICE.*Up"; then
            $COMPOSE_CMD -f "$COMPOSE_FILE" logs -f "$SERVICE"
        else
            echo -e "${YELLOW}⚠️  $SERVICE servisi çalışmıyor.${NC}"
        fi
    fi
}

# Durum göster
show_status() {
    check_requirements
    
    echo -e "${BLUE}📊 Dev ortamı durumu:${NC}"
    $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" ps 2>/dev/null || echo "  Çalışmıyor"
    echo ""
    echo -e "${BLUE}📊 Production ortamı durumu:${NC}"
    $COMPOSE_CMD -f "$COMPOSE_FILE" ps 2>/dev/null || echo "  Çalışmıyor"
}

# Yeniden başlat
restart_services() {
    check_requirements
    
    SERVICE="${2:-}"
    
    if [ -z "$SERVICE" ]; then
        echo -e "${YELLOW}🔄 Tüm servisleri yeniden başlatıyorum...${NC}"
        if $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" ps | grep -q "Up"; then
            $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" restart
        elif $COMPOSE_CMD -f "$COMPOSE_FILE" ps | grep -q "Up"; then
            $COMPOSE_CMD -f "$COMPOSE_FILE" restart
        else
            echo -e "${YELLOW}⚠️  Çalışan servis bulunamadı.${NC}"
        fi
    else
        echo -e "${YELLOW}🔄 $SERVICE servisini yeniden başlatıyorum...${NC}"
        if $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" ps | grep -q "$SERVICE.*Up"; then
            $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" restart "$SERVICE"
        elif $COMPOSE_CMD -f "$COMPOSE_FILE" ps | grep -q "$SERVICE.*Up"; then
            $COMPOSE_CMD -f "$COMPOSE_FILE" restart "$SERVICE"
        else
            echo -e "${YELLOW}⚠️  $SERVICE servisi çalışmıyor.${NC}"
        fi
    fi
    
    echo -e "${GREEN}✅ Yeniden başlatma tamamlandı.${NC}"
}

# Durmuş servisleri başlat (build etmez)
start_services() {
    check_requirements

    SERVICE="${2:-}"

    if [ -z "$SERVICE" ]; then
        echo -e "${YELLOW}▶️  Durmuş servisleri başlatıyorum...${NC}"
        # Prod compose varsayılan akış; gerekirse dev için -f docker-compose.dev.yaml kullanılabilir.
        $COMPOSE_CMD -f "$COMPOSE_FILE" up -d
    else
        echo -e "${YELLOW}▶️  $SERVICE servisini başlatıyorum...${NC}"
        $COMPOSE_CMD -f "$COMPOSE_FILE" up -d "$SERVICE"
    fi

    echo -e "${GREEN}✅ Başlatma tamamlandı.${NC}"
}

# Rebuild servis (dev ortamı için)
build_service() {
    check_requirements

    SERVICE="${2:-}"

    if [ -z "$SERVICE" ]; then
        echo -e "${YELLOW}📦 Çalışan ortamdaki tüm servisleri build ediyorum...${NC}"
        if $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" ps | grep -q "Up"; then
            $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" build --no-cache
        elif $COMPOSE_CMD -f "$COMPOSE_FILE" ps | grep -q "Up"; then
            $COMPOSE_CMD -f "$COMPOSE_FILE" build --no-cache
        else
            echo -e "${YELLOW}⚠️  Çalışan servis bulunamadı. Hedef ortamı belirtmek için dev/prod başlatın.${NC}"
            exit 1
        fi
    else
        echo -e "${YELLOW}📦 $SERVICE servisini build ediyorum...${NC}"
        if $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" ps | grep -q "Up"; then
            $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" build --no-cache "$SERVICE"
        elif $COMPOSE_CMD -f "$COMPOSE_FILE" ps | grep -q "Up"; then
            $COMPOSE_CMD -f "$COMPOSE_FILE" build --no-cache "$SERVICE"
        else
            echo -e "${YELLOW}⚠️  Çalışan servis bulunamadı. Hedef ortamı belirtmek için dev/prod başlatın.${NC}"
            exit 1
        fi
    fi

    echo -e "${GREEN}✅ Build tamamlandı.${NC}"
}

# Rebuild servis (dev ortamı için)
rebuild_service() {
    check_requirements
    
    SERVICE="${2:-}"
    
    if [ -z "$SERVICE" ]; then
        echo -e "${YELLOW}🔄 Tüm servisleri rebuild ediyorum...${NC}"
        if $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" ps | grep -q "Up"; then
            echo -e "${BLUE}📦 Dev servisleri rebuild ediyorum...${NC}"
            $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" build --no-cache
            $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" up -d
        elif $COMPOSE_CMD -f "$COMPOSE_FILE" ps | grep -q "Up"; then
            echo -e "${BLUE}📦 Production servisleri rebuild ediyorum...${NC}"
            $COMPOSE_CMD -f "$COMPOSE_FILE" build --no-cache
            $COMPOSE_CMD -f "$COMPOSE_FILE" up -d
        else
            echo -e "${YELLOW}⚠️  Çalışan servis bulunamadı. Dev ortamını başlatmak için: ./docker.sh dev${NC}"
        fi
    else
        echo -e "${YELLOW}🔄 $SERVICE servisini rebuild ediyorum...${NC}"
        if $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" ps | grep -q "Up"; then
            $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" build --no-cache "$SERVICE"
            $COMPOSE_CMD -f "$COMPOSE_DEV_FILE" up -d "$SERVICE"
        elif $COMPOSE_CMD -f "$COMPOSE_FILE" ps | grep -q "Up"; then
            $COMPOSE_CMD -f "$COMPOSE_FILE" build --no-cache "$SERVICE"
            $COMPOSE_CMD -f "$COMPOSE_FILE" up -d "$SERVICE"
        else
            echo -e "${YELLOW}⚠️  Çalışan servis bulunamadı. Dev ortamını başlatmak için: ./docker.sh dev${NC}"
        fi
    fi
    
    echo -e "${GREEN}✅ Rebuild tamamlandı.${NC}"
}

# Ana komut yönlendirme
case "${1:-}" in
    dev)
        start_dev
        ;;
    prod)
        start_prod
        ;;
    start)
        start_services "$@"
        ;;
    build)
        build_service "$@"
        ;;
    stop)
        stop_services
        ;;
    clean)
        clean_services
        ;;
    clean-all)
        clean_all
        ;;
    db-migrate)
        check_requirements
        if ! $COMPOSE_CMD -f "$COMPOSE_FILE" ps 2>/dev/null | grep -q "Up"; then
            echo -e "${RED}❌ Production stack çalışmıyor. Önce: ./docker.sh prod${NC}"
            exit 1
        fi
        run_prod_migrations
        ;;
    logs)
        show_logs "$@"
        ;;
    status)
        show_status
        ;;
    restart)
        restart_services "$@"
        ;;
    rebuild)
        rebuild_service "$@"
        ;;
    prune)
        prune_unused
        ;;
    df)
        show_docker_df
        ;;
    help|--help|-h|"")
        show_help
        ;;
    *)
        echo -e "${RED}❌ Bilinmeyen komut: $1${NC}"
        echo ""
        show_help
        exit 1
        ;;
esac
