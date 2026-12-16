#!/bin/bash

# Restores the dev database (the total-recall-db container of docker-compose.yml) from a dump.
# Usage: ./scripts/restore-db.sh <backup file>

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

if [ -z "$1" ]; then
  echo -e "${RED}❌ No backup file given${NC}"
  echo -e "${YELLOW}Usage: ./scripts/restore-db.sh <backup file>${NC}"
  echo -e "${YELLOW}Example: ./scripts/restore-db.sh backups/total_recall_backup_20251202_120000.sql${NC}"
  exit 1
fi

BACKUP_FILE="$1"

if [ ! -f "$BACKUP_FILE" ]; then
  echo -e "${RED}❌ File not found: $BACKUP_FILE${NC}"
  exit 1
fi

DB_USER="postgres"
DB_NAME="total_recall"

echo -e "${YELLOW}⚠️  This deletes all current data in $DB_NAME!${NC}"
echo -e "${YELLOW}Backup file: $BACKUP_FILE${NC}"
read -p "Continue? (yes/no): " CONFIRM

if [ "$CONFIRM" != "yes" ]; then
  echo -e "${YELLOW}❌ Cancelled${NC}"
  exit 0
fi

echo -e "${YELLOW}🔄 Restoring the database...${NC}"

if ! docker ps | grep -q "total-recall-db"; then
  echo -e "${RED}❌ The PostgreSQL container is not running.${NC}"
  echo -e "${YELLOW}   Start it: docker compose up -d db${NC}"
  exit 1
fi

# Drop and recreate the database, then load the dump
docker exec total-recall-db psql -U "$DB_USER" -c "DROP DATABASE IF EXISTS $DB_NAME;"
docker exec total-recall-db psql -U "$DB_USER" -c "CREATE DATABASE $DB_NAME;"

if docker exec -i total-recall-db psql -U "$DB_USER" -d "$DB_NAME" < "$BACKUP_FILE"; then
  echo -e "${GREEN}✅ Database restored${NC}"
  echo -e "${YELLOW}🔄 Don't forget: npx prisma generate${NC}"
else
  echo -e "${RED}❌ Restore failed${NC}"
  exit 1
fi
