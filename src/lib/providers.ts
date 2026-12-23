/** What we can learn about an event from each sender's headers and body. */
export type SourceKind = 'shopify' | 'stripe' | 'github' | 'razorpay' | 'courier' | 'generic';

export type EventFacts = {
  externalId: string | null;
  type: string;
  /** Money, in the smallest unit (paise, cents). Only set for events that mean a payment. */
  amountMinor: number | null;
  currency: string | null;
};

type Json = Record<string, any>;

function parse(body: string): Json {
  try {
    const value = JSON.parse(body);
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

const text = (v: unknown): string | null => (typeof v === 'string' && v ? v.slice(0, 200) : null);
const whole = (v: unknown): number | null => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.round(Number(v)) : null);

export function describeEvent(kind: SourceKind, body: string, headers: Record<string, string>): EventFacts {
  const json = parse(body);
  const none = { amountMinor: null, currency: null };

  switch (kind) {
    case 'shopify': {
      const type = headers['x-shopify-topic'] ?? 'unknown';
      const paid = type === 'orders/paid' || type === 'orders/create';
      return {
        externalId: headers['x-shopify-webhook-id'] ?? null,
        type,
        amountMinor: paid && json.total_price != null ? whole(Number(json.total_price) * 100) : null,
        currency: paid ? text(json.currency) : null,
      };
    }
    case 'stripe': {
      const type = text(json.type) ?? 'unknown';
      const paid = type === 'payment_intent.succeeded' || type === 'checkout.session.completed';
      const object = json.data?.object ?? {};
      return {
        externalId: text(json.id),
        type,
        amountMinor: paid ? whole(object.amount ?? object.amount_total) : null,
        currency: paid ? (text(object.currency)?.toUpperCase() ?? null) : null,
      };
    }
    case 'github':
      return { externalId: headers['x-github-delivery'] ?? null, type: headers['x-github-event'] ?? 'unknown', ...none };
    case 'razorpay': {
      const type = text(json.event) ?? 'unknown';
      const payment = json.payload?.payment?.entity ?? {};
      const paid = type === 'payment.captured';
      return {
        externalId: headers['x-razorpay-event-id'] ?? null,
        type,
        amountMinor: paid ? whole(payment.amount) : null,
        currency: paid ? text(payment.currency) : null,
      };
    }
    case 'courier':
      return { externalId: text(json.event_id), type: `shipment.${text(json.status) ?? 'update'}`, ...none };
    default:
      return { externalId: headers['x-event-id'] ?? text(json.id), type: text(json.type) ?? 'unknown', ...none };
  }
}
