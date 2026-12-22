---
'@bigcommerce/catalyst-core': minor
---

Add optional support for the PO agent widget. When `PO_AGENT_MANIFEST_URL` is set and the merchant turned PO Automation on for the channel (the agent's `/po-agent/status/`, cached, off when it cannot be read), every page loads the latest widget build, and a proxy serves the widget's calls under `/po-agent`: the chat goes to the agent on the channel's canonical host, and the widget's Storefront GraphQL operations (catalog, the buyer's account, cart and PO uploads) are relayed on `/po-agent/gql/` (not `/po-agent/graphql`, which BigCommerce hosting routes to the agent itself), both with the signed-in buyer's customer access token added on the server. `/api/po-agent/cart` tells the widget the buyer's cart and stores the cart it creates, so the cart page shows it. Nothing changes while the variable is unset or PO Automation is off.
