import { client } from '~/client';
import { graphql } from '~/client/graphql';

const VisitStartedMutation = graphql(`
  mutation VisitStarted($input: VisitStartedEventInput!) {
    analytics {
      visitStartedEvent(input: $input) {
        executed
      }
    }
  }
`);

const ProductViewedMutation = graphql(`
  mutation ProductViewed($input: ProductViewedEventInput!) {
    analytics {
      productViewedEvent(input: $input) {
        executed
      }
    }
  }
`);

interface AnalyticsInitiator {
  visitId: string;
  visitorId: string;
}

interface AnalyticsRequest {
  url: string;
  refererUrl: string;
  userAgent: string;
}

interface VisitStartedEvent {
  initiator: AnalyticsInitiator;
  request: AnalyticsRequest;
  // Needed where the request locale can't be read (the proxy), or the event goes
  // to the default channel.
  channelId?: string;
}

interface ProductViewedEvent {
  initiator: AnalyticsInitiator;
  request: AnalyticsRequest;
  productId: number;
  channelId?: string;
}

export async function sendVisitStartedEvent({ initiator, request, channelId }: VisitStartedEvent) {
  const input = { commonInput: preareCommonInput(initiator, request) };

  return client.fetch({
    document: VisitStartedMutation,
    variables: { input },
    fetchOptions: { cache: 'no-store' },
    channelId,
  });
}

export async function sendProductViewedEvent({
  productId,
  initiator,
  request,
  channelId,
}: ProductViewedEvent) {
  const input = {
    commonInput: preareCommonInput(initiator, request),
    productInput: { productEntityId: Number(productId) },
  };

  return await client.fetch({
    document: ProductViewedMutation,
    variables: { input },
    fetchOptions: { cache: 'no-store' },
    channelId,
  });
}

function preareCommonInput(initiator: AnalyticsInitiator, request: AnalyticsRequest) {
  return {
    initiator,
    request: {
      url: request.url,
      refererUrl: request.refererUrl,
      userAgent: request.userAgent,
    },
  };
}
