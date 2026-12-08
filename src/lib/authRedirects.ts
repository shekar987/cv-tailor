type AuthRedirect = { source: string; destination: string; permanent: boolean };

export const authRedirects: AuthRedirect[] = [
  { source: "/signup",   destination: "/auth/login?mode=signup", permanent: false },
  { source: "/sign-up",  destination: "/auth/login?mode=signup", permanent: false },
  { source: "/register", destination: "/auth/login?mode=signup", permanent: false },
  { source: "/login",    destination: "/auth/login",             permanent: false },
  { source: "/sign-in",  destination: "/auth/login",             permanent: false },
  { source: "/signin",   destination: "/auth/login",             permanent: false },
];
