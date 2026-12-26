# ADR 0004 — Neon PostgreSQL Serverless con branching y FORCE RLS

- **Estado:** Aceptado
- **Fecha:** 2026-12

## Contexto

La plataforma opera con despliegues serverless en Vercel, entornos de `dev` / preview por PR / `main` producción y requisitos estrictos de mínimo privilegio en consultas SQL (evitando fugas entre empleados, áreas y roles incluso ante un bug en un caso de uso).

## Decisión

Adoptar **Neon PostgreSQL serverless** con:

- **Branching nativo** para separar `main` (producción), `dev` (desarrollo) y ramas efímeras de preview/DR.
- **Pool sobre WebSocket nativo de Node 22+** (`@neondatabase/serverless`) para compatibilidad estable con Next.js.
- **`FORCE ROW LEVEL SECURITY`** en tablas operativas y de auditoría, operando en runtime bajo el rol no propietario `ghr_app_role` (`NOBYPASSRLS`) y aplicando variables de sesión por transacción (`app.user_id`, `app.user_role`, `app.area_ids`, `app.is_front_desk`, `app.bypass_rls`) en un único round-trip `SELECT set_config(...)`.

## Alternativas evaluadas

- **PostgreSQL dedicado autogestionado:** Mayor costo fijo y mantenimiento operativo (parches, backups PITR, ramas de preview manuales).
- **Solo filtros en la capa de aplicación sin RLS:** Sin defensa en profundidad si un query olvida filtrar por `user_id` o área.

## Consecuencias

- **Positivas:** Aislamiento verificado a nivel motor de base de datos, entornos de preview aislados por PR y escalado automático sin gestionar servidores.
- **Negativas:** Las migraciones y scripts administrativos usan `DATABASE_URL_MIGRATIONS` (propietario), mientras el runtime web usa obligatoriamente `DATABASE_URL` con `ghr_app_role`.
