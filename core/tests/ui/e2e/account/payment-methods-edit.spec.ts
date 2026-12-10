import { faker } from '@faker-js/faker';

import { expect, test } from '~/tests/fixtures';
import { getTranslations } from '~/tests/lib/i18n';
import { TAGS } from '~/tests/tags';

const LIST_URL = '/account/payment-methods/';
const BRAINTREE_CARD = 'braintree.credit_card';

const editUrl = (token: string) => `/account/payment-methods/${token}/edit/`;

test('The edit payment method page redirects a guest to log in', async ({ page }) => {
  await page.goto(editUrl('any-token'));
  await expect(page).toHaveURL('/login/');
});

test('A payment method the shopper does not have has no edit page', async ({ page, customer }) => {
  await customer.login();

  const response = await page.goto(editUrl('not-a-saved-payment-method'));

  expect(response?.status()).toBe(404);
});

// Editing needs a saved card, and a test can only save one through the add form. That form works
// on a store where Braintree cards can be added, so the test skips itself anywhere else.
test(
  'Editing a saved card updates its billing address',
  { tag: [TAGS.writesData] },
  async ({ page, customer, paymentInstrument }) => {
    const t = await getTranslations('Account.PaymentMethods');
    const shopper = await customer.createNewCustomer();

    await customer.loginAs(shopper);
    await paymentInstrument.trackCustomer(shopper.id);

    const response = await page.goto(`/account/payment-methods/add/${BRAINTREE_CARD}`);

    test.skip(response?.status() === 404, 'Braintree cards cannot be added on this store.');

    // Each hosted card field has its own iframe.
    const cardField = (containerId: string) =>
      page.frameLocator(`#${containerId} iframe`).locator('input:not([tabindex="-1"])');

    await expect(page.locator('#cardNumber iframe')).toBeVisible();

    await cardField('cardNumber').fill('4111111111111111');
    await cardField('cardExpiry').fill('12/30');
    await cardField('cardCode').fill('123');
    await cardField('cardName').fill(faker.person.fullName());
    await page.locator('input[name="firstName"]').fill(faker.person.firstName());
    await page.locator('input[name="lastName"]').fill(faker.person.lastName());
    await page.locator('input[name="address1"]').fill(faker.location.streetAddress());
    await page.locator('input[name="city"]').fill('San Francisco');
    await page.locator('select[name="countryCode"]').selectOption({ label: 'United States' });
    await page.locator('input[name="postalCode"]').fill('94103');
    await page.getByRole('button', { name: 'Save Payment Method' }).click();

    await expect(page).toHaveURL(LIST_URL);

    const savedCard = page.locator('[data-payment-method-type="card"]');

    await expect(savedCard).toHaveCount(1);

    await savedCard.getByRole('link', { name: t('edit') }).click();

    await expect(page).toHaveURL(/\/account\/payment-methods\/[^/]+\/edit\/$/);
    await expect(page.getByRole('heading', { name: t('Edit.title'), level: 1 })).toBeVisible();

    // The form starts with the address the card was saved with.
    const city = page.locator('input[name="city"]');
    const address1 = page.locator('input[name="address1"]');
    const newAddress1 = faker.location.streetAddress();

    await expect(city).toHaveValue('San Francisco');

    // A required field left empty is reported on the form.
    await address1.fill('');
    await page.getByRole('button', { name: t('Edit.submit'), exact: true }).click();
    await expect(page).toHaveURL(/\/edit\/$/);

    await address1.fill(newAddress1);
    await city.fill('Oakland');
    await page.getByRole('button', { name: t('Edit.submit'), exact: true }).click();

    await expect(page).toHaveURL(LIST_URL);
    await expect(page.getByText(t('Edit.success'))).toBeVisible();
    await expect(savedCard).toContainText(newAddress1);
    await expect(savedCard).toContainText('Oakland');
  },
);
