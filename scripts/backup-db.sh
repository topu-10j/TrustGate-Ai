#!/bin/bash
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_DIR="./backups"
mkdir -p "$BACKUP_DIR"

echo "Starting DB backup..."
docker compose -f docker-compose.staging.yml exec -T postgres pg_dump -U trustgate_app trustgate > "$BACKUP_DIR/backup_$TIMESTAMP.sql"
echo "Backup saved to $BACKUP_DIR/backup_$TIMESTAMP.sql"