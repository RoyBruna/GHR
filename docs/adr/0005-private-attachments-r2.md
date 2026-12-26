# ADR 0005 — Adjuntos privados de reportes con sanitización y URLs firmadas

- **Estado:** Aceptado
- **Fecha:** 2026-12

## Contexto

Los reportes de fin de turno admiten adjuntar fotografías (por ejemplo, daños en habitaciones). Permitir subidas públicas o confiar en la extensión/MIME declarado por el cliente expone el sistema a XSS almacenado, payloads políglotas, fuga de metadatos GPS/EXIF y acceso no autorizado a evidencias internas.

## Decisión

Procesar toda imagen en el servidor antes de almacenarla:

1. Validación estricta de tamaño máximo y **magic bytes** reales (solo JPEG, PNG, WebP).
2. Re-codificación completa mediante **`sharp`**, eliminando metadatos EXIF/GPS y cualquier payload oculto.
3. Almacenamiento en **bucket privado** de Cloudflare R2 (con fallback local gitignored firmado por HMAC para desarrollo).
4. Entrega exclusiva mediante **URLs firmadas temporales** o endpoint autenticado autorizado por rol/propiedad del reporte.

## Alternativas evaluadas

- **Bucket público con nombres aleatorios:** Riesgo de exposición permanente si un enlace se comparte o filtra.
- **Guardar binarios (`bytea`) dentro de PostgreSQL:** Infla el tamaño de la base de datos y ralentiza backups y `pg_dump`.

## Consecuencias

- **Positivas:** Cero riesgo de ejecución en origen, privacidad de metadatos de dispositivos de empleados y backups de base de datos livianos.
- **Negativas:** Requiere configurar credenciales de Cloudflare R2 en producción y mantener la librería nativa `sharp` empaquetada como externa en Next.js (`serverExternalPackages`).
