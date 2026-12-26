# ADR 0002 — Aplicación de escritorio con Tauri v2 (Rust + React/WebView2)

- **Estado:** Aceptado
- **Fecha:** 2026-12

## Contexto

La recepción del hotel necesita un instalador nativo para Windows (`.exe` / `.msi`) conectado a la misma API `/api/v1/*` de GHR, con almacenamiento seguro de credenciales, logs rotativos locales, pantalla de bloqueo por inactividad (`Ctrl+L`) y actualización firmada, sin exponer nunca credenciales de Neon en el cliente.

## Decisión

Construir `apps/desktop` con **Tauri v2**: capa de sistema/seguridad/red en **Rust** (`keyring` hacia Windows Credential Manager, `reqwest` + `rustls`, `zeroize`, logs rotativos, updater Ed25519) e interfaz en **React 19 + TypeScript + Tailwind** ejecutándose sobre **WebView2** de Windows.

## Alternativas evaluadas

- **Electron:** Instalador de > 120 MB, mayor consumo de RAM y empaquetado de una instancia completa de Chromium.
- **Reescribir la UI completa en Rust puro (egui / iced / Dioxus / Leptos):** Descartado. El cuello de botella operativo en un hotel de 40–80 habitaciones es la latencia de red hacia la API/DB (50–200 ms), no el renderizado de React (< 2 ms). Reescribir la UI en Rust duplicaría lógica de negocio, rompería la reutilización de `@ghr/shared` (schemas Zod y dominio) y `@ghr/ui` (componentes WCAG AA), y aumentaría drásticamente la probabilidad de bugs y el costo de mantenimiento.

## Consecuencias

- **Positivas:** Instaladores livianos (NSIS `.exe` y `.msi`), bajo consumo de memoria, tokens únicamente en Windows Credential Manager y reutilización total de validaciones y design system entre web y escritorio.
- **Negativas:** La compilación nativa de Windows requiere MSVC/Rust (resuelto automáticamente vía `.github/workflows/release-desktop.yml` en `windows-latest`).
