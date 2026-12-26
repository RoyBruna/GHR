# Guía de Despliegue a Producción — GHR

Esta guía cubre la puesta en marcha productiva de **GHR Web/API** (Vercel + Neon + Cloudflare R2) y la generación de instaladores **GHR Recepción** para Windows (`.exe` NSIS y `.msi`).

## 1. Base de datos en Neon (Producción y Preview)

1. Asegurate de tener la branch **`main`** reservada exclusivamente para producción y **`dev`** para desarrollo/pruebas.
2. En la consola SQL de la branch `main` (conectado como `neondb_owner`), ejecutá primero las migraciones desde tu máquina apuntando `DATABASE_URL_MIGRATIONS` a `main`:

   ```bash
   pnpm db:migrate
   ```

3. Creá el usuario de runtime restringido `ghr_app_role` (si todavía no puede iniciar sesión) con una contraseña fuerte única y sin privilegios `BYPASSRLS`:

   ```sql
   -- Reemplazar <STRONG_PASSWORD> por una clave aleatoria de 32+ caracteres
   ALTER ROLE ghr_app_role WITH LOGIN PASSWORD '<STRONG_PASSWORD>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
   ```

   > `DATABASE_URL` (runtime en Vercel) **debe** usar `ghr_app_role` para que `FORCE ROW LEVEL SECURITY` se aplique siempre.
   > `DATABASE_URL_MIGRATIONS` (solo para migraciones manuales/CI) usa `neondb_owner`.

4. Creá la primera cuenta `OWNER` productiva (nunca ejecutar `pnpm db:seed` en producción):

   ```bash
   # Setear BOOTSTRAP_OWNER_EMAIL, BOOTSTRAP_OWNER_NAME y BOOTSTRAP_OWNER_PASSWORD en el entorno
   pnpm db:bootstrap-owner
   ```

5. Activá la **integración oficial de Neon con Vercel** para que cada Pull Request cree automáticamente una branch aislada de preview.

## 2. Almacenamiento privado de adjuntos (Cloudflare R2)

1. Creá un bucket **privado** (sin acceso público ni `r2.dev` habilitado) para adjuntos de reportes (`ghr-attachments-prod`).
2. Opcionalmente, creá un segundo bucket privado para backups diarios (`ghr-backups-prod`).
3. Generá un API Token S3-compatible limitado solo a lectura/escritura sobre cada bucket.

## 3. Despliegue Web y API en Vercel

1. Importá el repositorio `RoyBruna/GHR` en Vercel.
2. Configurá:
   - **Root Directory:** `apps/web`
   - **Node.js Version:** `22.x`
   - **Framework Preset:** `Next.js`
3. Cargá las variables de entorno en **Production** (y sus equivalentes aislados en **Preview**):

| Variable                   | Requerida | Descripción                                                                   |
| -------------------------- | --------- | ----------------------------------------------------------------------------- |
| `NODE_ENV`                 | Sí        | `production`                                                                  |
| `APP_ORIGIN`               | Sí        | URL exacta HTTPS de producción (ej. `https://ghr.tudominio.com`)              |
| `DATABASE_URL`             | Sí        | Pooler Neon de `main` con usuario `ghr_app_role`                              |
| `AUTH_CSRF_SECRET`         | Sí        | `openssl rand -hex 32` (único por entorno)                                    |
| `R2_ENDPOINT`              | Sí (prod) | Endpoint S3 de Cloudflare R2                                                  |
| `R2_BUCKET_NAME`           | Sí (prod) | Bucket privado de adjuntos                                                    |
| `R2_ACCESS_KEY_ID`         | Sí (prod) | Key ID del token R2                                                           |
| `R2_SECRET_ACCESS_KEY`     | Sí (prod) | Secret del token R2                                                           |
| `UPSTASH_REDIS_REST_URL`   | Opcional  | Rate limiting distribuido serverless                                          |
| `UPSTASH_REDIS_REST_TOKEN` | Opcional  | Token REST de Upstash                                                         |
| `RESEND_API_KEY`           | Opcional  | API key de Resend para emails automáticos (invitaciones, reset y solicitudes) |
| `EMAIL_FROM`               | Opcional  | Remitente verificado (ej. `GHR Hotel <notificaciones@tudominio.com>`)         |
| `SENTRY_DSN`               | Opcional  | Telemetría de errores con scrubbing automático de PII                         |
| `LOG_LEVEL`                | Opcional  | `info` (default)                                                              |

## 4. Backups automáticos en GitHub Actions

Configurá los secrets listados en [backup-dr.md](./backup-dr.md) para habilitar `.github/workflows/backup-db.yml`. Luego ejecutalo una vez manualmente desde la pestaña **Actions** y verificá la restauración en una branch temporal de Neon.

## 5. Instalador de escritorio Windows (`.exe` / `.msi`)

1. Generá un par de claves **Ed25519** para el actualizador firmado de Tauri:

   ```bash
   pnpm --filter @ghr/desktop exec tauri signer generate -w ~/.tauri/ghr.key
   ```

2. Copiá la **clave pública** generada en `apps/desktop/src-tauri/tauri.conf.json` (`plugins.updater.pubkey`).
3. Guardá la **clave privada** y su contraseña en GitHub → **Settings → Secrets → Actions**:
   - `TAURI_SIGNING_PRIVATE_KEY`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
4. Creá y subí un tag con prefijo `desktop-v*`:

   ```bash
   git tag desktop-v0.1.0
   git push origin desktop-v0.1.0
   ```

5. El workflow [release-desktop.yml](../.github/workflows/release-desktop.yml) compilará los instaladores **NSIS (`.exe`)** y **`.msi`** en `windows-latest`, escaneará el bundle buscando fugas de secretos y creará un borrador de Release en GitHub.
6. _(Opcional recomendado)_ Para eliminar advertencias de Windows SmartScreen en PCs nuevas, configurá **Azure Trusted Signing** (o un certificado OV/EV) en la sección `bundle.windows` de `tauri.conf.json`.

## 6. Política de migraciones (Expand-and-Contract)

1. Cambios de schema siempre en dos pasos cuando afecten columnas activas: primero agregar columna/tabla compatible (`expand`), desplegar código, y luego retirar lo obsoleto (`contract`).
2. Nunca editar una migración ya aplicada en `main`; crear siempre un nuevo archivo SQL numerado.

## 7. Checklist de verificación post-despliegue

- [ ] `GET /api/v1/health` responde `200` (`status: "ok"`) y sin `x-powered-by`.
- [ ] `GET /api/v1/health?check=db` responde `200` (`db: "ok"`).
- [ ] `GET /register` responde `404` (registro cerrado).
- [ ] Headers presentes: `Strict-Transport-Security`, `Content-Security-Policy` (con nonce y sin `unsafe-eval`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`.
- [ ] Login funcional con el usuario `OWNER` productivo y cierre de sesión correcto.
- [ ] Verificación de `/legal/terms` y `/legal/privacy`.
- [ ] Prueba de subida y lectura de una foto de reporte de prueba (se guarda en R2 y abre con URL firmada temporal).
- [ ] Primer backup cifrado ejecutado y visible en el bucket R2.
