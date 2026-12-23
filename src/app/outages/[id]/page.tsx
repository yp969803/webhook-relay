import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAuth } from '@/lib/auth';
import { db } from '@/lib/db';
import { incidentReport } from '@/lib/incidents';
import { Note } from '../../ui/bits';
import { Live } from '../../ui/live';
import { Outage } from '../../ui/outage';

export default async function OutagePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ note?: string }> }) {
  await requireAuth();
  const id = Number((await params).id);
  const report = Number.isInteger(id) ? await incidentReport(db(), id) : null;
  if (!report) notFound();
  return (
    <>
      <Live />
      <p className="crumb"><Link href="/">Today</Link> / Outage report</p>
      <Note note={(await searchParams).note} />
      <Outage report={report} full />
    </>
  );
}
