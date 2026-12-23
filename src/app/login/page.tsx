import { login } from '../actions';
import { Submit } from '../ui/submit';

export default async function Login({ searchParams }: { searchParams: Promise<{ wrong?: string }> }) {
  const { wrong } = await searchParams;
  return (
    <form action={login} className="card stack narrow">
      <h1>Enter the passcode</h1>
      <label>Passcode<input name="passcode" type="password" required autoFocus /></label>
      {wrong && <p className="bad" role="alert">That passcode is not right.</p>}
      <Submit className="primary">Open</Submit>
    </form>
  );
}
