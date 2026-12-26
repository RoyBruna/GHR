# Backups y Recuperación ante Desastres (DR)

GHR aplica una estrategia de respaldo en **dos capas independientes** para proteger la operación del hotel y el historial de auditoría.

## 1. Estrategia de dos capas

1. **Neon PITR (Point-in-Time Recovery):**
   - Activo de forma nativa en la branch productiva `main`.
   - Permite restaurar la base de datos a cualquier segundo dentro de la ventana del plan de Neon (ideal para errores humanos recientes, ej. borrado o actualización accidental).
2. **Copia externa cifrada diaria (`pg_dump` → GPG AES-256 → Cloudflare R2):**
   - Automatizada mediante [backup-db.yml](../.github/workflows/backup-db.yml).
   - Se ejecuta todos los días a las `06:00 UTC` (`03:00 ART`).
   - Cada dump (`--format=custom --no-owner --no-acl`) se cifra con AES-256 usando `BACKUP_GPG_PASSPHRASE` antes de subirlo al bucket privado `db-backups/ghr-YYYYMMDD-HHMMSS.dump.gpg`.
   - Retención automática: **30 días**.

## 2. Objetivos de recuperación (RTO / RPO)

| Escenario                                    | Mecanismo                                       | RPO objetivo | RTO objetivo |
| -------------------------------------------- | ----------------------------------------------- | ------------ | ------------ |
| Error operativo reciente (últimas horas)     | Neon PITR sobre branch temporal                 | < 1 minuto   | < 15 minutos |
| Corrupción lógica o pérdida de proyecto Neon | Último dump cifrado en R2                       | <= 24 horas  | < 60 minutos |
| Incidente en adjuntos de reportes            | Versionado / política de retención en bucket R2 | <= 24 horas  | < 30 minutos |

## 3. Secrets requeridos en GitHub Actions

En **Settings → Secrets and variables → Actions** del repositorio:

- `NEON_PROD_DATABASE_URL`: cadena de conexión **directa** (no pooler) de la branch `main` con rol propietario o de solo lectura total.
- `BACKUP_GPG_PASSPHRASE`: frase de cifrado larga (> 32 caracteres). Guardarla también fuera de GitHub en un gestor de contraseñas.
- `BACKUP_R2_ENDPOINT`: endpoint S3-compatible de Cloudflare R2 (`https://<account-id>.r2.cloudflarestorage.com`).
- `BACKUP_R2_BUCKET`: nombre del bucket privado de backups.
- `BACKUP_R2_ACCESS_KEY_ID` y `BACKUP_R2_SECRET_ACCESS_KEY`: token S3 restringido únicamente a ese bucket.

## 4. Simulacro de restauración (Restore Drill)

Realizar al menos **una vez antes de salir a producción** y luego de forma trimestral. **Nunca restaurar sobre `main` directamente.**

1. Crear una branch temporal en Neon (ejemplo: `dr-drill-YYYYMMDD`) a partir de una base vacía o desde la branch actual.
2. Descargar el último backup cifrado desde Cloudflare R2:

   ```bash
   aws --endpoint-url "$BACKUP_R2_ENDPOINT" s3 ls "s3://${BACKUP_R2_BUCKET}/db-backups/"
   aws --endpoint-url "$BACKUP_R2_ENDPOINT" s3 cp \
     "s3://${BACKUP_R2_BUCKET}/db-backups/ghr-YYYYMMDD-HHMMSS.dump.gpg" ./restore.dump.gpg
   ```

3. Descifrar y restaurar en la branch temporal (`DR_BRANCH_DATABASE_URL`):

   ```bash
   gpg --decrypt --output ./restore.dump ./restore.dump.gpg
   pg_restore --clean --if-exists --no-owner --no-acl --dbname "$DR_BRANCH_DATABASE_URL" ./restore.dump
   rm -f ./restore.dump ./restore.dump.gpg
   ```

4. Verificar integridad con SQL en la branch temporal:

   ```sql
   SELECT table_name, (xpath('/row/cnt/text()', query_to_xml(
     format('SELECT count(*) AS cnt FROM %I.%I', table_schema, table_name), false, true, ''
   )))[1]::text::int AS row_count
   FROM information_schema.tables
   WHERE table_schema = 'public'
   ORDER BY table_name;

   SELECT tablename, rowsecurity
   FROM pg_tables
   WHERE schemaname = 'public'
   ORDER BY tablename;

   SELECT count(*) AS audit_entries, max(created_at) AS last_event FROM audit_log;
   ```

5. Confirmar que:
   - Todas las tablas sensibles tienen `rowsecurity = true`.
   - `audit_log` conserva el último evento esperado.
   - `ghr_app_role` conserva los permisos correctos (re-aplicar grants de `docs/deployment.md` si la branch se creó nueva desde cero).
6. Eliminar la branch temporal `dr-drill-YYYYMMDD` en Neon al finalizar.
