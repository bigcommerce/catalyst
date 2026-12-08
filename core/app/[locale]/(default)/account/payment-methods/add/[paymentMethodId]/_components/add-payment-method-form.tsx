'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import * as Skeleton from '@/vibes/soul/primitives/skeleton';
import { toast } from '@/vibes/soul/primitives/toaster';
import type { AccountPaymentsStoreContextData } from '~/lib/account-payments/microapp';
import { buildMicroappStyles } from '~/lib/account-payments/styles';

import { createVaultSession } from '../_actions/create-vault-session';

interface ManifestScript {
  src: string;
  integrity: string;
}

interface Props {
  scripts: ManifestScript[];
  storeContextData: Omit<
    AccountPaymentsStoreContextData,
    'vaultToken' | 'paymentProviderInitializationData'
  >;
  // The list page's plain URL, for the form's Cancel link.
  cancelUrl: string;
}

// The form renders itself into the element with this id.
const CONTAINER_ID = 'bc-account-payments';

// Scripts stay loaded for the life of the page, so remember them across visits to the add page.
const loadedScripts = new Map<string, Promise<void>>();

function loadScript({ src, integrity }: ManifestScript) {
  const loaded = loadedScripts.get(src);

  if (loaded) {
    return loaded;
  }

  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');

    script.src = src;
    script.integrity = integrity;
    script.crossOrigin = 'anonymous';
    script.onload = () => resolve();

    script.onerror = () => {
      loadedScripts.delete(src);
      script.remove();
      reject(new Error(`Failed to load ${src}`));
    };

    document.head.appendChild(script);
  });

  loadedScripts.set(src, promise);

  return promise;
}

// The manifest lists the scripts in the order they must run.
async function loadScripts(scripts: ManifestScript[]) {
  await scripts.reduce(
    (previous, script) => previous.then(() => loadScript(script)),
    Promise.resolve(),
  );
}

// Mounts the Payments team's `storefront-account-payments` app, which renders the whole "add
// payment method" form: the provider's fields, the billing address and the Save button.
export function AddPaymentMethodForm({ scripts, storeContextData, cancelUrl }: Props) {
  const t = useTranslations('Account.PaymentMethods.Add');
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<string>();

  const { paymentMethodId, paymentMethodsUrl } = storeContextData;

  useEffect(() => {
    let isCancelled = false;

    const fail = (message: string) => {
      if (isCancelled) {
        return;
      }

      setErrorMessage(message);
      setStatus('error');
      toast.error(message);
    };

    const mount = async () => {
      const [session] = await Promise.all([
        createVaultSession(paymentMethodId),
        loadScripts(scripts),
      ]);

      if (isCancelled) {
        return;
      }

      if (session.status !== 'success') {
        fail(
          session.status === 'unauthorized'
            ? t('Errors.sessionExpired')
            : t('Errors.somethingWentWrong'),
        );

        return;
      }

      const render = window.BigCommerce?.renderAccountPayments;

      if (!render) {
        throw new Error('The add payment method form did not load');
      }

      render({
        styles: buildMicroappStyles(),
        storeContextData: {
          ...storeContextData,
          vaultToken: session.vaultToken,
          paymentProviderInitializationData: session.initializationData,
        },
        errorHandler: (message) => toast.error(message),
      });

      setStatus('ready');
    };

    mount().catch(() => fail(t('Errors.somethingWentWrong')));

    return () => {
      isCancelled = true;
    };
  }, [paymentMethodId, scripts, storeContextData, t]);

  // The form is given one URL, which it uses both to send the shopper back after a save and as
  // its Cancel link. That URL carries the "added" marker, so point Cancel at the plain list URL.
  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
      return;
    }

    const fixCancelLinks = () => {
      container.querySelectorAll('a[href]').forEach((link) => {
        if (link.getAttribute('href') === paymentMethodsUrl) {
          link.setAttribute('href', cancelUrl);
        }
      });
    };

    const observer = new MutationObserver(fixCancelLinks);

    observer.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['href'],
    });
    fixCancelLinks();

    return () => observer.disconnect();
  }, [cancelUrl, paymentMethodsUrl]);

  return (
    <div aria-busy={status === 'loading'}>
      {status === 'loading' && (
        <Skeleton.Root className="space-y-4" pending>
          <Skeleton.Box className="h-12 w-full max-w-xl rounded-lg" />
          <Skeleton.Box className="h-12 w-full max-w-xl rounded-lg" />
          <Skeleton.Box className="h-12 w-48 rounded-full" />
          <span className="sr-only">{t('loading')}</span>
        </Skeleton.Root>
      )}
      {status === 'error' && (
        <p
          className="text-sm text-[var(--add-payment-method-error,hsl(var(--error)))]"
          role="alert"
        >
          {errorMessage}
        </p>
      )}
      <div id={CONTAINER_ID} ref={containerRef} />
    </div>
  );
}
