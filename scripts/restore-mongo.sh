#!/usr/bin/env bash
# Restores a MongoDB archive produced by backup-mongo.sh.
# Usage: ./scripts/restore-mongo.sh <archive.gz> <source-db-name> [target-mongo-uri]
#
# <source-db-name> is the database name the archive was dumped from (the
# path segment of the MONGO_URI passed to backup-mongo.sh) - mongodump
# archives are namespaced by db name, so restoring into a differently-named
# database (which is the default here, deliberately, so a routine drill
# never touches the live db) requires an explicit --nsFrom/--nsTo remap.
#
# Defaults to restoring into fundednest_restore_drill rather than
# overwriting the live database, so this is safe to run as a routine drill.
# Pass an explicit target URI only when actually recovering from data loss.
set -euo pipefail

archive_path="${1:?Usage: restore-mongo.sh <archive.gz> <source-db-name> [target-mongo-uri]}"
source_db="${2:?Usage: restore-mongo.sh <archive.gz> <source-db-name> [target-mongo-uri]}"
target_uri="${3:-mongodb://localhost:27017/fundednest_restore_drill}"
target_db="${target_uri##*/}"

if [ ! -f "$archive_path" ]; then
  echo "Archive not found: $archive_path" >&2
  exit 1
fi

echo "Restoring $archive_path ($source_db -> $target_db) into $target_uri"
echo "(this drops any existing collections with the same name at the target first)"
# --nsInclude is required alongside --nsFrom/--nsTo - without it mongorestore
# silently matches zero namespaces and "succeeds" having restored nothing.
mongorestore --uri="$target_uri" --archive="$archive_path" --gzip --drop \
  --nsInclude="${source_db}.*" --nsFrom="${source_db}.*" --nsTo="${target_db}.*"

echo "Restore complete. Verifying collection counts:"
mongosh --quiet "$target_uri" --eval '
  db.getCollectionNames().forEach(name => print(name + ": " + db[name].countDocuments()));
'
