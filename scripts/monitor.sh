#!/bin/bash
# Simple monitoring script for TrustGate services
echo "=============================="
echo "TrustGate Service Status"
echo "=============================="
docker compose -f docker-compose.staging.yml ps

echo ""
echo "=============================="
echo "Recent Backend Logs (Last 10 lines)"
echo "=============================="
docker compose -f docker-compose.staging.yml logs --tail=10 backend

echo ""
echo "=============================="
echo "Disk Usage"
echo "=============================="
df -h /