import { RetryBudget } from '@bigcommerce/catalyst-client';
import { cache } from 'react';

// One budget per render, so a rate-limited page fails instead of stalling on retries.
// Outside a render (proxies, route handlers), each request gets its own budget.
export const getRetryBudget = cache(() => new RetryBudget());
