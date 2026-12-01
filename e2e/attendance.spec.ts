import { expect, test } from '@playwright/test';

test.describe('Attendance Concurrency & Holiday Flows (AT-02, AT-03)', () => {
  test('daily attendance route enforces authentication before rendering grid', async ({
    browser,
  }) => {
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    await pageA.goto('/attendance/daily');
    await pageB.goto('/attendance/daily');

    await expect(pageA).toHaveURL(/\/login$/);
    await expect(pageB).toHaveURL(/\/login$/);

    await contextA.close();
    await contextB.close();
  });
});
