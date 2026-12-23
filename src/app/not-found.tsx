import Link from 'next/link';

export default function NotFound() {
  return (
    <>
      <h1>Nothing is recorded at this address.</h1>
      <p className="sub">The event or outage may be older than 30 days. <Link href="/events">See all events</Link>.</p>
    </>
  );
}
