# ADR 0001 — Drizzle ORM y migraciones SQL versionadas

- **Estado:** Aceptado
- **Fecha:** 2026-12

## Contexto

GHR requiere un ORM con tipado estricto en TypeScript compatible con funciones serverless (Vercel) y PostgreSQL (Neon), capaz de aprovechar capacidades nativas críticas de integridad: `EXCLUDE USING gist` para evitar overbooking de habitaciones, `FORCE ROW LEVEL SECURITY` con `ghr_app_role`, triggers de inmutabilidad en `audit_log`, `shift_reports` y `reservation_payments`, y constraints `CHECK`.

## Decisión

Usar **Drizzle ORM** con **migraciones SQL versionadas explícitas** (`packages/db/migrations/0000`–`0004`).

## Alternativas evaluadas

- **Prisma ORM:** Excelente DX para CRUD estándar, pero agrega un motor binario/runtime más pesado en serverless y requiere SQL manual separado para políticas RLS, triggers y exclusiones GiST.
- **Kysely:** Muy bueno en SQL tipado, aunque menos ergonómico para mantener un schema centralizado y generar migraciones incrementales.

## Consecuencias

- **Positivas:** Bundle liviano y arranques fríos rápidos en Vercel; control total sobre RLS, triggers, índices GiST y `pg_roles`; cero discrepancia entre schema TypeScript y migraciones SQL.
- **Negativas:** Las políticas RLS y triggers deben mantenerse en los archivos SQL de migración y verificarse con pruebas de integración contra PostgreSQL real (`PGlite`).
