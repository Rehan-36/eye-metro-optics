import { useState, type FormEvent, type InputHTMLAttributes } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import { isFirebaseConfigured } from '@/lib/firebase';
import { isValidTenDigitMobile, validPassword } from '@/lib/auth';
import { WHATSAPP_URL } from '@/lib/showroom-contact';

type Mode = 'login' | 'register' | 'reset' | 'admin-reset';

const inputClass =
  'h-11 w-full rounded-xl border border-ivory-300 bg-white px-4 text-sm text-charcoal-950 placeholder:text-charcoal-400 focus:border-bronze-600 focus:outline-none focus:ring-2 focus:ring-bronze-600/15';

function PasswordField({ label, className, ...inputProps }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false);
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-charcoal-800">{label}</span>
      <span className="relative block">
        <input
          {...inputProps}
          className={`${inputClass} pr-12 ${className ?? ''}`}
          type={visible ? 'text' : 'password'}
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-r-xl text-charcoal-500 hover:text-charcoal-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-bronze-600"
          aria-label={visible ? 'Hide password' : 'Show password'}
          title={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
        >
          {visible ? <Eye aria-hidden="true" className="h-4 w-4" /> : <EyeOff aria-hidden="true" className="h-4 w-4" />}
        </button>
      </span>
    </label>
  );
}

export function LoginPage({ adminOnly = false }: { adminOnly?: boolean }) {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    login,
    register,
    requestPasswordReset,
    requestAdminPasswordReset,
    profile,
    loading: authLoading,
    error: authError,
    clearError,
  } = useAuth();
  const locationState = location.state as { notice?: string; from?: string } | null;
  const [mode, setMode] = useState<Mode>('login');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fullNameTouched, setFullNameTouched] = useState(false);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [resetEmailTouched, setResetEmailTouched] = useState(false);
  const isProfileAdmin = profile?.role.toLowerCase() === 'admin';
  const allowCustomerFlows = !adminOnly && !authLoading && !isProfileAdmin;
  const isAdminAccount = adminOnly || isProfileAdmin;
  const canRecoverPassword = isAdminAccount || allowCustomerFlows;
  const showBackToLogin = (mode === 'reset' && allowCustomerFlows) || mode === 'admin-reset';
  const phoneValue = mode === 'login' ? identity : phone;
  const needsPhone = ['register', 'reset'].includes(mode);
  const isAdminEmailField = mode === 'admin-reset';
  const phoneError = needsPhone && phoneTouched && !isValidTenDigitMobile(phoneValue)
    ? phoneValue
      ? 'Enter a valid 10-digit Indian mobile number starting with 6–9.'
      : 'Enter your 10-digit Indian mobile number.'
    : '';
  const identifierError = mode === 'login' && phoneTouched
    ? (() => {
        const value = identity.trim();
        if (!value) return 'Enter your 10-digit phone number or real email address.';
        if (/^[0-9]+$/.test(value) && !isValidTenDigitMobile(value)) {
          return 'Enter a valid 10-digit Indian mobile number starting with 6–9.';
        }
        if (!/^[0-9]{10}$/.test(value) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
          return 'Enter a valid 10-digit phone number or real email address.';
        }
        return '';
      })()
    : '';
  const resetIdentifierError = mode === 'reset' && resetEmailTouched
    ? (resetIdentifier.trim()
      ? (/^[0-9]{10}$/.test(resetIdentifier.trim()) && isValidTenDigitMobile(resetIdentifier.trim()))
        || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resetIdentifier.trim())
        ? ''
        : 'Enter a valid 10-digit phone number or real email address.'
      : 'Enter your 10-digit phone number or real email address.')
    : '';

  const switchMode = (next: Mode) => {
    clearError();
    setError('');
    setMessage('');
    if (next === 'reset') setResetIdentifier(identity.trim());
    setPhoneTouched(false);
    setResetEmailTouched(false);
    setMode(next);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setMessage('');
    if (mode === 'register') {
      setFullNameTouched(true);
      setPhoneTouched(true);
      setEmailTouched(true);
      setPasswordTouched(true);
      if (
        fullName.trim().length < 2
        || !isValidTenDigitMobile(phone)
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
      ) return;
      if (!password) {
        setError('Password is required.');
        return;
      }
    }
    if (mode === 'login') {
      const value = identity.trim();
      if (!(/^[0-9]{10}$/.test(value) && isValidTenDigitMobile(value))
        && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        setPhoneTouched(true);
        return;
      }
    }
    if (mode === 'reset') {
      setResetEmailTouched(true);
      if (!(/^[0-9]{10}$/.test(resetIdentifier.trim()) && isValidTenDigitMobile(resetIdentifier.trim()))
        && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resetIdentifier.trim())) return;
    }
    setBusy(true);
    try {
      if (mode === 'register') {
        if (password !== confirmPassword) throw new Error('Passwords do not match.');
        if (!validPassword(password)) {
          throw new Error('Password must be at least 6 characters.');
        }
        setMessage(await register({ fullName, phone, password, email }));
        setPassword('');
        setConfirmPassword('');
        setPhoneTouched(false);
        setMode('login');
      } else if (mode === 'login') {
        const loginIdentity = identity.trim();
        if (!password) throw new Error('Enter your password.');
        const signedInProfile = await login({ identity: loginIdentity, password, adminOnly });
        if (signedInProfile.role === 'ADMIN') {
          navigate('/admin', { replace: true });
        } else {
          navigate('/', { replace: true });
        }
      } else if (mode === 'admin-reset') {
        if (!isFirebaseConfigured) throw new Error('Firebase is not configured. See the setup guide.');
        const email = identity.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new Error('Enter the administrator email address used to sign in.');
        }
        setMessage(await requestAdminPasswordReset({ email }));
      } else {
        setMessage(await requestPasswordReset({ identifier: resetIdentifier }));
        setResetIdentifier('');
        setResetEmailTouched(false);
      }
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const title = mode === 'admin-reset'
    ? 'Reset administrator password'
    : adminOnly
      ? 'Administrator sign in'
      : mode === 'register'
      ? 'Create your account'
      : mode === 'reset' ? 'Reset password' : 'Welcome back';

  return (
    <div className="container-editorial py-12 sm:py-16">
      <section className={`mx-auto max-w-lg rounded-3xl border border-ivory-300 bg-white p-6 pb-8 shadow-subtle sm:p-9 ${
        mode === 'register' ? 'max-h-[calc(100dvh-10rem)] overflow-y-auto overscroll-contain sm:max-h-none sm:overflow-visible' : ''
      }`}>
        <p className="text-center text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">
          Eye Metro Optics
        </p>
        <h1 className="font-display mt-2 text-center text-3xl font-semibold text-charcoal-950 sm:text-4xl">
          {title}
        </h1>
        <p className="mt-2 text-center text-sm text-charcoal-600">
          {mode === 'register'
            ? 'Create your account with your name, phone number, email, and password.'
            : mode === 'admin-reset'
            ? 'Request a password reset link for the administrator email used to sign in.'
              : mode === 'reset'
              ? 'Enter your 10-digit phone number and registered recovery email. Firebase will send a reset link if the email belongs to this account.'
              : adminOnly
              ? 'Sign in with the administrator phone number and password.'
                : 'Sign in with your registered phone number and password.'}
        </p>
        {locationState?.notice ? (
          <p role="alert" className="mt-4 rounded-xl bg-bronze-100 px-4 py-3 text-center text-sm font-medium text-charcoal-800">
            {locationState.notice}
          </p>
        ) : null}

        {allowCustomerFlows && (mode === 'login' || mode === 'register') ? (
          <div className="mt-7 grid grid-cols-2 rounded-full bg-ivory-100 p-1">
            {(['login', 'register'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => switchMode(tab)}
                className={`rounded-full py-2.5 text-sm font-semibold transition ${
                  mode === tab
                    ? 'bg-charcoal-900 text-white shadow-sm'
                    : 'text-charcoal-600 hover:text-charcoal-950'
                }`}
              >
                {tab === 'login' ? 'Login' : 'Register'}
              </button>
            ))}
          </div>
        ) : showBackToLogin ? (
          <button
            type="button"
            onClick={() => switchMode('login')}
            className="mt-5 text-sm font-medium text-bronze-700 hover:underline"
          >
            Back to Login
          </button>
        ) : null}

        <form noValidate onSubmit={submit} className="mt-6 space-y-4 pb-2">
          {mode === 'register' ? (
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-charcoal-800">Full Name</span>
              <input
                autoComplete="name"
                aria-invalid={fullNameTouched && fullName.trim().length < 2}
                className={`${inputClass} ${fullNameTouched && fullName.trim().length < 2 ? 'border-red-500 focus:border-red-600 focus:ring-red-100' : ''}`}
                maxLength={80}
                minLength={2}
                onBlur={() => setFullNameTouched(true)}
                onChange={(event) => {
                  setFullName(event.target.value);
                  setFullNameTouched(false);
                }}
                placeholder="Enter your name"
                required
                value={fullName}
              />
              {fullNameTouched && fullName.trim().length < 2 ? (
                <span role="alert" className="block text-xs text-red-700">
                  {fullName.trim() ? 'Full name must be at least 2 characters.' : 'Full name is required.'}
                </span>
              ) : null}
            </label>
          ) : null}
          {mode === 'register' ? (
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-charcoal-800">Phone Number</span>
              <input
                autoComplete="tel"
                aria-describedby={phoneError ? 'customer-phone-error' : undefined}
                aria-invalid={Boolean(phoneError)}
                className={`${inputClass} ${phoneError ? 'border-red-500 focus:border-red-600 focus:ring-red-100' : ''}`}
                inputMode="tel"
                maxLength={10}
                onBlur={() => setPhoneTouched(true)}
                onChange={(event) => {
                  setPhone(event.target.value.replace(/\D/g, '').slice(0, 10));
                  setPhoneTouched(false);
                }}
                onInvalid={() => setPhoneTouched(true)}
                pattern="[6-9][0-9]{9}"
                placeholder="10-digit mobile number"
                required
                type="tel"
                value={phone}
              />
              {phoneError ? <span id="customer-phone-error" role="alert" className="block text-xs text-red-700">{phoneError}</span> : null}
            </label>
          ) : null}
          {mode === 'register' ? (
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-charcoal-800">Email Address</span>
              <input
                autoComplete="email"
                aria-invalid={emailTouched && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())}
                aria-describedby={emailTouched && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? 'registration-email-error' : undefined}
                className={`${inputClass} ${emailTouched && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? 'border-red-500 focus:border-red-600 focus:ring-red-100' : ''}`}
                maxLength={254}
                onBlur={() => setEmailTouched(true)}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setEmailTouched(false);
                }}
                placeholder="you@example.com"
                required
                type="email"
                value={email}
              />
              {emailTouched && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? (
                <span id="registration-email-error" role="alert" className="block text-xs text-red-700">
                  {email.trim() ? 'Enter a valid email address.' : 'Email address is required.'}
                </span>
              ) : null}
            </label>
          ) : null}
          {mode === 'reset' ? (
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-charcoal-800">Phone Number or Email</span>
              <input
                autoComplete="username"
                aria-describedby={resetIdentifierError ? 'reset-identifier-error' : undefined}
                aria-invalid={Boolean(resetIdentifierError)}
                className={`${inputClass} ${resetIdentifierError ? 'border-red-500 focus:border-red-600 focus:ring-red-100' : ''}`}
                maxLength={254}
                onBlur={() => setResetEmailTouched(true)}
                onChange={(event) => {
                  const value = event.target.value;
                  const phoneLike = /^[\d\s()+-]*$/.test(value);
                  setResetIdentifier(phoneLike ? value.replace(/\D/g, '').slice(0, 10) : value);
                  setResetEmailTouched(false);
                }}
                placeholder="10-digit mobile number or email"
                required
                type="text"
                value={resetIdentifier}
              />
              {resetIdentifierError ? <span id="reset-identifier-error" role="alert" className="block text-xs text-red-700">{resetIdentifierError}</span> : null}
            </label>
          ) : null}
          {mode === 'login' || mode === 'admin-reset' ? (
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-charcoal-800">
                {isAdminEmailField ? 'Administrator Email' : 'Phone Number or Email'}
              </span>
              <input
                autoComplete={isAdminEmailField ? 'username' : 'tel'}
                aria-describedby={!isAdminEmailField && identifierError ? 'customer-identifier-error' : undefined}
                aria-invalid={!isAdminEmailField && Boolean(identifierError)}
                className={`${inputClass} ${!isAdminEmailField && identifierError ? 'border-red-500 focus:border-red-600 focus:ring-red-100' : ''}`}
                inputMode={isAdminEmailField ? 'email' : 'text'}
                maxLength={254}
                onBlur={() => {
                  if (!isAdminEmailField) setPhoneTouched(true);
                }}
                onChange={(event) => {
                  const value = event.target.value;
                  const phoneLike = /^[\d\s()+-]*$/.test(value);
                  setIdentity(phoneLike ? value.replace(/\D/g, '').slice(0, 10) : value);
                  if (!isAdminEmailField) setPhoneTouched(false);
                }}
                onInvalid={() => {
                  if (!isAdminEmailField) setPhoneTouched(true);
                }}
                placeholder={isAdminEmailField ? 'admin@example.com' : '10-digit mobile number or email'}
                required
                type={isAdminEmailField ? 'email' : 'text'}
                value={identity}
              />
              {!isAdminEmailField && identifierError ? <span id="customer-identifier-error" role="alert" className="block text-xs text-red-700">{identifierError}</span> : null}
            </label>
          ) : null}
          {mode === 'login' || mode === 'register' ? (
            <PasswordField
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              className={mode === 'register' && passwordTouched && !password ? 'border-red-500' : ''}
              label="Password"
              maxLength={128}
              minLength={mode === 'login' ? 1 : 6}
              onBlur={() => setPasswordTouched(true)}
              onChange={(event) => {
                setPassword(event.target.value);
                setPasswordTouched(false);
              }}
              required
              value={password}
            />
          ) : null}
          {mode === 'register' && passwordTouched && password.length < 6 ? (
            <p role="alert" className="text-xs text-red-700">
              {password ? 'Password must be at least 6 characters.' : 'Password is required.'}
            </p>
          ) : null}
          {mode === 'register' ? (
            <PasswordField
              autoComplete="new-password"
              label="Confirm Password"
              maxLength={128}
              minLength={6}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
              value={confirmPassword}
            />
          ) : null}
          {error || authError ? (
            <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error || authError}</p>
          ) : null}
          {message ? (
            <p role="status" className="rounded-xl bg-sage-100 px-4 py-3 text-sm text-sage-800">
              {message}
            </p>
          ) : null}
          <Button className="w-full shrink-0" disabled={busy} size="lg" type="submit">
            {busy
              ? 'Please wait...'
              : mode === 'register'
                ? 'Create Account'
                : mode === 'reset'
                  ? 'Send Reset Link'
                    : mode === 'admin-reset'
                      ? 'Send Reset Email'
                    : 'Login'}
          </Button>
        </form>

        {canRecoverPassword && mode === 'login' ? (
          <button
            type="button"
            onClick={() => switchMode(isAdminAccount ? 'admin-reset' : 'reset')}
            className="mt-4 block w-full text-center text-sm text-charcoal-600 hover:text-bronze-700"
          >
            Forgot Password?
          </button>
        ) : null}
        {mode === 'admin-reset' ? (
          <p className="mt-4 text-center text-sm text-charcoal-600">
            If the administrator account exists for the email used to sign in, a reset link will be sent.
          </p>
        ) : null}
        {allowCustomerFlows && mode === 'reset' ? (
          <a
            className="mt-4 block text-center text-sm font-medium text-sage-800 hover:underline"
            href={`${WHATSAPP_URL}?text=${encodeURIComponent('Hello Eye Metro Optics, I need help resetting the password for my customer account.')}`}
            rel="noreferrer"
            target="_blank"
          >
            Need help now? Contact showroom WhatsApp
          </a>
        ) : null}
        <p className="mt-6 border-t border-ivory-200 pt-5 text-center text-xs leading-relaxed text-charcoal-500">
          By creating an account, you agree to use this service for showroom bookings and orders. <Link className="text-bronze-700 hover:underline" to="/">Return to Home</Link>
        </p>
      </section>
    </div>
  );
}
