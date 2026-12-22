---
"@bigcommerce/catalyst-core": patch
---

Speed up requests in a warm process. The in-memory cache in front of the shared KV store now keeps values for up to 5 minutes. A value older than 60 seconds is served from memory and read again from the shared store in the background, instead of the request waiting on that read.
