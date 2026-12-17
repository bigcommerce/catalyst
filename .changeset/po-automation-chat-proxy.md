---
"@bigcommerce/catalyst-core": minor
---

Add optional PO Automation chat support. When `PO_AUTOMATION_STOREFRONT_TOKEN` is set, a proxy forwards `/po-agent/*` and the widget's `/graphql` calls to the channel's canonical host with the signed-in buyer's customer access token, a component loads the widget script, and `/api/po-agent/cart` hands a cart created by the chat to the cart page. Nothing changes while the variable is unset.
