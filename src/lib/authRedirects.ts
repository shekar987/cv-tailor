type Redirect = { source: string; destination: string; permanent: boolean };

export const authRedirects: Redirect[] = [
  { source: "/signup",   destination: "/auth/signup", permanent: false },
  { source: "/sign-up",  destination: "/auth/signup", permanent: false },
  { source: "/register", destination: "/auth/signup", permanent: false },
  { source: "/login",    destination: "/auth/login",             permanent: false },
  { source: "/sign-in",  destination: "/auth/login",             permanent: false },
  { source: "/signin",   destination: "/auth/login",             permanent: false },
  // A page that is gone: its facts are on My CV.
  { source: "/profile",  destination: "/customize",              permanent: false },
];
