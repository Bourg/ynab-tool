import { expect, test } from './fixtures';
import { putStandardPlan } from './support/plans';

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('pages arrive styled from the server', async ({ page }) => {
    await page.goto('/login');

    // Global CSS: the steel page and the self-hosted font
    await expect(page.locator('body')).toHaveCSS(
      'background-color',
      'rgb(226, 230, 228)',
    );
    await expect(page.locator('body')).toHaveCSS(
      'font-family',
      /^"Archivo Variable"/,
    );
    // CSS Modules: the form's paper surface
    await expect(page.locator('form')).toHaveCSS(
      'background-color',
      'rgb(248, 249, 248)',
    );
  });
});

test.describe('filing', () => {
  test.beforeEach(async ({ ynab, openPlan }) => {
    const { plan } = await putStandardPlan(ynab);
    await openPlan(plan);
  });

  test('works from the keyboard', async ({ page }) => {
    const checking = page.getByRole('button', {
      name: 'Checking',
      exact: true,
    });
    // Tab in from the control before it, so the browser treats this as
    // keyboard focus (:focus-visible)
    await page.getByRole('button', { name: 'Reload plan' }).focus();
    await page.keyboard.press('Tab');
    await expect(checking).toBeFocused();
    await expect(checking).toHaveCSS('outline-style', 'solid');

    await page.keyboard.press('Enter');
    await expect(page.getByText('1 of 3 filed')).toBeVisible();
  });

  /** Clicks a slot and counts the animations running right after. */
  const animationsAfterFiling = (page: import('@playwright/test').Page) =>
    page.evaluate(() => {
      const slot = [...document.querySelectorAll('button')].find(
        (b) => b.getAttribute('aria-label') === 'Savings',
      );
      slot!.click();
      return document.getAnimations().length;
    });

  test('moves the envelope into its slot', async ({ page }) => {
    expect(await animationsAfterFiling(page)).toBe(1);
    await expect(page.getByText('1 of 3 filed')).toBeVisible();
  });

  test.describe('with reduced motion', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' } });

    test("doesn't animate", async ({ page }) => {
      expect(await animationsAfterFiling(page)).toBe(0);
      await expect(page.getByText('1 of 3 filed')).toBeVisible();
    });
  });
});
