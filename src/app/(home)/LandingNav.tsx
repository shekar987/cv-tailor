export default function LandingNav({signedIn, signup}: {signedIn: boolean | null; signup: string}) {
  return <nav className="hp-nav" aria-label="Site">
    {signedIn === true ? <a href="/today" className="jh-btn jh-btn--secondary hp-btn-start">Open Jobhuntz</a>
      : signedIn === false && <>
        <a href="/auth/login?next=%2Ftoday" className="hp-nav-signin">Sign in</a>
        <a href={signup} className="jh-btn jh-btn--secondary hp-btn-start">Start free</a>
      </>}
  </nav>;
}
