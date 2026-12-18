# ClientSphere Backup & Restore Verification

## 1. PostgreSQL Backup & Restore Procedure

### Logical Backup (`pg_dump`)
```bash
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl -f clientsphere_backup_$(date +%Y%m%d_%H%M%S).dump
```

### Restore Verification (`pg_restore`)
```bash
createdb clientsphere_restore_test
pg_restore --dbname="postgresql://clientsphere:...@localhost:5432/clientsphere_restore_test" --no-owner --no-acl clientsphere_backup.dump
psql "postgresql://clientsphere:...@localhost:5432/clientsphere_restore_test" -c "SELECT count(*) FROM \"Opportunity\";"
```

## 2. Redis Persistence

- Docker Compose runs Redis with `--appendonly yes` (`AOF` durability) backed by the `clientsphere_redisdata` persistent volume.
- Production Upstash Redis provides managed TLS replication; all authoritative automation state is also persisted in PostgreSQL (`OutboxEvent`, `AutomationExecution`, `AutomationStep`), enabling full queue recovery if Redis is flushed.
