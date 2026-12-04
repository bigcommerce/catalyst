---
"@bigcommerce/catalyst-core": minor
---

Add optional PO Automation chat support. The feature follows the PO Automation channel setting in the merchant's control panel. When it is enabled for the channel, a proxy forwards `/po-agent/*` and the widget's `/graphql` calls to the channel's canonical host with the signed-in buyer's customer access token, a component loads the widget script, and `/api/po-agent/cart` hands a cart created by the chat to the cart page. Nothing changes while the setting is off or cannot be read. The widget uses the Storefront GraphQL cart and hands the cart over through this route, which accepts only same-origin requests.
