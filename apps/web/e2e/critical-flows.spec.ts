import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const OWNER_EMAIL = process.env.E2E_OWNER_EMAIL ?? 'owner@ghr.local';
const OWNER_PASSWORD = process.env.E2E_OWNER_PASSWORD ?? process.env.SEED_DEMO_PASSWORD ?? '';

async function assertNoSeriousA11yViolations(page: Page, routeLabel: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const blocking = results.violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
  const summary = blocking
    .map(
      (violation) =>
        `[${violation.impact ?? 'unknown'}] ${violation.id}: ${violation.help} (${violation.nodes.length} nodes)`,
    )
    .join('\n');
  expect(blocking, `WCAG AA violations on ${routeLabel}:\n${summary}`).toEqual([]);
}

async function loginAsOwner(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel(/Correo electrónico/i).fill(OWNER_EMAIL);
  await page.getByLabel(/Contraseña/i).fill(OWNER_PASSWORD);
  await page.getByRole('button', { name: /Ingresar al sistema/i }).click();
  await page.waitForURL('**/dashboard');
}

test.describe('GHR Critical Flows, Security Headers & WCAG AA', () => {
  test('enforces baseline security headers, health probes, closed registration, and sober legal pages', async ({
    page,
    request,
  }) => {
    const healthRes = await request.get('/api/v1/health');
    expect(healthRes.status()).toBe(200);
    expect(healthRes.headers()['cache-control']).toBe('no-store');
    expect(healthRes.headers()['x-content-type-options']).toBe('nosniff');
    expect(healthRes.headers()['x-frame-options']).toBe('DENY');
    expect(healthRes.headers()['x-powered-by']).toBeUndefined();
    const healthJson = (await healthRes.json()) as { status: string; service: string };
    expect(healthJson.status).toBe('ok');
    expect(healthJson.service).toBe('ghr-web');

    const dbHealthRes = await request.get('/api/v1/health?check=db');
    expect(dbHealthRes.status()).toBe(200);
    const dbHealthJson = (await dbHealthRes.json()) as { status: string; db: string };
    expect(dbHealthJson.status).toBe('ok');
    expect(dbHealthJson.db).toBe('ok');

    const unauthSummaryRes = await request.get('/api/v1/dashboard/summary');
    expect(unauthSummaryRes.status()).toBe(401);

    const registerRes = await request.get('/register');
    expect(registerRes.status()).toBe(404);

    await page.goto('/login');
    await expect(page.getByRole('heading', { name: /Sistema de Gestión Hotelera/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Términos de uso/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Privacidad/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Registrarse|Crear cuenta/i })).toHaveCount(0);
    await assertNoSeriousA11yViolations(page, '/login');

    await page.goto('/legal/terms');
    await expect(page.getByRole('heading', { name: /Términos de Uso Interno/i })).toBeVisible();
    await assertNoSeriousA11yViolations(page, '/legal/terms');

    await page.goto('/legal/privacy');
    await expect(
      page.getByRole('heading', { name: /Política de Privacidad y Protección de Datos/i }),
    ).toBeVisible();
    await assertNoSeriousA11yViolations(page, '/legal/privacy');
  });

  test('rejects invalid credentials generically, authenticates OWNER, sweeps all modules for a11y, and logs out cleanly', async ({
    page,
  }) => {
    test.skip(
      OWNER_PASSWORD.length === 0,
      'Set E2E_OWNER_PASSWORD or SEED_DEMO_PASSWORD to run authenticated E2E flows.',
    );

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto('/login');
    await page.getByLabel(/Correo electrónico/i).fill('no-existe@ghr.local');
    await page.getByLabel(/Contraseña/i).fill('WrongPass123!@#');
    await page.getByRole('button', { name: /Ingresar al sistema/i }).click();
    await expect(page.getByRole('alert')).toBeVisible();

    await loginAsOwner(page);
    await expect(page.getByText(/Roy Bruna/i).first()).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard$/);

    const routes: { path: string; heading: RegExp }[] = [
      { path: '/dashboard', heading: /Panel principal|Resumen|Dashboard/i },
      { path: '/roster', heading: /Roster|Turnos/i },
      { path: '/requests', heading: /Solicitudes/i },
      { path: '/reports', heading: /Reportes de fin de turno|Reportes de turno/i },
      { path: '/guests', heading: /Huéspedes y ocupación/i },
      { path: '/cash', heading: /Caja y arqueo por turno/i },
      { path: '/housekeeping', heading: /Housekeeping por habitación/i },
      { path: '/audit', heading: /Auditoría/i },
      { path: '/settings', heading: /Configuración/i },
      { path: '/profile', heading: /Mi perfil/i },
    ];

    for (const route of routes) {
      await page.goto(route.path);
      await expect(page.getByRole('heading', { name: route.heading }).first()).toBeVisible();
      await assertNoSeriousA11yViolations(page, route.path);
    }

    await page.goto('/roster');
    await expect(page.getByRole('link', { name: /Exportar CSV/i }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Exportar PDF/i }).first()).toBeVisible();

    await page.goto('/guests');
    const roomsTab = page.getByRole('button', { name: /Habitaciones/i }).first();
    if (await roomsTab.isVisible()) {
      await roomsTab.click();
    }

    await page.goto('/audit');
    await expect(page.getByRole('cell', { name: /LOGIN_SUCCESS/i }).first()).toBeVisible();

    await page.getByRole('button', { name: /Cerrar sesión/i }).click();
    await page.waitForURL('**/login');

    await page.goto('/dashboard');
    await page.waitForURL('**/login');

    expect(pageErrors).toEqual([]);
  });
});
