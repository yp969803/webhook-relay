/** Made-up events that look like each sender's, signed the way that sender signs. */
import { randomUUID } from 'node:crypto';
import type { SourceKind } from './providers';
import { signHeaders } from './signatures';

const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const id = () => randomUUID().replace(/-/g, '').slice(0, 16);

const CUSTOMERS = ['Asha Verma', 'Imran Sheikh', 'Neha Iyer', 'Rohan Das', 'Meera Nair', 'Kabir Singh', 'Fatima Khan', 'Vikram Rao'];
const ITEMS = ['Brass table lamp', 'Block-print bedsheet', 'Ceramic mug set', 'Jute tote', 'Sandalwood candle', 'Cotton kurta'];

export function sampleEvent(kind: SourceKind, secret: string | null): { body: string; headers: Record<string, string> } {
  const rupees = pick([249, 499, 899, 1299, 2450, 4200]);
  const customer = pick(CUSTOMERS);
  const order = 1000 + Math.floor(Math.random() * 9000);
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  let payload: unknown;

  switch (kind) {
    case 'shopify': {
      const topic = pick(['orders/paid', 'orders/paid', 'orders/updated', 'orders/fulfilled']);
      headers['x-shopify-topic'] = topic;
      headers['x-shopify-webhook-id'] = randomUUID();
      payload = {
        id: order, name: `#${order}`, total_price: `${rupees}.00`, currency: 'INR',
        customer: { name: customer, email: `${customer.split(' ')[0].toLowerCase()}@example.com` },
        line_items: [{ title: pick(ITEMS), quantity: 1, price: `${rupees}.00` }],
      };
      break;
    }
    case 'stripe':
      payload = {
        id: `evt_${id()}`, type: pick(['payment_intent.succeeded', 'payment_intent.succeeded', 'charge.refunded']),
        data: { object: { id: `pi_${id()}`, amount: rupees * 100, currency: 'inr', metadata: { order: `#${order}` } } },
      };
      break;
    case 'razorpay':
      headers['x-razorpay-event-id'] = `evt_${id()}`;
      payload = {
        event: pick(['payment.captured', 'payment.captured', 'payment.failed']),
        payload: { payment: { entity: { id: `pay_${id()}`, amount: rupees * 100, currency: 'INR', method: 'upi', notes: { order: `#${order}` } } } },
      };
      break;
    case 'github':
      headers['x-github-event'] = pick(['push', 'deployment', 'release']);
      headers['x-github-delivery'] = randomUUID();
      payload = { ref: 'refs/heads/main', after: id(), repository: { full_name: 'example/store' }, pusher: { name: 'riya' } };
      break;
    default:
      payload = {
        event_id: `trk_${id()}`, status: pick(['picked_up', 'out_for_delivery', 'delivered', 'returned']),
        awb: `AWB${Math.floor(Math.random() * 1e9)}`, order: `#${order}`, city: pick(['Indore', 'Pune', 'Jaipur', 'Kochi']),
      };
  }

  const body = JSON.stringify(payload);
  return { body, headers: { ...headers, ...(secret ? signHeaders(kind, secret, body) : {}) } };
}
