import { expect, test } from '@playwright/test';

test.describe('acceso al CRM', () => {
	test('muestra el formulario de acceso por correo en la raíz', async ({ page }) => {
		await page.goto('/');

		expect(await page.title()).toContain('Iniciar sesión');
		await expect(page.getByRole('heading', { name: 'Introduce tu correo' })).toBeVisible();
		const correo = page.getByPlaceholder('tu@correo.com');
		const enviar = page.getByRole('button', { name: 'Enviar código' });
		await expect(correo).toBeVisible();
		await expect(enviar).toBeEnabled();

		await correo.fill('persona@example.com');
		await expect(enviar).toBeEnabled();
	});

	test('conserva el paso del código al recargar la página', async ({ page }) => {
		await page.route('**/api/auth/email-otp/send-verification-otp', async (route) => {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ success: true })
			});
		});

		await page.goto('/login');
		await expect(page.locator('form[data-hidratado="true"]')).toBeVisible();
		await page.getByPlaceholder('tu@correo.com').fill('persona@example.com');
		await page.getByRole('button', { name: 'Enviar código' }).click();
		await expect(page.getByRole('heading', { name: 'Introduce tu código' })).toBeVisible();

		await page.reload();
		await expect(page.getByRole('heading', { name: 'Introduce tu código' })).toBeVisible();
		await expect(page.locator('.chip-correo')).toContainText('persona@example.com');
	});

	test('redirige la pantalla principal al login sin sesión', async ({ page }) => {
		await page.goto('/principal');
		await expect(page).toHaveURL(/\/login$/);
		await expect(page.getByRole('heading', { name: 'Introduce tu correo' })).toBeVisible();
	});
});
