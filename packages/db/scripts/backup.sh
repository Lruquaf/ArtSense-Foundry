#!/bin/sh
# Pre-migration database backup script.
# Uses DATABASE_URL from environment.
# Usage: ./scripts/backup.sh [output_dir]
# Output: {output_dir}/artsense_backup_YYYYMMDD_HHMMSS.dump

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PKG_DIR="$(dirname "$SCRIPT_DIR")"
OUTPUT_DIR="${1:-$PKG_DIR/backups}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
FILENAME="artsense_backup_${TIMESTAMP}.dump"

if [ -z "$DATABASE_URL" ]; then
  echo "❌ DATABASE_URL is not set. Export it before running backup."
  echo "   Example: export DATABASE_URL=postgresql://user:pass@localhost:5432/artsense_dev"
  exit 1
fi

mkdir -p "$OUTPUT_DIR"
OUTPUT_PATH="$OUTPUT_DIR/$FILENAME"

echo "📦 Backing up database to $OUTPUT_PATH ..."
pg_dump "$DATABASE_URL" -Fc -f "$OUTPUT_PATH"

echo "✅ Backup saved: $OUTPUT_PATH"
echo "   Restore: pg_restore -d \$DATABASE_URL --clean --if-exists $OUTPUT_PATH"
