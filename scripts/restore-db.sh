#!/bin/bash
if [ -z "$1" ]; then
    echo "Usage: ./restore-db.sh <backup_file.sql>"
    exit 1
fi
echo "Restoring database from $1..."
docker compose -f docker-compose.staging.yml exec -T postgres psql -U trustgate_app -d trustgate < "$1"
echo "Restoration complete."