import Paper from "../Paper";

/** Sign in, reset and error pages look like the page the visitor came from. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <Paper>{children}</Paper>;
}
