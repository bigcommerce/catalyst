---
"@bigcommerce/catalyst-core": patch
---

Show checkbox catalog attributes as an icon in the Specifications accordion on the product page: a check mark when the value is true and an X when it is false. The "Yes" and "No" messages stay as screen-reader text.

## Migration

In `core/app/[locale]/(default)/product/[slug]/page.tsx`:

1. Import the icons:

   ```tsx
   import { CheckIcon, XIcon } from "lucide-react";
   ```

2. In the `CatalogProductBooleanAttribute` case of the `attributes.map()` call, replace the translated string with the icon and its screen-reader text:

   ```tsx
   case 'CatalogProductBooleanAttribute':
     return {
       name: attribute.displayName,
       value: attribute.booleanValue ? (
         <>
           <CheckIcon aria-hidden className="h-5 w-5" />
           <span className="sr-only">{t('ProductDetails.Accordions.yes')}</span>
         </>
       ) : (
         <>
           <XIcon aria-hidden className="h-5 w-5" />
           <span className="sr-only">{t('ProductDetails.Accordions.no')}</span>
         </>
       ),
     };
   ```
