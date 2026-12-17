import React, { useState } from 'react';
import { AlertCircle, Loader2, LogOut, Scissors } from 'lucide-react';
import { signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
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
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [localError, setLocalError] = useState('');

  const handleGoogleSignIn = async () => {
    if (isSigningIn) return;
    setIsSigningIn(true);
    setLocalError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setLocalError('Sign-in popup was closed before completing.');
      } else if (code === 'auth/popup-blocked') {
        setLocalError('Sign-in popup was blocked by your browser. Please allow popups and try again.');
      } else {
        setLocalError(
          err instanceof Error ? err.message : 'Unable to sign in with Google.'
        );
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOutSwitch = async () => {
    setLocalError('');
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
              Sign in with Google to access live salon packages, service deductions, and thermal receipts synced in real time.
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
              Choose your workspace view and sign in with your authorized Google account.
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
                      Signed in as <span className="font-mono font-medium">{unauthorizedUser.email}</span>. Ask the Salon Owner to add this email address under the{' '}
                      <strong>Managers</strong> tab, or sign in with an authorized account.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSignOutSwitch}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-sm font-medium rounded-lg transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  Sign Out & Switch Google Account
                </button>
              </div>
            ) : (
              <>
                {/* Role Selector */}
                <div>
                  <span className="block text-xs font-medium text-slate-500 mb-2">
                    Preferred Workspace
                  </span>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-naturals-50 rounded-lg border border-naturals-200/80">
                    <button
                      type="button"
                      onClick={() => onSelectPreferredRole('manager')}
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
                      onClick={() => onSelectPreferredRole('owner')}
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
                      ? 'Front-desk mobile lookup, balance updates, and package assignment.'
                      : 'Full dashboard statistics, active packages table, and managers directory.'}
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

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={isSigningIn}
                  className="w-full inline-flex items-center justify-center gap-3 py-3 px-4 bg-naturals-700 hover:bg-naturals-800 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-naturals-700 cursor-pointer"
                >
                  {isSigningIn ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#ffffff"
                        d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                      />
                    </svg>
                  )}
                  <span>
                    {isSigningIn ? 'Signing in with Google...' : 'Sign in with Google'}
                  </span>
                </button>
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
