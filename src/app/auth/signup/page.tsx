import LoginForm from "../login/LoginForm";

/** A page of its own: a new visitor never sees "Welcome back" while the script loads. */
export default function Page() {
  return <LoginForm initial="signup" />;
}
