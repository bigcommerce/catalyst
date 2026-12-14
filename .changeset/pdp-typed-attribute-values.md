---
"@bigcommerce/catalyst-core": patch
---

Fix a type error on the product page caused by typed catalog attribute values. `Product.attributes` nodes are now a `CatalogProductAttribute` interface with a string, number or boolean `value` on each concrete type, so the product page query selects the value per type. In the Specifications accordion, number values are formatted for the shopper's locale and checkbox values show as "Yes" or "No".

## Migration

1. In `core/app/[locale]/(default)/product/[slug]/page-data.ts`, replace `value` in the `attributes` selection of `StreamableProductQuery`:

   ```graphql
   attributes(first: 50) {
     edges {
       node {
         __typename
         displayName
         ... on CatalogProductStringAttribute {
           stringValue: value
         }
         ... on CatalogProductNumberAttribute {
           numberValue: value
         }
         ... on CatalogProductBooleanAttribute {
           booleanValue: value
         }
       }
     }
   }
   ```

2. In `core/app/[locale]/(default)/product/[slug]/page.tsx`, map each attribute to a display value by its `__typename`: `stringValue` as is, `numberValue` through `format.number()`, and `booleanValue` as the new `yes` or `no` message.

3. In `core/messages/en.json`, add `"yes": "Yes"` and `"no": "No"` under `Product.ProductDetails.Accordions`.
