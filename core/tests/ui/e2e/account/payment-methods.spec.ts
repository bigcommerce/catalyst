import { expect, Page, test } from '~/tests/fixtures';
import { getTranslations } from '~/tests/lib/i18n';

// The payment methods page only exists on stores where at least one payment method lets customers
// save their details. On other stores the sidebar link is hidden and the page returns a 404, so
// each test first checks which kind of store it is running against.
async function isPaymentMethodsEnabled(page: Page) {
  const t = await getTranslations('Account.Layout');

  // The sidebar streams in, so wait for it before deciding the link is missing.
  await expect(page.getByRole('link', { name: t('orders') })).toBeVisible();

  return page.getByRole('link', { name: t('paymentMethods') }).isVisible();
}

test('Payment methods link in the account menu opens the payment methods page', async ({
  page,
  customer,
}) => {
  const t = await getTranslations('Account');

  await customer.login();

  test.skip(
    !(await isPaymentMethodsEnabled(page)),
    'No payment method on this store lets customers save their details.',
  );

  await page.getByRole('link', { name: t('Layout.paymentMethods') }).click();

  await expect(page).toHaveURL('/account/payment-methods/');
  await expect(
    page.getByRole('heading', { name: t('PaymentMethods.title'), exact: true }),
  ).toBeVisible();
  await expect(page).toHaveTitle(new RegExp(t('PaymentMethods.title')));
});

test('Payment methods page lists the saved payment methods, or an empty state when there are none', async ({
  page,
  customer,
}) => {
  const t = await getTranslations('Account');

  await customer.login();

  test.skip(
    !(await isPaymentMethodsEnabled(page)),
    'No payment method on this store lets customers save their details.',
  );

  await page.goto('/account/payment-methods/');

  // Tests can't save a payment method, so a customer created for the run sees the empty state.
  // A reused test customer may already have saved methods.
  const emptyState = page.getByText(t('PaymentMethods.EmptyState.title'));
  const savedPaymentMethods = page.locator('[data-payment-method-type]');

  await expect(emptyState.or(savedPaymentMethods.first())).toBeVisible();
});

test('Payment methods page is not found when the store does not let customers save payment methods', async ({
  page,
  customer,
}) => {
  await customer.login();

  test.skip(
    await isPaymentMethodsEnabled(page),
    'A payment method on this store lets customers save their details.',
  );

  const response = await page.goto('/account/payment-methods/');

  expect(response?.status()).toBe(404);
});
