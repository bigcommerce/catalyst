import { faker } from '@faker-js/faker';

import { expect, type Page, test } from '~/tests/fixtures';
import { getTranslations } from '~/tests/lib/i18n';
import { TAGS } from '~/tests/tags';

// The add flow depends on the store: which payment methods let customers save their details, and
// how each provider is connected. Every test first checks that the store can run it, and skips
// itself otherwise.
const LIST_URL = '/account/payment-methods/';
const PICKER_URL = '/account/payment-methods/add/';
const BRAINTREE_CARD = 'braintree.credit_card';
const SQUARE_CARD = 'squarev2.card';
const STRIPE_CARD = 'stripeocs.credit_card';

const addUrl = (paymentMethodId: string) => `/account/payment-methods/add/${paymentMethodId}`;

// Opens a payment method's add page. Returns false when the shopper can't add that method on this
// store, in which case the page is a 404.
async function openAddPage(page: Page, paymentMethodId: string) {
  const response = await page.goto(addUrl(paymentMethodId));

  return response?.status() !== 404;
}

// The provider's configuration reaches the browser in the response of the server action that the
// add form calls. Start listening before opening the add page, then call the returned function to
// read that response.
function captureVaultSession(page: Page) {
  let body: Promise<string> | undefined;

  page.on('response', (response) => {
    const request = response.request();

    if (request.method() === 'POST' && request.headers()['next-action'] !== undefined) {
      body ??= response.text().catch(() => '');
    }
  });

  return async () => {
    await expect.poll(() => body !== undefined).toBe(true);

    return (await body) ?? '';
  };
}

function watchForRateLimit(page: Page) {
  let rateLimited = false;

  page.on('response', (response) => {
    if (response.url().includes('/stored_instruments') && response.status() === 429) {
      rateLimited = true;
    }
  });

  return () => rateLimited;
}

async function fillBillingAddress(page: Page, state?: string, postalCode = '94103') {
  await page.locator('input[name="firstName"]').fill(faker.person.firstName());
  await page.locator('input[name="lastName"]').fill(faker.person.lastName());
  await page.locator('input[name="address1"]').fill(faker.location.streetAddress());
  await page.locator('input[name="city"]').fill(faker.location.city());
  await page.locator('select[name="countryCode"]').selectOption({ label: 'United States' });

  if (state) {
    await page.locator('select[name="stateOrProvinceCode"]').selectOption({ label: state });
  }

  await page.locator('input[name="postalCode"]').fill(postalCode);
}

// The form sends the shopper back to the list after a save. The list then shows a success message
// and the new payment method.
async function saveAndExpectSuccess(page: Page) {
  const t = await getTranslations('Account.PaymentMethods');
  const wasRateLimited = watchForRateLimit(page);

  await page.getByRole('button', { name: 'Save Payment Method' }).click();

  try {
    await expect(page).toHaveURL(LIST_URL);
  } catch (error) {
    if (wasRateLimited()) {
      throw new Error(
        'The payments service rate limited the save (429), so nothing was saved. The limit ' +
          'applies per customer and per store and clears with time; this is the test store ' +
          'throttling saves, not a product defect.',
      );
    }

    throw error;
  }

  await expect(page.getByText(t('Add.success'))).toBeVisible();
  await expect(page.locator('[data-payment-method-type]')).toHaveCount(1);
}

test('Add payment method pages redirect a guest to log in', async ({ page }) => {
  await page.goto(PICKER_URL);
  await expect(page).toHaveURL('/login/');

  await page.goto(addUrl(BRAINTREE_CARD));
  await expect(page).toHaveURL('/login/');
});

test('The add button leads to a payment method form', async ({ page, customer }) => {
  const t = await getTranslations('Account.PaymentMethods');

  await customer.login();

  const response = await page.goto(LIST_URL);

  test.skip(
    response?.status() === 404,
    'No payment method on this store lets customers save their details.',
  );

  const addLink = page.getByRole('link', { name: t('Add.title') }).first();

  // The list streams in, and the add button appears with it.
  await expect(page.getByText(t('EmptyState.title')).or(addLink).first()).toBeVisible();

  test.skip(!(await addLink.isVisible()), 'No payment method can be added on this store.');

  await addLink.click();
  await expect(page).toHaveURL(/\/account\/payment-methods\/add\//);

  // With several payment methods to choose from, the shopper picks one first.
  if (new URL(page.url()).pathname.endsWith('/add/')) {
    await expect(page.getByText(t('Add.choose'))).toBeVisible();
    await page
      .getByRole('list', { name: t('Add.choose') })
      .getByRole('link')
      .first()
      .click();
  }

  await expect(page).toHaveURL(/\/account\/payment-methods\/add\/[^/]+$/);
  await expect(page.getByRole('heading', { name: t('Add.title'), level: 1 })).toBeVisible();

  // The form is rendered by the payments app, so its text isn't in Catalyst's messages.
  await expect(page.getByRole('button', { name: 'Save Payment Method' })).toBeVisible();
});

test('The add form keeps the vault token out of the page and cancels back to the list', async ({
  page,
  customer,
}) => {
  const t = await getTranslations('Account.PaymentMethods');

  await customer.login();

  test.skip(
    !(await openAddPage(page, BRAINTREE_CARD)),
    'Braintree cards cannot be added on this store.',
  );

  await expect(page.getByRole('button', { name: 'Save Payment Method' })).toBeVisible();

  expect(await page.content()).not.toMatch(/vaultToken|vaultAccessToken/);

  const cancel = page.locator('#bc-account-payments a', { hasText: 'Cancel' });

  await expect(cancel).toHaveAttribute('href', LIST_URL);
  await cancel.click();

  await expect(page).toHaveURL(LIST_URL);
  await expect(page.getByRole('heading', { name: t('title'), exact: true })).toBeVisible();
  await expect(page.getByText(t('Add.success'))).toHaveCount(0);
});

test('The list shows the success message once after a save', async ({ page, customer }) => {
  const t = await getTranslations('Account.PaymentMethods');

  await customer.login();

  const response = await page.goto(`${LIST_URL}?added=1`);

  test.skip(
    response?.status() === 404,
    'No payment method on this store lets customers save their details.',
  );

  await expect(page.getByText(t('Add.success'))).toBeVisible();
  await expect(page).toHaveURL(LIST_URL);
});

test('A payment method that cannot be added has no add page', async ({ page, customer }) => {
  await customer.login();

  expect(await openAddPage(page, 'unknown.method')).toBe(false);
  // PayPal Commerce reports that it can be added, but doesn't work on a headless storefront yet.
  expect(await openAddPage(page, 'paypalcommerce.paypal')).toBe(false);
  // The add form has no fields for a bank account, and would show its card form.
  expect(await openAddPage(page, 'braintree.ach')).toBe(false);
});

test(
  'Saving a Braintree card adds it to the list',
  { tag: [TAGS.writesData] },
  async ({ page, customer, paymentInstrument }) => {
    const shopper = await customer.createNewCustomer();

    await customer.loginAs(shopper);
    await paymentInstrument.trackCustomer(shopper.id);

    test.skip(
      !(await openAddPage(page, BRAINTREE_CARD)),
      'Braintree cards cannot be added on this store.',
    );

    // Each hosted card field has its own iframe.
    const field = (containerId: string) =>
      page.frameLocator(`#${containerId} iframe`).locator('input:not([tabindex="-1"])');

    await expect(page.locator('#cardNumber iframe')).toBeVisible();

    await field('cardNumber').fill('4111111111111111');
    await field('cardExpiry').fill('12/30');
    await field('cardCode').fill('123');
    await field('cardName').fill(faker.person.fullName());
    await fillBillingAddress(page);

    await saveAndExpectSuccess(page);
  },
);

test(
  'Saving a Square card, which needs initialization, adds it to the list',
  { tag: [TAGS.writesData] },
  async ({ page, customer, paymentInstrument }) => {
    const shopper = await customer.createNewCustomer();

    await customer.loginAs(shopper);
    await paymentInstrument.trackCustomer(shopper.id);

    const readVaultSession = captureVaultSession(page);

    test.skip(
      !(await openAddPage(page, SQUARE_CARD)),
      'Square cards cannot be added on this store.',
    );

    // A live Square account declines test cards.
    test.skip(
      !(await readVaultSession()).includes('"environment":"SANDBOX"'),
      'Square is not connected in sandbox mode on this store.',
    );

    // Square renders all of its card fields in one iframe.
    const squareFields = page.frameLocator('#bc-payment-fields iframe');

    await expect(squareFields.locator('#cardNumber')).toBeVisible();

    await squareFields.locator('#cardNumber').fill('4111111111111111');
    await squareFields.locator('#expirationDate').fill('12/30');
    await squareFields.locator('#cvv').fill('111');
    await squareFields.locator('#postalCode').fill('94103');
    await page.locator('input[name="cardholderName"]').fill(faker.person.fullName());
    await fillBillingAddress(page, 'California');

    await saveAndExpectSuccess(page);
  },
);

test(
  'Saving a Stripe card, which needs initialization, adds it to the list',
  { tag: [TAGS.writesData] },
  async ({ page, customer, paymentInstrument }) => {
    const shopper = await customer.createNewCustomer();

    await customer.loginAs(shopper);
    await paymentInstrument.trackCustomer(shopper.id);

    const readVaultSession = captureVaultSession(page);

    test.skip(
      !(await openAddPage(page, STRIPE_CARD)),
      'Stripe cards cannot be added on this store.',
    );

    // A live Stripe account declines test cards.
    test.skip(
      !(await readVaultSession()).includes('"publishableKey":"pk_test_'),
      'Stripe is not connected in test mode on this store.',
    );

    const stripeFields = page.frameLocator('#stripeocs-iframe-container iframe');

    await expect(stripeFields.locator('input[name="number"]')).toBeVisible();

    await stripeFields.locator('input[name="number"]').fill('4242424242424242');
    await stripeFields.locator('input[name="expiry"]').fill('12/30');
    await stripeFields.locator('input[name="cvc"]').fill('123');
    await fillBillingAddress(page, 'California');

    await saveAndExpectSuccess(page);
  },
);
