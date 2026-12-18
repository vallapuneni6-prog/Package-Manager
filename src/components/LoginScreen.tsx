import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Scissors,
} from 'lucide-react';
import {
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  User,
} from 'firebase/auth';
import { auth, FIREBASE_PROJECT_ID } from '../firebase';
import { UserRole } from '../types/salon';

interface LoginScreenProps {
  preferredRole: UserRole;
  onSelectPreferredRole: (role: UserRole) => void;
  unauthorizedUser: User | null;
  authError: string;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  preferredRole,
  onSelectPreferredRole,
  unauthorizedUser,
  authError,
}) => {
  const [imageFailed, setImageFailed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [localError, setLocalError] = useState('');
  const [resetNotice, setResetNotice] = useState('');

  // Email & Password credential state (for both Managers & Owners)
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleRoleSwitch = (nextRole: UserRole) => {
    onSelectPreferredRole(nextRole);
    setLocalError('');
    setResetNotice('');
  };

  const handleEmailPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const roleLabel = preferredRole === 'owner' ? 'owner' : 'manager';
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setLocalError(`Enter your registered ${roleLabel} Email ID.`);
      return;
    }
    if (!passwordInput) {
      setLocalError(`Enter your ${roleLabel} password.`);
      return;
    }

    setIsSubmitting(true);
    setLocalError('');
    setResetNotice('');
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, passwordInput);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setLocalError(
          preferredRole === 'owner'
            ? 'Invalid Email ID or Password. If you previously used Google sign-in, click "Set / Reset Password" to set an owner password.'
            : 'Invalid manager Email ID or Password.'
        );
      } else if (code === 'auth/operation-not-allowed') {
        setLocalError(
          `Email/Password sign-in must be enabled in Firebase Console (${FIREBASE_PROJECT_ID}) under Authentication > Sign-in method.`
        );
      } else if (code === 'auth/too-many-requests') {
        setLocalError('Too many failed attempts. Please wait a moment and try again.');
      } else {
        setLocalError(
          err instanceof Error ? err.message : 'Unable to sign in. Please check your credentials.'
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePasswordReset = async () => {
    if (isSendingReset || isSubmitting) return;
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setLocalError('Enter your Email ID above first, then click Set / Reset Password.');
      return;
    }

    setIsSendingReset(true);
    setLocalError('');
    setResetNotice('');
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setResetNotice(
        `Password setup/reset email sent to ${cleanEmail}. Check your inbox (and spam folder) to set a password, then sign in here.`
      );
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/user-not-found') {
        setLocalError('No Firebase account found for that Email ID.');
      } else if (code === 'auth/invalid-email') {
        setLocalError('Enter a valid Email ID.');
      } else {
        setLocalError(
          err instanceof Error ? err.message : 'Unable to send password reset email.'
        );
      }
    } finally {
      setIsSendingReset(false);
    }
  };

  const handleSignOutSwitch = async () => {
    setLocalError('');
    setResetNotice('');
    await signOut(auth);
  };

  const displayError = localError || authError;

  return (
    <div className="min-h-screen bg-[#faf8fc] flex flex-col lg:flex-row">
      {/* Left Visual Column */}
      <div className="relative lg:w-5/12 min-h-[260px] lg:min-h-screen bg-naturals-950 overflow-hidden shrink-0">
        {!imageFailed ? (
          <img
            src="/src/assets/images/salon_studio_interior_1797492219229.jpg"
            alt="Minimalist luxury salon reception and styling stations"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-naturals-950 via-naturals-900 to-naturals-800 flex items-center justify-center">
            <Scissors className="w-16 h-16 text-naturals-300/40" aria-hidden="true" />
          </div>
        )}
        <div
          className="absolute inset-0 bg-gradient-to-t from-naturals-950/90 via-naturals-950/40 to-naturals-900/25"
          aria-hidden="true"
        />
        <div className="relative z-10 h-full flex flex-col justify-between p-8 lg:p-12 text-white">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-naturals-700 text-white">
              <Scissors className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="font-display text-lg font-semibold tracking-tight whitespace-nowrap">
              Naturals Salon
            </span>
          </div>

          <div className="max-w-md pt-12 lg:pt-0">
            <p className="text-xs font-medium text-naturals-200 tracking-wide mb-2">
              Studio Operations & Package Ledger
            </p>
            <h1 className="font-display text-2xl lg:text-3xl font-semibold leading-tight text-white [text-wrap:balance]">
              Fast customer lookup at the desk, complete package analytics for ownership.
            </h1>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              Owners and managers sign in directly with Email ID and Password credentials.
            </p>
          </div>
        </div>
      </div>

      {/* Right Login Column */}
      <div className="flex-1 flex items-center justify-center px-6 py-12 lg:px-16">
        <div className="w-full max-w-md">
          <div className="mb-7">
            <p className="text-xs font-medium text-slate-500 mb-1.5">
              Naturals · Madinaguda
            </p>
            <h2 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
              Sign in to Salon Package Manager
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Select your role and enter your credentials to continue.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
            {unauthorizedUser ? (
              <div className="space-y-4">
                <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="text-sm text-amber-900 space-y-1">
                    <p className="font-semibold">Account Not Authorized</p>
                    <p className="text-xs leading-relaxed text-amber-800">
                      Signed in as <span className="font-mono font-medium">{unauthorizedUser.email}</span>. Use an authorized Owner or Manager Email ID and Password.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSignOutSwitch}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-sm font-medium rounded-lg transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  Sign Out & Switch Account
                </button>
              </div>
            ) : (
              <>
                {/* Role Selector */}
                <div>
                  <span className="block text-xs font-medium text-slate-500 mb-2">
                    Sign in as
                  </span>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-naturals-50 rounded-lg border border-naturals-200/80">
                    <button
                      type="button"
                      onClick={() => handleRoleSwitch('manager')}
                      className={`py-2 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        preferredRole === 'manager'
                          ? 'bg-white text-naturals-800 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Salon Manager
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRoleSwitch('owner')}
                      className={`py-2 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        preferredRole === 'owner'
                          ? 'bg-white text-naturals-800 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Salon Owner
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    {preferredRole === 'manager'
                      ? 'Enter the Manager Email ID and Password created by a Salon Owner.'
                      : 'Enter your Salon Owner Email ID and Password for analytics and team controls.'}
                  </p>
                </div>

                {displayError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
                  >
                    {displayError}
                  </div>
                )}

                {resetNotice && (
                  <div
                    role="status"
                    className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{resetNotice}</span>
                  </div>
                )}

                <form onSubmit={handleEmailPasswordLogin} className="space-y-4">
                  <div>
                    <label
                      htmlFor="staff-email"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Email ID
                    </label>
                    <div className="relative">
                      <Mail
                        className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="staff-email"
                        type="email"
                        value={emailInput}
                        onChange={(e) => {
                          setEmailInput(e.target.value);
                          if (localError) setLocalError('');
                          if (resetNotice) setResetNotice('');
                        }}
                        autoComplete="email"
                        placeholder={
                          preferredRole === 'owner'
                            ? 'owner@naturals.salon'
                            : 'manager@naturals.salon'
                        }
                        className="w-full pl-10 pr-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="staff-password"
                        className="block text-sm font-medium text-slate-700"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={handlePasswordReset}
                        disabled={isSendingReset || isSubmitting}
                        className="text-xs font-medium text-naturals-700 hover:text-naturals-800 hover:underline cursor-pointer disabled:opacity-50"
                      >
                        {isSendingReset ? 'Sending...' : 'Set / Reset Password'}
                      </button>
                    </div>
                    <div className="relative">
                      <Lock
                        className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="staff-password"
                        type={showPassword ? 'text' : 'password'}
                        value={passwordInput}
                        onChange={(e) => {
                          setPasswordInput(e.target.value);
                          if (localError) setLocalError('');
                        }}
                        autoComplete="current-password"
                        placeholder="Enter password"
                        className="w-full pl-10 pr-10 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-md focus-visible:outline-2 focus-visible:outline-naturals-700"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-naturals-700 hover:bg-naturals-800 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-naturals-700 cursor-pointer"
                  >
                    {isSubmitting && (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    )}
                    <span>
                      {isSubmitting
                        ? 'Signing In...'
                        : preferredRole === 'owner'
                        ? 'Sign In as Owner'
                        : 'Sign In as Manager'}
                    </span>
                  </button>
                </form>
              </>
            )}
          </div>

          <p className="mt-5 text-xs text-slate-500 text-center">
            Both Manager and Owner views sync live with your cloud Firestore database.
          </p>
        </div>
      </div>
    </div>
  );
};
