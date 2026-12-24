import { describe, expect, it } from 'vitest';

import { parseAllowedPoAgentOperation } from './graphql-operations';

// Documents as sent by store-b2b-agent-widget (src/api/graphqlUploadApi.ts, src/review/*.ts).
const widgetOperations = {
  uploadAccess: 'query PoUploadAccess { customer { entityId } }',
  reviewAccount: 'query PoReviewAccount { customer { firstName lastName company } }',
  startUpload: `
    mutation StartPoUpload($input: StartPurchaseOrderUploadInput!) {
      customer {
        startPurchaseOrderUpload(input: $input) {
          upload { id status fileName fileSize createdAt statusCode }
          signedUpload { url method headers { name value } }
          errors { code maxFileSize }
        }
      }
    }
  `,
  upload: `
    query PoUpload($id: ID!) {
      customer {
        purchaseOrderUpload(id: $id) { id status fileName fileSize createdAt statusCode }
      }
    }
  `,
  reviewProducts: `
    query PoReviewProducts { site {
      p0: product(entityId: 77) { name path defaultImage { url(width: 160) altText } }
      p1: product(entityId: 81) { name path defaultImage { url(width: 160) altText } }
    } }
  `,
  reviewVariants: `
    query PoReviewVariants { site {
      p0: product(entityId: 77) { variants(first: 50) { edges { node { entityId } } } }
    } }
  `,
  reviewModifiers: `
    query PoReviewModifiers { site {
      p0: product(entityId: 77) { productOptions(first: 50) { edges { node { entityId displayName } } } }
    } }
  `,
  reviewSuggestions: `
    query PoReviewSuggestions { site {
      p0: product(entityId: 77) { name sku defaultImage { url(width: 160) altText } }
    } }
  `,
  cart: 'query PoCart($cartId: String!) { site { cart(entityId: $cartId) { entityId } } }',
  createCart: `
    mutation PoCreateCart($input: CreateCartInput!) {
      cart { createCart(input: $input) { cart { entityId } } }
    }
  `,
  deleteCartLine: `
    mutation PoDeleteCartLine($input: DeleteCartLineItemInput!) {
      cart { deleteCartLineItem(input: $input) { cart { entityId } } }
    }
  `,
};

describe('parseAllowedPoAgentOperation', () => {
  it.each(Object.entries(widgetOperations))('allows the widget operation %s', (_, query) => {
    expect(parseAllowedPoAgentOperation(query)).not.toBeNull();
  });

  it.each([
    ['an operation the widget does not send yet', 'query Next { customer { entityId } }'],
    ['an anonymous operation', '{ site { settings { storeName } } }'],
  ])('allows %s within the same roots', (_, query) => {
    expect(parseAllowedPoAgentOperation(query)).not.toBeNull();
  });

  it.each([
    ['another query root', 'query X { inventory { __typename } }'],
    ['a second root that is not allowed', 'query X { customer { entityId } node(id: "1") { id } }'],
    ['a fragment at the root', 'query X { ... on Query { customer { entityId } } }'],
    ['no root field', 'query X { __typename }'],
    ['another mutation root', 'mutation X { wishlist { deleteWishlists(input: {}) { result } } }'],
    [
      'another customer mutation',
      'mutation X { customer { changePassword(input: {}) { errors { __typename } } } }',
    ],
    [
      'a PO mutation next to another customer mutation',
      'mutation X { customer { startPurchaseOrderUpload(input: {}) { upload { id } } changePassword(input: {}) { errors { __typename } } } }',
    ],
    [
      'a fragment under the customer mutation',
      'mutation X { customer { ... on CustomerMutations { changePassword(input: {}) { errors { __typename } } } } }',
    ],
    ['an empty customer mutation', 'mutation X { customer }'],
    ['a subscription', 'subscription X { customer { entityId } }'],
  ])('rejects %s', (_, query) => {
    expect(parseAllowedPoAgentOperation(query)).toBeNull();
  });

  it('rejects a document with more than one definition', () => {
    const query = `${widgetOperations.uploadAccess} fragment F on Customer { email }`;

    expect(parseAllowedPoAgentOperation(query)).toBeNull();
  });

  it('rejects a document that does not parse', () => {
    expect(parseAllowedPoAgentOperation('query PoUploadAccess {')).toBeNull();
  });
});
