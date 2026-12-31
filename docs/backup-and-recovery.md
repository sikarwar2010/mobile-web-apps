# Backup and recovery

Production data lives in Postgres, Redis, and MinIO/S3. Application images are rebuildable; the volumes are not.

## Take a backup

```bash
BACKUP_ROOT=/backups scripts/backup/all.sh
```

The script writes Postgres (`pg_dump` custom format), Redis, and object storage under `$BACKUP_ROOT/<date>/` and creates a `.complete` marker when every part succeeded. Copy that folder off the server.

`scripts/ops/backup-pg.sh` is a thin wrapper around `scripts/backup/postgres.sh` for a database-only dump. `DATABASE_URL` is required.

## Restore

`scripts/restore/all.sh` refuses to run without `CONFIRM=yes`. Practise on a throwaway database and bucket before a real recovery.

1. Stop writers (API and worker) or restore into a new volume.
2. Restore Postgres first, then MinIO, then Redis if queue state must come back.
3. Run `pnpm db:deploy` only if the restored dump is older than the current migrations.
4. Start API and worker and check `/ready`.

Never run `prisma migrate reset`, `docker compose down -v`, or `docker volume prune` against production.

## What a backup does not replace

- Clerk users and sessions live in Clerk. Restore the application database, then run admin Clerk sync or wait for the periodic reconcile. Webhook delivery is optional.
- Google Maps keys, ULB API keys, and HMAC secrets live in the secret store. See [credential rotation](credential-rotation.md).
- Git history is not a backup of survey data.

## Retention

Keep daily backups according to the municipal retention policy. Test a restore at least once per release cycle. Record who approved any deletion of historical logs or backups.
