import { expect, test } from '~/tests/fixtures';
import { getTranslations } from '~/tests/lib/i18n';

// These tests need a customer who already has a saved payment method. Tests can't save one
// without the add payment method flow, so a customer created for the run has none and the tests
// skip. They never delete a payment method or change the default: a reused test customer's saved
// payment methods are left as they were.
test('Deleting a saved payment method asks for confirmation first', async ({ page, customer }) => {
  const t = await getTranslations('Account.PaymentMethods');

  await customer.login();

  const response = await page.goto('/account/payment-methods/');

  test.skip(
    response?.status() === 404,
    'No payment method on this store lets customers save their details.',
  );

  const savedPaymentMethods = page.locator('[data-payment-method-type]');

  await expect(page.getByText(t('EmptyState.title')).or(savedPaymentMethods.first())).toBeVisible();

  const deleteButton = savedPaymentMethods.first().getByRole('button', { name: t('delete') });

  test.skip(
    !(await deleteButton.isVisible()),
    'This customer has no saved payment method that can be deleted.',
  );

  const count = await savedPaymentMethods.count();

  await deleteButton.click();

  const dialog = page.getByRole('dialog');

  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: t('DeleteModal.confirm') })).toBeVisible();

  await dialog.getByRole('button', { name: t('DeleteModal.cancel') }).click();

  await expect(dialog).toBeHidden();
  await expect(savedPaymentMethods).toHaveCount(count);
});

test('The default payment method has no set as default button', async ({ page, customer }) => {
  const t = await getTranslations('Account.PaymentMethods');

  await customer.login();

  const response = await page.goto('/account/payment-methods/');

  test.skip(
    response?.status() === 404,
    'No payment method on this store lets customers save their details.',
  );

  const savedPaymentMethods = page.locator('[data-payment-method-type]');

  await expect(page.getByText(t('EmptyState.title')).or(savedPaymentMethods.first())).toBeVisible();

  const defaultPaymentMethod = savedPaymentMethods.filter({ hasText: t('default') });

  test.skip(
    (await defaultPaymentMethod.count()) === 0,
    'This customer has no default payment method.',
  );

  await expect(
    defaultPaymentMethod.first().getByRole('button', { name: t('setAsDefault') }),
  ).toHaveCount(0);
});
