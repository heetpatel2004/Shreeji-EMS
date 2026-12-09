import { expect, test } from '@playwright/test';

test.describe('Authentication & Access Boundaries (AT-01)', () => {
  test('unauthenticated visitor is redirected to /login with no public signup', async ({
    page,
  }) => {
    await page.goto('/users');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Sign in to Shreeji EMS' })).toBeVisible();
    await expect(page.getByText(/sign up/i)).toHaveCount(0);
  });

  test('login form validates required inputs cleanly', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('User ID is required.')).toBeVisible();
    await expect(page.getByText('Password is required.')).toBeVisible();
  });
});
