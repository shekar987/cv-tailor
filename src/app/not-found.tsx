import Paper from "./Paper";
import Wordmark from "@/components/ui/Wordmark";
import Button from "@/components/ui/Button";

export default function NotFound() {
  return (
    <Paper><main className="authPage" id="content">
      <div className="authCard">
        <Wordmark href="/" className="authWordmark authWordmarkLink" />
        <p className="authEyebrow">404</p>
        <h1 className="authTitle">That page doesn&apos;t exist</h1>
        <p className="authMuted">
          The link may be old or mistyped. Everything you need is one click away.
        </p>
        <div className="actions" style={{ marginTop: 0 }}>
          <Button href="/app/next">Open the app</Button>
          <Button variant="secondary" href="/">Home</Button>
          <Button variant="secondary" href="/auth/login">Sign in</Button>
        </div>
      </div>
    </main></Paper>
  );
}
