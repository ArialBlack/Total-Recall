#!/bin/bash

# Dumps the dev database (the total-recall-db container of docker-compose.yml) to ./backups.
# Usage: ./scripts/backup-db.sh   (npm run db:migrate runs it before migrating)

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

DB_USER="postgres"
DB_NAME="total_recall"

BACKUP_DIR="./backups"
mkdir -p "$BACKUP_DIR"

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="$BACKUP_DIR/total_recall_backup_$TIMESTAMP.sql"

echo -e "${YELLOW}🔄 Backing up the database...${NC}"

if ! docker ps | grep -q "total-recall-db"; then
  echo -e "${RED}❌ The PostgreSQL container is not running.${NC}"
  echo -e "${YELLOW}   Start it: docker compose up -d db${NC}"
  exit 1
fi

if docker exec total-recall-db pg_dump -U "$DB_USER" -d "$DB_NAME" > "$BACKUP_FILE"; then
  SIZE=$(du -h "$BACKUP_FILE" | cut -f1)
  echo -e "${GREEN}✅ Backup created${NC}"
  echo -e "${GREEN}📁 File: $BACKUP_FILE${NC}"
  echo -e "${GREEN}💾 Size: $SIZE${NC}"

  BACKUP_COUNT=$(ls -1 "$BACKUP_DIR"/*.sql 2>/dev/null | wc -l)
  echo -e "${YELLOW}📊 Backups in total: $BACKUP_COUNT${NC}"
  if [ "$BACKUP_COUNT" -gt 10 ]; then
    echo -e "${YELLOW}⚠️  More than 10 backups: consider removing old ones in $BACKUP_DIR${NC}"
  fi
else
  echo -e "${RED}❌ Backup failed${NC}"
  exit 1
fi
