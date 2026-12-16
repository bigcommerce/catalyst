---
"@bigcommerce/catalyst-core": minor
---

Add optional PO Automation chat support. The feature follows the PO Automation channel setting in the merchant's control panel. When it is enabled for the channel, a proxy forwards `/po-agent/*` to the channel's canonical host with the signed-in buyer's customer access token, and relays the widget's Storefront GraphQL calls on `/po-agent/graphql` as the buyer, limited to the catalog, the buyer's own account, the cart and the PO upload. A component loads the widget script, and `/api/po-agent/cart` reads (`GET`) and stores (`POST`, same-origin only) which cart is the buyer's, so a cart filled by the chat opens on the cart page. Nothing changes while the setting is off or cannot be read.
