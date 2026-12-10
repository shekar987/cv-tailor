// Source-code checks for the password field accessibility additions on the
// login/signup page. The component uses next/navigation and the Supabase
// client, so static-markup rendering isn't practical; readFileSync checks
// follow the pattern established in tests/firstRunPath.test.ts.
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const src = readFileSync(
  new URL('../src/app/auth/login/page.tsx', import.meta.url),
  'utf8'
);

describe('authForm — password field accessibility (JH-11)', () => {
  it('has id="password-help" on the helper element', () => {
    assert.match(src, /id="password-help"/, 'id="password-help" not in source');
  });

  it('has helper text "At least 8 characters."', () => {
    assert.match(src, /At least 8 characters\./, 'helper text missing from source');
  });

  it('has aria-describedby="password-help" gated on signup mode', () => {
    assert.match(
      src,
      /aria-describedby=\{mode === ['"]signup['"] \? ['"]password-help['"]/,
      'aria-describedby not gated on signup mode'
    );
  });

  it('has minLength={8} gated on signup mode', () => {
    assert.match(
      src,
      /minLength=\{mode === ['"]signup['"] \? 8/,
      'minLength not gated on signup mode'
    );
  });

  it('renders type="text" when showPassword is true', () => {
    assert.match(
      src,
      /type=\{showPassword \? ['"]text['"] : ['"]password['"]\}/,
      'type toggle not found in source'
    );
  });

  it('has toggle button with aria-label driven by showPassword', () => {
    assert.match(src, /Show password/, '"Show password" label missing');
    assert.match(src, /Hide password/, '"Hide password" label missing');
    assert.match(src, /aria-label=\{showPassword/, 'aria-label not driven by showPassword');
  });

  it('no longer uses "At least 8 characters" as a placeholder', () => {
    assert.doesNotMatch(
      src,
      /placeholder=\{mode === ['"]signup['"].*At least 8/,
      'old placeholder text still present — replace with helper <p>'
    );
  });
});

describe('authForm — signed-in redirect (JH-12)', () => {
  it('calls getSession() on mount to detect an existing session', () => {
    assert.match(src, /getSession\(\)/, 'getSession() not found — add signed-in redirect useEffect');
  });

  it('calls router.replace to redirect a signed-in user', () => {
    assert.match(src, /router\.replace/, 'router.replace not found — add signed-in redirect useEffect');
  });
});
