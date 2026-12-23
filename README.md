# GHR — Sistema Integral de Gestión Hotelera

Plataforma operativa para hoteles medianos (40–80 habitaciones, operación 24/7 con turnos rotativos).

## Arquitectura del Monorepo

- `apps/web`: Next.js 15 App Router (UI administrativa/operativa y API REST `/api/v1/*`)
- `apps/desktop`: _(Fase 7)_ Ejecutable Windows `.exe` (Tauri v2) conectado por HTTPS a la API
- `packages/shared`: Dominio puro (RBAC, política de contraseñas, UUIDv7, fechas/TZ), schemas Zod y design tokens
- `packages/db`: Schema Drizzle ORM, migraciones SQL versionadas (incluyendo RLS e inmutabilidad de `audit_log`), repositorios y scripts
- `packages/core`: Capa de aplicación (casos de uso de auth, usuarios, configuración, seguridad, rate limiting, logging Pino y auditoría)
- `packages/ui`: Design system sobrio (WCAG AA, radios ≤ 4px, tablas densas)
- `packages/config`: Configuraciones compartidas de TypeScript

## Requisitos Previos

- Node.js >= 20.11
- `pnpm` 10.6.5 (`corepack enable` o `corepack pnpm`)
- Base de datos PostgreSQL 16+ (recomendado: Neon con branches por entorno)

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

- `pnpm dev`: inicia entornos de desarrollo vía Turborepo
- `pnpm build`: compila todos los paquetes y `apps/web`
- `pnpm lint`: ejecuta ESLint 9 (strictTypeChecked + jsx-a11y)
- `pnpm typecheck`: verificación estricta de tipos en todo el monorepo
- `pnpm test:unit`: pruebas unitarias de dominio y seguridad
- `pnpm test:integration`: pruebas de integración contra PostgreSQL real (RLS, inmutabilidad, auth, RBAC, OCC)
- `pnpm format:check`: validación de formato con Prettier
