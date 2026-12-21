---
"@bigcommerce/catalyst": patch
---

Fix an infinite redirect when a shopper logs out of a storefront on Storefront Hosting. The proxy's re-issued session cookie was sent after the logout route's deletion, so the browser kept the session. Cookies and headers set by a route handler or Server Action now take precedence over the proxy's, as they do in Next.js. Rebuild and redeploy the storefront to pick up the fix.
