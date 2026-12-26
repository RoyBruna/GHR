# ADR 0003 — Autenticación propia con sesiones opacas, Argon2id y CSRF

- **Estado:** Aceptado
- **Fecha:** 2026-12

## Contexto

El sistema prohíbe explícitamente proveedores externos de login (Google OAuth, etc.) y auto-registro público. Requiere control fino de expiración absoluta e inactividad, bloqueo temporal por intentos fallidos, elevación de privilegios (step-up) con rotación de sesión y soporte simultáneo para navegador web y aplicación de escritorio.

## Decisión

Implementar autenticación propia:

- Hash de contraseñas con **Argon2id** (`@node-rs/argon2`).
- Sesiones opacas almacenadas en PostgreSQL (solo hash SHA-256 en DB), con doble expiración (inactividad + absoluta) y revocación inmediata.
- **Web:** Cookies `HttpOnly`, `Secure` (en HTTPS), `SameSite=Strict` + validación estricta de `Origin` y token `X-CSRF-Token` firmado con HMAC-SHA256 (`AUTH_CSRF_SECRET`).
- **Desktop:** Token Bearer + rotación obligatoria de refresh token con detección de reutilización (revoca la familia de sesión si un refresh token antiguo es reenviado).
- Respuestas genéricas de error y rate limiting por IP y por cuenta para impedir enumeración de usuarios.

## Alternativas evaluadas

- **JWT stateless sin estado en DB:** Dificulta la revocación instantánea al desactivar un empleado o detectar robo/reutilización de tokens.
- **Proveedores externos (Clerk/Auth0/OAuth):** Incumple el requisito de independencia y registro cerrado propio.

## Consecuencias

- **Positivas:** Control total sobre el ciclo de vida de la sesión, cero dependencia de terceros y auditoría directa en `audit_log`.
- **Negativas:** Requiere una consulta liviana de sesión por request (optimizada con `React.cache()` por render y `set_config` agrupado en 1 RTT).
