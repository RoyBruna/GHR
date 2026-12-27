# GHR — Sistema Integral de Gestión Hotelera

Plataforma operativa integral para hoteles medianos (40–80 habitaciones, plantilla de 25–60 empleados, operación 24/7 con turnos rotativos). Construida en monorepo con TypeScript estricto, arquitectura por capas, aislamiento en base de datos (`FORCE ROW LEVEL SECURITY`) y aplicación nativa de recepción para Windows (Tauri v2).

## Módulos Funcionales

- **Autenticación y control de acceso (RBAC):** Registro cerrado por defecto (invitaciones de un solo uso emitidas por `OWNER`), login propio con Argon2id, sesiones opacas en PostgreSQL, expiración dual (inactividad y absoluta), bloqueo temporal tras intentos fallidos, protección CSRF con HMAC y elevación de privilegios (_step-up_).
- **Roster y turnos 24/7:** Calendario semanal y mensual por empleado y área, soporte correcto de turnos nocturnos (`22:00–06:00`) y zonas horarias/DST, detección automática de conflictos (solapamientos, descanso mínimo, horas semanales, días consecutivos e indisponibilidades), historial inmutable de cambios y exportación CSV/PDF.
- **Solicitudes y notificaciones:** Intercambios y coberturas de turno con aplicación atómica e idempotente sobre el roster, licencias y fechas importantes, comentario obligatorio en rechazos y notificaciones in-app (con soporte opcional de email transaccional vía Resend).
- **Reportes de fin de turno:** Checklists configurables por área con snapshot inmutable al enviar, seguimiento de incidencias, evidencia fotográfica sanitizada (`sharp` + almacenamiento privado R2 con URLs firmadas temporales) y enmiendas auditadas.
- **Huéspedes, habitaciones y ocupación:** Catálogo de habitaciones, reservas protegidas contra overbooking (`EXCLUDE USING gist`), check-in/check-out transaccional, registro inmutable de pagos (sin almacenar PAN ni CVV), anonimización auditada de datos personales y tablero de ocupación e ingresos por medio de pago.
- **Caja y arqueo por turno:** Apertura única de caja, registro append-only de ingresos menores, egresos de caja chica y retiros a caja fuerte, cálculo en vivo del efectivo esperado y cierre inmutable con justificación obligatoria y alerta automática ante sobrantes o faltantes.
- **Housekeeping por habitación:** Estado de limpieza independiente de la ocupación (`DIRTY`, `CLEANING`, `CLEAN`, `INSPECTED`, `OUT_OF_ORDER`), creación automática de tarea y notificación al completar un check-out, y bloqueo de check-in en habitaciones sucias o fuera de servicio.
- **Dashboards, reportería y auditoría:** Tableros ejecutivos por rol, exportaciones CSV/PDF (huéspedes del día, ocupación histórica y horas trabajadas con desglose nocturno) protegidas contra _formula injection_, y visor de auditoría inmutable (`audit_log`).
- **GHR Recepción (Windows Desktop):** Aplicación nativa Tauri v2 (Rust + React/WebView2) con vista "Hoy" de recepción, bloqueo rápido (`Ctrl+L`) y por inactividad para terminales compartidas, credenciales almacenadas en Windows Credential Manager, logs rotativos y actualizaciones firmadas (Ed25519).

## Arquitectura del Monorepo

```mermaid
flowchart LR
  Web["apps/web (Next.js 15)"] --> API["API REST /api/v1/*"]
  Desktop["apps/desktop (Tauri v2: Rust + React)"] -->|HTTPS + Bearer| API
  API --> Core["packages/core (Casos de uso + Seguridad)"]
  Core --> DB["packages/db (Drizzle + FORCE RLS)"]
  DB --> Neon[("Neon PostgreSQL")]
  Core --> R2[("Cloudflare R2 (Privado)")]
  Web --> Shared["packages/shared (Dominio + Zod)"]
  Desktop --> Shared
  Web --> UI["packages/ui (Design System sobrio)"]
  Desktop --> UI
```

- `apps/web`: Next.js 15 App Router (interfaz operativa/administrativa y API REST `/api/v1/*`).
- `apps/desktop`: Aplicación de escritorio Windows **GHR Recepción** (Tauri v2: shell Rust + Windows Credential Manager + React/Vite/Tailwind), con instaladores NSIS `.exe` y `.msi`.
- `packages/shared`: Dominio puro (RBAC, roster/conflictos, turnos nocturnos, caja, housekeeping, analítica, política de contraseñas, UUIDv7, fechas/TZ), schemas Zod y design tokens.
- `packages/db`: Schema Drizzle ORM, migraciones SQL versionadas (`0000`–`0005` con `FORCE RLS`, `EXCLUDE USING gist` y triggers de inmutabilidad), repositorios y scripts.
- `packages/core`: Capa de aplicación (casos de uso, cache en memoria con `WeakMap`, rate limiting, sanitización de imágenes con `sharp`, almacenamiento privado R2/local, email transaccional opcional con Resend, telemetría opcional con scrubbing de PII, logging estructurado Pino y auditoría).
- `packages/ui`: Design system sobrio (WCAG AA, radios `<= 4px`, bordes `1px`, `tabular-nums`).
- `packages/config`: Configuraciones compartidas de TypeScript.

## Seguridad y Resiliencia

- Registro cerrado (`/register` devuelve `404`; alta exclusivamente por invitación de `OWNER`).
- Cookies `HttpOnly`/`Secure`/`SameSite=Strict` + validación estricta de `Origin` y token `X-CSRF-Token` HMAC en web.
- Bearer + rotación de refresh tokens con detección de reutilización y Windows Credential Manager en escritorio.
- Headers estrictos: CSP basada en nonce (`'strict-dynamic'` en producción), HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` y `Cache-Control: no-store` en `/api/v1/*`.
- Defensa en profundidad en PostgreSQL: `FORCE ROW LEVEL SECURITY` bajo rol `ghr_app_role`, `audit_log` y movimientos de caja/pagos estrictamente _append-only_.
- Respaldo automatizado en dos capas: Neon PITR + dump diario cifrado (`AES-256`) hacia Cloudflare R2 ([backup-dr.md](./docs/backup-dr.md)).

## Requisitos Previos

- **Node.js >= 22.0.0** (WebSocket nativo requerido para el pool de Neon en Next.js)
- **pnpm 10.6.5** (`corepack enable` o `corepack pnpm`)
- **PostgreSQL 16+** (recomendado: Neon con branches por entorno)
- **Rust stable + MSVC** únicamente si se compila el instalador nativo `.exe`/`.msi` en local (el pipeline `.github/workflows/release-desktop.yml` lo compila automáticamente en `windows-latest`).

## Puesta en Marcha Local

```bash
cp .env.example .env.local
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Para entornos productivos sin datos demo:

```bash
pnpm db:migrate
pnpm db:bootstrap-owner
```

## Scripts Principales

- `pnpm dev`: inicia entornos de desarrollo vía Turborepo.
- `pnpm build`: compila todos los paquetes, `apps/web` y el frontend de `apps/desktop`.
- `pnpm lint`: ejecuta ESLint 9 (`strictTypeChecked` + `jsx-a11y`).
- `pnpm typecheck`: verificación estricta de tipos en todo el monorepo.
- `pnpm test:unit`: pruebas unitarias de dominio, seguridad, headers, email y telemetría (**62 tests**).
- `pnpm test:integration`: pruebas de integración contra PostgreSQL real (`PGlite` con `FORCE RLS`, inmutabilidad, auth, RBAC, caja, housekeeping y email — **8 suites, 26 tests**).
- `pnpm test:e2e`: suite E2E y auditoría WCAG AA (`@playwright/test` + `@axe-core/playwright`) sobre las rutas públicas y autenticadas.
- `pnpm format:check`: validación de formato con Prettier.
- `pnpm --filter @ghr/desktop dev:web`: ejecuta el frontend de escritorio en el navegador para pruebas rápidas.

## Documentación Técnica

- [Guía de despliegue a producción](./docs/deployment.md)
- [Backups y Recuperación ante Desastres (DR)](./docs/backup-dr.md)
- Decisiones de Arquitectura (ADRs):
  - [ADR 0001 — Drizzle ORM y migraciones SQL](./docs/adr/0001-orm-drizzle.md)
  - [ADR 0002 — Desktop con Tauri v2 (Rust + React/WebView2)](./docs/adr/0002-desktop-tauri-v2.md)
  - [ADR 0003 — Autenticación propia con sesiones opacas y CSRF](./docs/adr/0003-custom-auth-sessions.md)
  - [ADR 0004 — Neon PostgreSQL Serverless y FORCE RLS](./docs/adr/0004-neon-postgres-rls.md)
  - [ADR 0005 — Adjuntos privados con sharp y R2](./docs/adr/0005-private-attachments-r2.md)
