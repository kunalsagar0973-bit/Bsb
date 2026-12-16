import React, { useEffect, useRef, useState } from 'react';
import { Check, Eye, EyeOff, Loader2 } from 'lucide-react';
import {
  confirmNewPassword,
  exchangeAuthCallback,
  requestPasswordReset,
  signInEmail,
  signInWithGitHub,
  signInWithGoogle,
  signUpEmail,
} from '../lib/auth-client';
import { useApp } from '../context/AppContext';
import { BrandLockup } from '../components/BrandMark';
import { GitHubMark, GoogleMark } from '../components/IntegrationMark';
import {
  evaluatePasswordStrength,
  mapAuthError,
  validateAuthForm,
  type AuthFieldErrors,
  type AuthMode,
  type MappedAuthError,
} from '../shared/auth-validation';

function parseAuthParams(search: string, hash: string) {
  const sp = new URLSearchParams(search);
  const hp = new URLSearchParams(hash.replace(/^#/, ''));
  return {
    mode: sp.get('mode'),
    code: sp.get('code'),
    oobCode: sp.get('oobCode'),
    error: sp.get('error') || hp.get('error'),
    errorCode: sp.get('error_code') || hp.get('error_code'),
    errorDescription: sp.get('error_description') || hp.get('error_description'),
    type: sp.get('type') || hp.get('type'),
  };
}

function parseMode(path: string, search: string, hash: string): AuthMode {
  const p = parseAuthParams(search, hash);
  if (path === '/auth/reset-password' || p.mode === 'confirm-reset' || p.mode === 'resetPassword' || p.type === 'recovery') {
    return 'confirm-reset';
  }
  if (path === '/signup' || p.mode === 'signup') return 'signup';
  if (p.mode === 'reset') return 'reset';
  return 'signin';
}

export function LoginPage() {
  const { path, navigate, search, authBackend } = useApp();
  const [mode, setMode] = useState<AuthMode>(() => parseMode(path, search, window.location.hash));
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [loadingAction, setLoadingAction] = useState<'google' | 'github' | 'submit' | 'callback' | null>(null);
  const submittingRef = useRef(false);

  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [bannerError, setBannerError] = useState<MappedAuthError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [linkExpired, setLinkExpired] = useState(false);
  const [oobCode, setOobCode] = useState<string | null>(() => parseAuthParams(search, window.location.hash).oobCode);

  useEffect(() => {
    const params = parseAuthParams(search, window.location.hash);
    setOobCode(params.oobCode);
    setFieldErrors({});

    if (params.error || params.errorCode) {
      const code = params.errorCode || params.error || '';
      const isExpired = /expired|invalid|otp_expired|access_denied/i.test(`${code} ${params.errorDescription ?? ''}`);
      setLinkExpired(isExpired);
      setBannerError(
        mapAuthError({
          code,
          message: params.errorDescription
            ? params.errorDescription.replace(/\+/g, ' ')
            : 'The authentication link is invalid or has expired.',
        }),
      );
      setMode(path === '/auth/reset-password' ? 'confirm-reset' : 'signin');
      return;
    }

    setLinkExpired(false);
    setBannerError(null);
    setMode(parseMode(path, search, window.location.hash));

    // Handle Supabase PKCE callback / email confirmation / recovery code exchange
    if ((path === '/auth/callback' || path === '/auth/reset-password') && params.code) {
      let active = true;
      setLoadingAction('callback');
      void exchangeAuthCallback(params.code)
        .then(() => {
          if (!active) return;
          if (path === '/auth/reset-password' || params.type === 'recovery') {
            setMode('confirm-reset');
            setNotice('Reset link verified. Choose a strong new password below.');
          } else {
            navigate('/dashboard', true);
          }
        })
        .catch((err) => {
          if (!active) return;
          setLinkExpired(true);
          setBannerError(mapAuthError(err));
        })
        .finally(() => {
          if (active) setLoadingAction(null);
        });
      return () => {
        active = false;
      };
    }
  }, [navigate, path, search]);

  const busy = loadingAction !== null;
  const strength = evaluatePasswordStrength(password);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setFieldErrors({});
    setBannerError(null);
    setNotice(null);
    setTouched({});
    // Keep email & fullName preserved for smooth switching
    navigate(next === 'signup' ? '/signup' : next === 'signin' ? '/login' : `/login?mode=${next}`, true);
  };

  const runLiveValidation = (
    overrides?: Partial<{
      fullName: string;
      email: string;
      password: string;
      confirmPassword: string;
      acceptedTerms: boolean;
    }>,
    nextTouched?: Record<string, boolean>,
  ) => {
    const vals = { fullName, email, password, confirmPassword, acceptedTerms, ...overrides };
    const t = nextTouched ?? touched;
    const all = validateAuthForm(mode, vals);
    const filtered: AuthFieldErrors = {};
    (Object.keys(all) as Array<keyof AuthFieldErrors>).forEach((k) => {
      if (t[k]) filtered[k] = all[k];
    });
    setFieldErrors(filtered);
  };

  const markTouched = (field: keyof AuthFieldErrors) => {
    const next = { ...touched, [field]: true };
    setTouched(next);
    runLiveValidation(undefined, next);
  };

  const handleMappedError = (err: unknown) => {
    const mapped = mapAuthError(err);
    if (mapped.field === 'email') {
      setFieldErrors((prev) => ({ ...prev, email: mapped.message }));
      setTouched((prev) => ({ ...prev, email: true }));
    } else if (mapped.field === 'password') {
      setFieldErrors((prev) => ({ ...prev, password: mapped.message }));
      setTouched((prev) => ({ ...prev, password: true }));
    }
    setBannerError(mapped);
  };

  const handleOAuth = async (provider: 'google' | 'github') => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setLoadingAction(provider);
    setBannerError(null);
    setNotice(null);
    try {
      const res = provider === 'google' ? await signInWithGoogle() : await signInWithGitHub();
      if (!res.redirected) {
        navigate('/dashboard');
      }
    } catch (err) {
      handleMappedError(err);
    } finally {
      submittingRef.current = false;
      setLoadingAction(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    setBannerError(null);
    setNotice(null);

    const allTouched: Record<string, boolean> = {
      fullName: true,
      email: true,
      password: true,
      confirmPassword: true,
      acceptedTerms: true,
    };
    setTouched(allTouched);

    const errors = validateAuthForm(mode, { fullName, email, password, confirmPassword, acceptedTerms });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    submittingRef.current = true;
    setLoadingAction('submit');

    try {
      const cleanEmail = email.trim();
      if (mode === 'confirm-reset') {
        await confirmNewPassword(password, oobCode);
        setPassword('');
        setConfirmPassword('');
        setLinkExpired(false);
        setNotice('Your password has been updated. Sign in with your new password.');
        setMode('signin');
        navigate('/login?mode=signin', true);
        return;
      }

      if (mode === 'reset') {
        const res = await requestPasswordReset(cleanEmail);
        setNotice(
          res.message ||
            `If an account exists for ${cleanEmail}, a password reset link has been sent. Check your inbox and spam folder.`,
        );
        return;
      }

      if (mode === 'signup') {
        const result = await signUpEmail(cleanEmail, password, fullName.trim());
        if (result.requiresEmailConfirmation) {
          setNotice(
            `Account created. Open the verification link sent to ${cleanEmail} to activate your workspace, then sign in.`,
          );
          setMode('signin');
          return;
        }
        setNotice(
          result.verificationSent
            ? 'Account created. A verification email has been sent to your address — redirecting to console...'
            : 'Account created — redirecting to console...',
        );
      } else {
        await signInEmail(cleanEmail, password);
        setNotice('Signed in — opening your workspace...');
      }
      navigate('/dashboard');
    } catch (err) {
      handleMappedError(err);
    } finally {
      submittingRef.current = false;
      setLoadingAction(null);
    }
  };

  const strengthBarColors: Record<number, string> = {
    1: 'bg-red-500',
    2: 'bg-amber-400',
    3: 'bg-emerald-400/80',
    4: 'bg-emerald-400',
  };

  const strengthTextColors: Record<number, string> = {
    0: 'text-[#71717A]',
    1: 'text-red-400',
    2: 'text-amber-400',
    3: 'text-emerald-300',
    4: 'text-emerald-400',
  };

  const passwordsMatch = Boolean(password && confirmPassword && password === confirmPassword);

  return (
    <div className="relative min-h-screen bg-[#050507] text-[#FAFAFA] flex flex-col justify-between px-4 sm:px-6 py-8 sm:py-10 overflow-hidden">
      <div className="pointer-events-none absolute inset-0 architectural-grid-fade opacity-75" aria-hidden="true" />
      <div className="pointer-events-none absolute inset-0 bg-hero-mesh opacity-60" aria-hidden="true" />
      <div className="relative z-10 max-w-[1200px] w-full mx-auto flex items-center justify-between gap-4">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate('/');
          }}
        >
          <BrandLockup className="text-base" />
        </a>
        <div className="flex items-center gap-3">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
            className="text-xs text-[#A1A1AA] hover:text-white py-2 transition-colors"
          >
            Back to website
          </a>
        </div>
      </div>

      <div className="relative z-10 rgb-card w-full max-w-[440px] mx-auto my-10 sm:my-12 p-6 sm:p-8 bg-[#09090D]/95 border border-[#1E1E28] rounded-xl space-y-7">
        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-semibold text-white">
            {mode === 'signup'
              ? 'Create your workspace'
              : mode === 'signin'
              ? 'Sign in to VARKYRO'
              : mode === 'confirm-reset'
              ? linkExpired
                ? 'Reset link expired'
                : 'Set a new password'
              : 'Reset your password'}
          </h1>
          <p className="text-sm text-[#A1A1AA] leading-relaxed">
            {mode === 'signup'
              ? 'Start with 1,000 monthly sends in the isolated test sandbox.'
              : mode === 'signin'
              ? 'Access your workspaces, domains, API keys, and delivery logs.'
              : mode === 'confirm-reset'
              ? linkExpired
                ? 'This recovery link has expired or was already used. Request a fresh reset link below.'
                : 'Enter and confirm your new password (minimum 8 characters with letters and numbers).'
              : 'Enter the email attached to your account to receive a reset link.'}
          </p>
        </div>

        {loadingAction === 'callback' && (
          <div className="py-8 flex flex-col items-center justify-center gap-3 text-xs text-[#A1A1AA]">
            <Loader2 className="w-5 h-5 animate-spin text-white" />
            <span>Verifying authentication link...</span>
          </div>
        )}

        {mode !== 'reset' && mode !== 'confirm-reset' && loadingAction !== 'callback' && (
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleOAuth('google')}
              className="w-full min-h-[44px] py-2.5 px-4 bg-white text-[#050505] hover:bg-[#E4E4E7] disabled:opacity-60 text-sm font-semibold rounded-md transition-colors inline-flex items-center justify-center gap-2.5 cursor-pointer"
            >
              {loadingAction === 'google' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <GoogleMark className="w-4 h-4" />
              )}
              <span>{loadingAction === 'google' ? 'Connecting to Google...' : 'Continue with Google'}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleOAuth('github')}
              className="w-full min-h-[44px] py-2.5 px-4 bg-[#111113] text-white border border-[#26262B] hover:border-[#52525B] disabled:opacity-60 text-sm font-medium rounded-md transition-colors inline-flex items-center justify-center gap-2.5 cursor-pointer"
            >
              {loadingAction === 'github' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <GitHubMark className="w-4 h-4" />
              )}
              <span>{loadingAction === 'github' ? 'Connecting to GitHub...' : 'Continue with GitHub'}</span>
            </button>
            <div className="flex items-center gap-3 pt-3">
              <div className="h-px flex-1 bg-[#1D1D21]" />
              <span className="text-xs text-[#71717A]">or continue with email</span>
              <div className="h-px flex-1 bg-[#1D1D21]" />
            </div>
          </div>
        )}

        {bannerError && bannerError.field === 'general' && (
          <div
            role="alert"
            className="p-3.5 text-xs text-red-200 bg-red-950/30 border border-red-900/60 rounded-md leading-relaxed space-y-2"
          >
            <p>{bannerError.message}</p>
            {bannerError.actionHint === 'google' && (
              <button
                type="button"
                onClick={() => void handleOAuth('google')}
                className="text-white underline cursor-pointer"
              >
                Use Google Sign-In instead
              </button>
            )}
            {bannerError.actionHint === 'reset' && mode !== 'reset' && (
              <button
                type="button"
                onClick={() => switchMode('reset')}
                className="text-white underline cursor-pointer"
              >
                Reset password
              </button>
            )}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="p-3.5 text-xs text-emerald-200 bg-emerald-950/30 border border-emerald-900/60 rounded-md leading-relaxed"
          >
            {notice}
          </div>
        )}

        {loadingAction === 'callback' ? null : mode === 'confirm-reset' && linkExpired ? (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => switchMode('reset')}
              className="w-full min-h-[44px] py-2.5 px-4 text-sm font-semibold bg-white text-[#050505] hover:bg-[#E4E4E7] rounded-md transition-colors cursor-pointer"
            >
              Request a new reset link
            </button>
          </div>
        ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {mode === 'signup' && (
            <div className="space-y-1.5">
              <label htmlFor="auth-name" className="block text-xs font-medium text-[#D4D4D8]">
                Full name
              </label>
              <input
                id="auth-name"
                name="fullName"
                type="text"
                autoComplete="name"
                value={fullName}
                onChange={(e) => {
                  const val = e.target.value;
                  setFullName(val);
                  runLiveValidation({ fullName: val });
                }}
                onBlur={() => markTouched('fullName')}
                aria-invalid={Boolean(fieldErrors.fullName)}
                aria-describedby={fieldErrors.fullName ? 'auth-name-err' : undefined}
                placeholder="Kunal Sagar"
                className={`w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#050505] border rounded-md text-white placeholder:text-[#52525B] outline-none transition-colors ${
                  fieldErrors.fullName ? 'border-red-500/80' : 'border-[#242429] focus:border-white'
                }`}
              />
              {fieldErrors.fullName && (
                <p id="auth-name-err" role="alert" className="text-xs text-red-400">
                  {fieldErrors.fullName}
                </p>
              )}
            </div>
          )}

          {mode !== 'confirm-reset' && (
          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#D4D4D8]">
              Work email
            </label>
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => {
                const val = e.target.value;
                setEmail(val);
                if (bannerError?.field === 'email') setBannerError(null);
                runLiveValidation({ email: val });
              }}
              onBlur={() => markTouched('email')}
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? 'auth-email-err' : undefined}
              placeholder="you@company.com"
              className={`w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#050505] border rounded-md text-white placeholder:text-[#52525B] outline-none transition-colors ${
                fieldErrors.email ? 'border-red-500/80' : 'border-[#242429] focus:border-white'
              }`}
            />
            {fieldErrors.email && (
              <p id="auth-email-err" role="alert" className="text-xs text-red-400 leading-snug">
                {fieldErrors.email}{' '}
                {bannerError?.actionHint === 'signin' && (
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="text-white underline cursor-pointer ml-1"
                  >
                    Sign in
                  </button>
                )}
              </p>
            )}
          </div>
          )}

          {mode !== 'reset' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="auth-password" className="block text-xs font-medium text-[#D4D4D8]">
                  Password
                </label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPassword(val);
                    if (bannerError?.field === 'password') setBannerError(null);
                    runLiveValidation({ password: val });
                  }}
                  onBlur={() => markTouched('password')}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? 'auth-password-err' : mode === 'signup' ? 'auth-password-help' : undefined}
                  placeholder={mode === 'signup' ? 'Minimum 8 characters' : 'Enter your password'}
                  className={`w-full min-h-[44px] pl-3.5 pr-11 py-2.5 text-sm bg-[#050505] border rounded-md text-white placeholder:text-[#52525B] outline-none transition-colors ${
                    fieldErrors.password ? 'border-red-500/80' : 'border-[#242429] focus:border-white'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  className="absolute right-0.5 top-1/2 -translate-y-1/2 w-10 h-10 inline-flex items-center justify-center text-[#8B8B94] hover:text-white rounded-md cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {fieldErrors.password && (
                <p id="auth-password-err" role="alert" className="text-xs text-red-400 leading-snug">
                  {fieldErrors.password}{' '}
                  {bannerError?.actionHint === 'reset' && mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-white underline cursor-pointer ml-1"
                    >
                      Reset password
                    </button>
                  )}
                </p>
              )}

              {(mode === 'signup' || mode === 'confirm-reset') && password.length > 0 && (
                <div id="auth-password-help" className="pt-2 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#8B8B94]">Password strength</span>
                    <span className={`font-medium ${strengthTextColors[strength.score]}`}>
                      {strength.label}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
                    {[1, 2, 3, 4].map((seg) => (
                      <div
                        key={seg}
                        className={`h-1 rounded-sm transition-colors ${
                          strength.score >= seg ? strengthBarColors[strength.score] : 'bg-[#1D1D21]'
                        }`}
                      />
                    ))}
                  </div>
                  <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] pt-0.5">
                    {[
                      { ok: strength.rules.minLength, text: '8+ characters' },
                      { ok: strength.rules.hasLower && strength.rules.hasUpper, text: 'Upper & lowercase' },
                      { ok: strength.rules.hasNumber, text: 'At least one number' },
                      { ok: strength.rules.hasSymbol, text: 'Symbol (recommended)' },
                    ].map((rule) => (
                      <li
                        key={rule.text}
                        className={`flex items-center gap-1.5 ${rule.ok ? 'text-emerald-300' : 'text-[#71717A]'}`}
                      >
                        <Check className={`w-3 h-3 shrink-0 ${rule.ok ? 'opacity-100' : 'opacity-25'}`} />
                        <span>{rule.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {(mode === 'signup' || mode === 'confirm-reset') && (
            <>
              <div className="space-y-1.5">
                <label htmlFor="auth-confirm" className="block text-xs font-medium text-[#D4D4D8]">
                  Confirm password
                </label>
                <div className="relative">
                  <input
                    id="auth-confirm"
                    name="confirmPassword"
                    type={showConfirm ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      const val = e.target.value;
                      setConfirmPassword(val);
                      runLiveValidation({ confirmPassword: val });
                    }}
                    onBlur={() => markTouched('confirmPassword')}
                    aria-invalid={Boolean(fieldErrors.confirmPassword)}
                    aria-describedby={fieldErrors.confirmPassword ? 'auth-confirm-err' : undefined}
                    placeholder="Re-enter your password"
                    className={`w-full min-h-[44px] pl-3.5 pr-11 py-2.5 text-sm bg-[#050505] border rounded-md text-white placeholder:text-[#52525B] outline-none transition-colors ${
                      fieldErrors.confirmPassword
                        ? 'border-red-500/80'
                        : passwordsMatch
                        ? 'border-emerald-700/80 focus:border-emerald-400'
                        : 'border-[#242429] focus:border-white'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                    aria-pressed={showConfirm}
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 w-10 h-10 inline-flex items-center justify-center text-[#8B8B94] hover:text-white rounded-md cursor-pointer"
                  >
                    {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {fieldErrors.confirmPassword ? (
                  <p id="auth-confirm-err" role="alert" className="text-xs text-red-400">
                    {fieldErrors.confirmPassword}
                  </p>
                ) : passwordsMatch ? (
                  <p className="text-xs text-emerald-400 inline-flex items-center gap-1">
                    <Check className="w-3 h-3" />
                    <span>Passwords match</span>
                  </p>
                ) : null}
              </div>

              {mode === 'signup' && (
              <div className="space-y-1.5 pt-1">
                <label className="flex items-start gap-2.5 text-xs text-[#A1A1AA] cursor-pointer leading-relaxed">
                  <input
                    id="auth-terms"
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => {
                      const val = e.target.checked;
                      setAcceptedTerms(val);
                      runLiveValidation({ acceptedTerms: val }, { ...touched, acceptedTerms: true });
                    }}
                    aria-invalid={Boolean(fieldErrors.acceptedTerms)}
                    aria-describedby={fieldErrors.acceptedTerms ? 'auth-terms-err' : undefined}
                    className="mt-0.5 w-4 h-4 accent-white shrink-0"
                  />
                  <span>
                    I accept the{' '}
                    <a
                      href="/legal/terms"
                      onClick={(e) => {
                        e.preventDefault();
                        navigate('/legal/terms');
                      }}
                      className="text-white underline"
                    >
                      Terms of Service
                    </a>{' '}
                    and{' '}
                    <a
                      href="/legal/privacy"
                      onClick={(e) => {
                        e.preventDefault();
                        navigate('/legal/privacy');
                      }}
                      className="text-white underline"
                    >
                      Privacy Policy
                    </a>
                    .
                  </span>
                </label>
                {fieldErrors.acceptedTerms && (
                  <p id="auth-terms-err" role="alert" className="text-xs text-red-400">
                    {fieldErrors.acceptedTerms}
                  </p>
                )}
              </div>
              )}
            </>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[44px] py-2.5 px-4 text-sm font-semibold bg-[#1A1A1F] hover:bg-[#27272E] border border-[#34343C] text-white rounded-md transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {loadingAction === 'submit' && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {loadingAction === 'submit'
                ? mode === 'signup'
                  ? 'Creating workspace...'
                  : mode === 'signin'
                  ? 'Signing in...'
                  : mode === 'confirm-reset'
                  ? 'Updating password...'
                  : 'Sending reset link...'
                : mode === 'signup'
                ? 'Create account with email'
                : mode === 'signin'
                ? 'Sign in with email'
                : mode === 'confirm-reset'
                ? 'Update password'
                : 'Send password reset link'}
            </span>
          </button>
        </form>
        )}

        <div className="text-xs text-[#A1A1AA] space-y-2.5 border-t border-[#1D1D21] pt-5">
          {mode === 'signup' ? (
            <p>
              Already have an account?{' '}
              <button type="button" onClick={() => switchMode('signin')} className="text-white underline cursor-pointer">
                Sign in
              </button>
            </p>
          ) : mode === 'signin' ? (
            <p>
              Need a new workspace?{' '}
              <button type="button" onClick={() => switchMode('signup')} className="text-white underline cursor-pointer">
                Create account
              </button>
            </p>
          ) : (
            <p>
              Remembered your password?{' '}
              <button type="button" onClick={() => switchMode('signin')} className="text-white underline cursor-pointer">
                Back to sign in
              </button>
            </p>
          )}
          <p className="text-[#71717A] leading-relaxed">
            {authBackend === 'supabase'
              ? 'Identity backend: Supabase Auth (PKCE) for Email/Password, Google, and GitHub.'
              : 'Email and password accounts are verified directly against PostgreSQL with revocable sessions. Google and GitHub OAuth use Firebase Auth (or Supabase Auth when configured). Optional TOTP MFA is available inside Settings.'}
          </p>
        </div>
      </div>

      <div className="relative z-10 text-center text-xs text-[#71717A] px-2">
        Only Google and GitHub are enabled as OAuth login providers per the VARKYRO identity specification.
      </div>
    </div>
  );
}
