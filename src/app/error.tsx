'use client';

export default function Broken({ reset }: { reset: () => void }) {
  return (
    <div role="alert">
      <h1>This page could not load.</h1>
      <p className="sub">We could not read the database. Events that were already accepted are safe.</p>
      <button onClick={reset}>Try again</button>
    </div>
  );
}
