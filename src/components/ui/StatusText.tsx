// Wraps .error / .savedMsg. `as` defaults to "p" but every existing <span>
// call site passes as="span" to keep the same element. An error is an alert and
// anything else a status, so a screen reader says it when it appears (JH-129: a few
// call sites had no role). A call site can still name another role.

type Tone = "error" | "success";

const TONE_CLASS: Record<Tone, string> = {
  error: "error",
  success: "savedMsg",
};

export type StatusTextProps = {
  tone?: Tone;
  as?: "p" | "span";
  className?: string;
} & React.HTMLAttributes<HTMLParagraphElement | HTMLSpanElement>;

export default function StatusText({ tone = "error", as = "p", role = tone === "error" ? "alert" : "status", className, ...rest }: StatusTextProps) {
  const cls = [TONE_CLASS[tone], className ?? ""].filter(Boolean).join(" ");
  const Tag = as;
  return <Tag role={role} className={cls} {...rest} />;
}
