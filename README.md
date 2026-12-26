# GHR — Sistema Integral de Gestión Hotelera

Plataforma operativa para hoteles medianos (40–80 habitaciones, plantilla de 25–60 empleados, operación 24/7 con turnos rotativos). Construida en monorepo con TypeScript estricto, arquitectura por capas, aislamiento en base de datos (`FORCE RLS`) y aplicación nativa de recepción para Windows (Tauri v2).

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
- `apps/desktop`: Aplicación de escritorio Windows **GHR Recepción** (Tauri v2: shell Rust + Keychain/Credential Manager + React/Vite/Tailwind), con instaladores NSIS `.exe` y `.msi`.
- `packages/shared`: Dominio puro (RBAC, roster/conflictos, turnos nocturnos, analítica, política de contraseñas, UUIDv7, fechas/TZ), schemas Zod y design tokens.
- `packages/db`: Schema Drizzle ORM, migraciones SQL versionadas (`0000`–`0005` con `FORCE RLS`, `EXCLUDE USING gist` y triggers de inmutabilidad), repositorios y scripts.
- `packages/core`: Casos de uso, cache en memoria de lecturas calientes (`WeakMap`), rate limiting, sanitización de imágenes (`sharp`), almacenamiento privado R2/local, telemetría opcional con scrubbing de PII, logging estructurado Pino y auditoría.
- `packages/ui`: Design system sobrio (WCAG AA, radios `<= 4px`, bordes `1px`, `tabular-nums`).
- `packages/config`: Configuraciones compartidas de TypeScript.

## Estado de Implementación (v1)

- **Fase 1:** Monorepo, schema base + `FORCE RLS`, auth propia (Argon2id + sesiones + CSRF + lockout + step-up), RBAC y gestión de usuarios/configuración.
- **Fase 2:** Módulo de Roster (turnos nocturnos `22:00–06:00`, motor de conflictos, historial inmutable y exportación CSV/PDF).
- **Fase 3:** Solicitudes de cambio de turno / fechas importantes, aprobaciones atómicas idempotentes y notificaciones in-app.
- **Fase 4:** Reportes de fin de turno con checklists por área, adjuntos sanitizados en almacenamiento privado y enmiendas auditadas.
- **Fase 5:** Habitaciones, huéspedes, reservas (anti-overbooking GiST), pagos inmutables, anonimización PII y dashboard de ocupación.
- **Fase 6:** Dashboards consolidados (`OWNER`/`MANAGER` y `EMPLOYEE`), visor de auditoría y exportaciones operativas CSV/PDF.
- **Fase 7:** Aplicación de escritorio Windows Tauri v2 (vista Recepción "Hoy", bloqueo `Ctrl+L` e inactividad, Credenciales en Windows Credential Manager, workflow NSIS/MSI).
- **Fase 8:** Hardening de seguridad, telemetría opcional con scrubbing de PII, probe de salud `?check=db`, páginas legales (`/legal/terms`, `/legal/privacy`), suite E2E + WCAG AA (Playwright + Axe), backup diario cifrado y documentación de producción/ADRs.
- **Fase 9:** Extensiones operativas — **9A Arqueo y cierre de caja por turno** (inmutable, detección de sobrantes/faltantes y alertas), **9B Housekeeping por habitación** (limpieza automática al check-out y bloqueo de check-in en habitaciones sucias/fuera de servicio) y **9C Email transaccional** opcional con Resend y log de envíos sin exponer tokens.

## Requisitos Previos

- **Node.js >= 22.0.0** (WebSocket nativo requerido para el pool de Neon en Next.js)
- **pnpm 10.6.5** (`corepack enable` o `corepack pnpm`)
- **PostgreSQL 16+** (recomendado: Neon con branches por entorno)
- **Rust stable + MSVC** únicamente si se desea compilar el binario nativo `.exe`/`.msi` de forma local (normalmente compilado en CI vía GitHub Actions).

## Puesta en Marcha Local

```bash
cp .env.example .env.local
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Para entornos productivos o limpios sin datos demo:

```bash
pnpm db:migrate
pnpm db:bootstrap-owner
```

## Scripts Principales

- `pnpm dev`: inicia entornos de desarrollo vía Turborepo.
- `pnpm build`: compila todos los paquetes, `apps/web` y frontend de `apps/desktop`.
- `pnpm lint`: ejecuta ESLint 9 (`strictTypeChecked` + `jsx-a11y`).
- `pnpm typecheck`: verificación estricta de tipos en todo el monorepo.
- `pnpm test:unit`: pruebas unitarias de dominio, seguridad, headers y telemetría.
- `pnpm test:integration`: pruebas de integración contra PostgreSQL real (`PGlite` con RLS, inmutabilidad, auth, RBAC, OCC).
- `pnpm test:e2e`: suite E2E + auditoría WCAG AA (`@playwright/test` + `@axe-core/playwright`) contra la web en ejecución.
- `pnpm format:check`: validación de formato con Prettier.
- `pnpm --filter @ghr/desktop dev:web`: ejecuta el frontend de escritorio en el navegador para pruebas rápidas.

## Seguridad Destacada

- Registro cerrado por defecto (`/register` devuelve `404`; solo invitaciones emitidas por `OWNER`).
- Cookies `HttpOnly`/`Secure`/`SameSite=Strict` + validación de `Origin` y token `X-CSRF-Token` HMAC en web.
- Bearer + rotación de refresh tokens con detección de reutilización y Windows Credential Manager en escritorio.
- Headers estrictos: CSP basada en nonce (`'strict-dynamic'` en producción), HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store` en `/api/v1/*`.
- `audit_log` inmutable y `FORCE ROW LEVEL SECURITY` en base de datos bajo rol `ghr_app_role`.

## Documentación Técnica

- [Guía de despliegue a producción](./docs/deployment.md)
- [Backups y Recuperación ante Desastres (DR)](./docs/backup-dr.md)
- Decisiones de Arquitectura (ADRs):
  - [ADR 0001 — Drizzle ORM y migraciones SQL](./docs/adr/0001-orm-drizzle.md)
  - [ADR 0002 — Desktop con Tauri v2 (Rust + React/WebView2)](./docs/adr/0002-desktop-tauri-v2.md)
  - [ADR 0003 — Autenticación propia con sesiones opacas y CSRF](./docs/adr/0003-custom-auth-sessions.md)
  - [ADR 0004 — Neon PostgreSQL Serverless y FORCE RLS](./docs/adr/0004-neon-postgres-rls.md)
  - [ADR 0005 — Adjuntos privados con sharp y R2](./docs/adr/0005-private-attachments-r2.md)
