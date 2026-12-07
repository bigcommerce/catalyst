---
'@bigcommerce/catalyst-core': patch
---

Send `visitStartedEvent` and `productViewedEvent` analytics to the channel mapped to the request locale in `channels.config.ts`, instead of always to `BIGCOMMERCE_CHANNEL_ID`. A visit that starts on a locale redirect is now recorded on the redirected request, on the target locale's channel.
