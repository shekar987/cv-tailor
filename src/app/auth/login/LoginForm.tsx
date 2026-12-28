'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { safeNextPath } from '@/lib/safeNext'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import StatusText from '@/components/ui/StatusText'
import Wordmark from '@/components/ui/Wordmark'
import { SIGN_IN_INTRO, SIGN_UP_AFTER_TRY, SIGN_UP_INTRO } from '@/lib/authCopy'
import { fetchVisitor, lockedCopy, lockVisitor, offerVisitor, visitorId } from '@/lib/visitor'

type Mode = 'login' | 'signup'

function friendlyError(code: string | undefined, message: string): string {
  switch (code) {
    case 'invalid_credentials':
      return 'Incorrect email or password.'
    case 'user_already_exists':
    case 'email_exists':
      return 'An account with this email already exists — try signing in instead.'
    case 'weak_password':
      return 'Password is too weak. Use at least 8 characters with a mix of letters and numbers.'
    case 'email_not_confirmed':
      return 'Please confirm your email address before signing in.'
    case 'signup_disabled':
      return 'New sign-ups are temporarily disabled. Please try again later.'
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return 'Too many attempts. Please wait a minute and try again.'
    case 'email_address_invalid':
      return 'Please enter a valid email address.'
    default:
      return message || 'Something went wrong. Please try again.'
  }
}

export default function LoginForm({ initial = 'login' }: { initial?: Mode }) {
  const router = useRouter()
  const [mode, setMode]               = useState<Mode>(initial)
  const [email, setEmail]             = useState('')
  const [password, setPassword]       = useState('')
  const [loading, setLoading]         = useState(false)
  const [socialLoading, setSocialLoading] = useState<'google' | 'github' | null>(null)
  const [error, setError]             = useState<string | null>(null)
  const [checkInbox, setCheckInbox]   = useState(false)
  const [resetLoading, setResetLoading] = useState(false)
  const [resetSent, setResetSent]     = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  // They added a CV on /try, and it waits in this tab under this id.
  const [afterTry, setAfterTry] = useState<string | null>(null)
  const [locked, setLocked] = useState(false)

  // Links from before /auth/signup.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('mode') === 'signup') {
      setMode('signup')
    }
  }, [])

  useEffect(() => {
    createClient().auth.getSession().then(({ data }) => {
      if (data.session) {
        router.replace(getSafeNext())
      }
    })
  }, [])

  // This page may be a new tab. What it has it hands on, while it is open, to the next one.
  useEffect(() => {
    const next = safeNextPath(new URLSearchParams(window.location.search).get('next'))
    const id = visitorId(next.slice(next.indexOf('?') + 1))
    lockedCopy() // an old one goes
    if (!id) return
    let here = true
    let stop = () => {}
    void fetchVisitor(id).then((found) => {
      if (!found || !here) return
      setAfterTry(id)
      stop = offerVisitor()
    })
    return () => { here = false; stop() }
  }, [])

  function switchMode(next: Mode) {
    setMode(next)
    setError(null)
    setCheckInbox(false)
    setResetSent(false)
  }

  // Password recovery. Supabase emails a link that comes back through
  // /auth/callback (PKCE code exchange) and then lands on /auth/update-password
  // with a session, where the new password is set.
  async function handleForgotPassword() {
    if (loading || resetLoading) return
    if (!email.trim()) {
      setError('Enter your email address above first, then choose "Forgot password?".')
      return
    }
    setError(null)
    setResetLoading(true)
    const supabase = createClient()
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent('/auth/update-password')}`,
    })
    setResetLoading(false)
    if (err) {
      setError(friendlyError(err.code, err.message))
      return
    }
    setResetSent(true)
  }

  // Where to send the user after a successful sign-in. Set by proxy.ts when it
  // bounces an unauthenticated visit to a protected page (?next=/customize),
  // so logging in returns them there instead of always landing on /app.
  // Read directly from window.location rather than useSearchParams() so this
  // page can stay statically prerendered (useSearchParams needs a Suspense
  // boundary; this value is only needed inside event handlers, not on render).
  // Only a same-origin path is honoured — anyone can craft this link.
  function getSafeNext(): string {
    return safeNextPath(new URLSearchParams(window.location.search).get('next'))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    // The submit button is disabled while loading, but Enter in a field still
    // submits the form — repeated presses were tripping Supabase's rate limit.
    if (loading || socialLoading) return
    if (!email.trim() || !password) {
      setError('Enter your email and password.')
      return
    }
    setLoading(true)
    setError(null)

    const supabase = createClient()
    const safeNext = getSafeNext()

    if (mode === 'login') {
      const { error: err } = await supabase.auth.signInWithPassword({ email, password })
      if (err) {
        setError(friendlyError(err.code, err.message))
        setLoading(false)
        return
      }
      router.refresh()
      router.push(safeNext)
      return
    }

    // signup
    const { data, error: err } = await supabase.auth.signUp({
      email,
      password,
      options: {
        // Used when email confirmation is ON — Supabase sends a link back to this route
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`,
      },
    })

    if (err) {
      setError(friendlyError(err.code, err.message))
      setLoading(false)
      return
    }

    if (data.session) {
      // Email confirmation is OFF — user is immediately signed in
      router.refresh()
      router.push(safeNext)
      return
    }

    // Email confirmation is ON — session is null until the user clicks the link. That
    // opens a new tab, which finds the CV even when this one is asleep or closed.
    if (afterTry) setLocked(await lockVisitor(afterTry, email))
    setCheckInbox(true)
    setLoading(false)
  }

  async function handleOAuth(provider: 'google' | 'github') {
    setSocialLoading(provider)
    setError(null)
    const supabase = createClient()
    const { error: err } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        // Supabase redirects here after exchanging the OAuth code.
        // This URL must be in: Supabase Dashboard → Auth → URL Configuration → Redirect URLs
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(getSafeNext())}`,
      },
    })
    // If we reach this point the browser redirect didn't fire — provider not
    // configured in Supabase, or some other immediate error.
    if (err) {
      setError(`Could not sign in with ${provider === 'google' ? 'Google' : 'GitHub'}. Please try email instead.`)
      setSocialLoading(null)
    }
    // On success the browser navigates away — no cleanup needed.
  }

  // ─── "Reset link sent" screen ───────────────────────────────────────────────
  if (resetSent) {
    return (
      <main className="authPage" id="content">
        <div className="authCard">
          <Wordmark href="/" className="authWordmark authWordmarkLink" />
          <p className="authEyebrow">Password reset</p>
          <h1 className="authTitle">Check your inbox</h1>
          <p className="authMuted">
            If an account exists for <strong className="authStrong">{email}</strong>, we&apos;ve sent a
            link to choose a new password. It expires after a short while, so use it soon.
          </p>
          <button
            className="authLinkBtn"
            type="button"
            onClick={() => { setResetSent(false); setMode('login') }}
          >
            Back to sign in
          </button>
        </div>
      </main>
    )
  }

  // ─── "Check your inbox" screen ──────────────────────────────────────────────
  if (checkInbox) {
    return (
      <main className="authPage" id="content">
        <div className="authCard">
          <Wordmark href="/" className="authWordmark authWordmarkLink" />
          <p className="authEyebrow">One more step</p>
          <h1 className="authTitle">Check your inbox</h1>
          <p className="authMuted">
            We sent a confirmation link to <strong className="authStrong">{email}</strong>.
            Click it to activate your account and sign in.{locked ? ' Open it in this browser, and your CV comes with you.' : afterTry ? ' Keep this page open: your CV waits here.' : ''}
          </p>
          <button
            className="authLinkBtn"
            onClick={() => { setCheckInbox(false); setMode('login') }}
          >
            Back to sign in
          </button>
        </div>
      </main>
    )
  }

  // ─── Main form ──────────────────────────────────────────────────────────────
  return (
    <main className="authPage" id="content">
      <div className="authCard">
        <Wordmark href="/" className="authWordmark authWordmarkLink" />
        <h1 className="authTitle">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
        <p className="authMuted">
          {mode === 'login' ? SIGN_IN_INTRO : afterTry ? SIGN_UP_AFTER_TRY : SIGN_UP_INTRO}
        </p>

        {/* Mode toggle */}
        <div className="authToggle" role="group" aria-label="Sign in or create an account">
          <button
            className={mode === 'login' ? 'active' : ''}
            onClick={() => switchMode('login')}
            type="button"
            aria-pressed={mode === 'login'}
          >
            Sign in
          </button>
          <button
            className={mode === 'signup' ? 'active' : ''}
            onClick={() => switchMode('signup')}
            type="button"
            aria-pressed={mode === 'signup'}
          >
            Create account
          </button>
        </div>

        {/* One tap on a phone, so it comes before the typing. */}
        <div className="authSocialRow">
          <button
            type="button"
            onClick={() => handleOAuth('google')}
            disabled={loading || socialLoading !== null}
            className="authSocialBtn wide"
          >
            {socialLoading === 'google' ? 'Redirecting…' : 'Continue with Google'}
          </button>
          <button
            type="button"
            onClick={() => handleOAuth('github')}
            disabled={loading || socialLoading !== null}
            className="authSocialBtn"
            aria-label="Continue with GitHub"
          >
            {socialLoading === 'github' ? 'Redirecting…' : 'GitHub'}
          </button>
        </div>

        <div className="authDivider">
          <span className="authDividerLine" />
          <span className="authDividerText">or use your email</span>
          <span className="authDividerLine" />
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <label className="authLabel">
            Email
            <Input
              variant="auth"
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
              autoComplete="email"
            />
          </label>

          <div className="authLabelRow">
            <label className="authLabel" htmlFor="password">Password</label>
            {mode === 'login' && (
              <button
                type="button"
                className="authLinkBtn authForgot"
                onClick={handleForgotPassword}
                disabled={loading || resetLoading}
              >
                {resetLoading ? 'Sending reset link…' : 'Forgot password?'}
              </button>
            )}
          </div>
          <label className="authLabel">
            <div className="authPasswordWrap">
              <Input
                id="password"
                variant="auth"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={mode === 'signup' ? 8 : undefined}
                aria-describedby={mode === 'signup' ? 'password-help' : undefined}
              />
              <button
                type="button"
                className="authEyeBtn"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword(p => !p)}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </label>
          {mode === 'signup' && (
            <p id="password-help" className="authHelp">At least 8 characters.</p>
          )}

          {error && (
            <StatusText role="alert" className="msgBelow">{error}</StatusText>
          )}

          <Button
            type="submit"
            disabled={loading}
            block
            className="authSubmit"
          >
            {loading
              ? (mode === 'login' ? 'Signing in…' : 'Creating account…')
              : (mode === 'login' ? 'Sign in' : 'Create account')}
          </Button>
        </form>

        <p className="authFootnote authMuted authLegal" data-auth-legal>
          By continuing you agree to the <Link href="/terms">terms of use</Link> and the{' '}
          <Link href="/privacy">privacy notice</Link>.
        </p>
      </div>
    </main>
  )
}
