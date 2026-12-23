import { money } from '@/lib/format';
import type { Status } from '@/lib/queries';

const LABEL: Record<Status, string> = { delivered: 'Delivered', waiting: 'Will retry', sending: 'Sending', needs_you: 'Needs you' };

export function Stamp({ status, attempts }: { status: Status; attempts?: number }) {
  const label = status === 'waiting' && attempts === 0 ? 'Queued' : LABEL[status];
  return <span className={`stamp ${status}`}>{label}</span>;
}

export const Amount = ({ minor, currency }: { minor: number | null; currency: string | null }) =>
  minor != null && currency ? <span className="amount">{money(minor, currency)}</span> : null;

export const Note = ({ note }: { note?: string }) => (note ? <p className="note" role="status">{note}</p> : null);
