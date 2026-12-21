import { isAddUnsupported } from './unsupported-add-methods';

interface PaymentMethodNode {
  entityId: string;
  name: string;
  capabilities?: {
    vaulting?: {
      configuration: { isCustomerVaultingEnabled: boolean };
      actions: { isAddSupported: boolean };
      requirements: { isInitializationRequired: boolean };
    } | null;
  } | null;
}

export interface AddablePaymentMethod {
  id: string;
  name: string;
  // Whether the payment provider needs its own setup data before its form can render.
  isInitializationRequired: boolean;
}

// The payment methods a shopper can add from My Account: the store lets customers save them, the
// API supports adding them, and they work on a headless storefront.
export function addablePaymentMethodsTransformer(
  paymentMethods: PaymentMethodNode[],
): AddablePaymentMethod[] {
  return paymentMethods.flatMap(({ entityId, name, capabilities }) => {
    const vaulting = capabilities?.vaulting;

    if (
      !vaulting?.configuration.isCustomerVaultingEnabled ||
      !vaulting.actions.isAddSupported ||
      isAddUnsupported(entityId)
    ) {
      return [];
    }

    return [
      {
        id: entityId,
        name,
        isInitializationRequired: vaulting.requirements.isInitializationRequired,
      },
    ];
  });
}
