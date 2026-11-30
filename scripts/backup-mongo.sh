#!/usr/bin/env bash
# Dumps MongoDB to a timestamped gzipped archive and prunes old backups.
# Usage: MONGO_URI=mongodb://localhost:27017/fundednest ./scripts/backup-mongo.sh
set -euo pipefail

MONGO_URI="${MONGO_URI:-mongodb://localhost:27017/fundednest}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

mkdir -p "$BACKUP_DIR"

timestamp=$(date -u +%Y%m%dT%H%M%SZ)
archive_path="$BACKUP_DIR/fundednest-$timestamp.gz"

echo "Backing up to $archive_path"
mongodump --uri="$MONGO_URI" --archive="$archive_path" --gzip

echo "Pruning backups older than $RETENTION_DAYS days in $BACKUP_DIR"
find "$BACKUP_DIR" -name 'fundednest-*.gz' -mtime "+$RETENTION_DAYS" -print -delete

echo "Backup complete: $archive_path ($(du -h "$archive_path" | cut -f1))"
echo "Upload this off-site (S3/GCS/etc) — a backup that only lives on the same server as the database it protects isn't a backup."
