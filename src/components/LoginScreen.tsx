import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  RotateCcw,
  User,
} from 'lucide-react';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  auth,
  CRUD_OWNER_USERNAME,
  FIREBASE_PROJECT_ID,
  normalizeUsername,
  SUPER_OWNER_USERNAME,
  usernameToAuthEmail,
} from '../firebase';
import { USE_LOCAL_MOCK_DATA } from '../data/dataMode';
import {
  getDemoQuickAccounts,
  resetLocalDemoData,
  signInLocalDemo,
  signOutLocalDemo,
} from '../data/localMockStore';
import { UserRole } from '../types/salon';

interface LoginScreenProps {
  preferredRole: UserRole;
  onSelectPreferredRole: (role: UserRole) => void;
  unauthorizedUser: { username?: string | null; email: string | null } | null;
  authError: string;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  preferredRole,
  onSelectPreferredRole,
  unauthorizedUser,
  authError,
}) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [localError, setLocalError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [dataRevision, setDataRevision] = useState(0);

  // Username & Password credential state (for both Managers & Owners)
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleRoleSwitch = (nextRole: UserRole) => {
    onSelectPreferredRole(nextRole);
    setLocalError('');
    setStatusNotice('');
  };

  const handleUsernamePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const roleLabel = preferredRole === 'owner' ? 'owner' : 'manager';
    const cleanUsername = normalizeUsername(usernameInput);
    if (!cleanUsername || cleanUsername.length < 3) {
      setLocalError(`Enter your registered ${roleLabel} username.`);
      return;
    }
    if (!passwordInput) {
      setLocalError(`Enter your ${roleLabel} password.`);
      return;
    }

    setIsSubmitting(true);
    setLocalError('');
    setStatusNotice('');
    try {
      if (USE_LOCAL_MOCK_DATA) {
        await signInLocalDemo(cleanUsername, passwordInput);
      } else {
        const authEmail = cleanUsername.includes('@')
          ? cleanUsername
          : usernameToAuthEmail(cleanUsername);
        await signInWithEmailAndPassword(auth, authEmail, passwordInput);
      }
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setLocalError(
          preferredRole === 'owner'
            ? 'Invalid owner username or password.'
            : 'Invalid manager username or password. Contact your Salon Owner if you need help signing in.'
        );
      } else if (code === 'auth/operation-not-allowed') {
        setLocalError(
          `Password sign-in must be enabled in Firebase Console (${FIREBASE_PROJECT_ID}) under Authentication > Sign-in method.`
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

  const handleQuickDemoSignIn = async (username: string) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setLocalError('');
    setStatusNotice('');
    try {
      await signInLocalDemo(username, '');
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to start demo session.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetDemo = () => {
    resetLocalDemoData();
    setDataRevision((v) => v + 1);
    setLocalError('');
    setStatusNotice('Local data cleared. Only the two primary owner accounts remain.');
  };

  const handleSignOutSwitch = async () => {
    setLocalError('');
    setStatusNotice('');
    if (USE_LOCAL_MOCK_DATA) {
      await signOutLocalDemo();
      return;
    }
    await signOut(auth);
  };

  void dataRevision;
  const quickAccounts = USE_LOCAL_MOCK_DATA ? getDemoQuickAccounts() : null;
  const displayError = localError || authError;

  return (
    <div className="min-h-screen bg-[#f6f4ec] flex items-center justify-center px-4 py-8 sm:px-6 sm:py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl overflow-hidden bg-[#335c67] mb-3 shadow-sm ring-1 ring-[#335c67]/20">
            <img
              src="/assets/aistudio/image_f62719ea_0c369de1.png"
              alt="Salon Package Manager"
              className="w-full h-full object-contain scale-[1.32]"
            />
          </div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            Salon Package Manager
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Select your role and sign in with your username and password.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-xs space-y-5">
            {unauthorizedUser ? (
              <div className="space-y-4">
                <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="text-sm text-amber-900 space-y-1">
                    <p className="font-semibold">Account Not Authorized</p>
                    <p className="text-xs leading-relaxed text-amber-800">
                      Signed in as{' '}
                      <span className="font-mono font-medium">
                        {unauthorizedUser.username || unauthorizedUser.email}
                      </span>
                      . Use an authorized Owner or Manager Username and Password.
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
                      className={`py-2 px-2 sm:px-3 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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
                      className={`py-2 px-2 sm:px-3 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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
                      ? 'Enter the Username and Password shared by your Salon Owner.'
                      : 'Enter your Salon Owner Username and Password to view branches and reports.'}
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

                {statusNotice && (
                  <div
                    role="status"
                    className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{statusNotice}</span>
                  </div>
                )}

                <form onSubmit={handleUsernamePasswordLogin} className="space-y-4">
                  <div>
                    <label
                      htmlFor="staff-username"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Username
                    </label>
                    <div className="relative">
                      <User
                        className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="staff-username"
                        type="text"
                        value={usernameInput}
                        onChange={(e) => {
                          setUsernameInput(e.target.value.replace(/\s+/g, ''));
                          if (localError) setLocalError('');
                          if (statusNotice) setStatusNotice('');
                        }}
                        autoComplete="username"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        placeholder={
                          preferredRole === 'owner'
                            ? 'e.g. vallapuneni6'
                            : 'e.g. madinaguda'
                        }
                        className="w-full pl-10 pr-3.5 py-2.5 text-base sm:text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="staff-password"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Password
                    </label>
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
                        className="w-full pl-10 pr-10 py-2.5 text-base sm:text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 transition-colors"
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

                {USE_LOCAL_MOCK_DATA && quickAccounts && (
                  <div className="pt-4 border-t border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-600">
                        Quick Demo Sign-In
                      </span>
                      <button
                        type="button"
                        onClick={handleResetDemo}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-naturals-700 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        Clear Local Data
                      </button>
                    </div>
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                      {(preferredRole === 'owner'
                        ? quickAccounts.owners
                        : quickAccounts.managers
                      ).length === 0 ? (
                        <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5">
                          No manager accounts added yet. Sign in as a Salon Owner to create branches and managers.
                        </p>
                      ) : (
                        (preferredRole === 'owner'
                          ? quickAccounts.owners
                          : quickAccounts.managers
                        ).map((acc) => {
                          const subtitle =
                            'branchName' in acc && typeof acc.branchName === 'string'
                              ? acc.branchName
                              : acc.username === CRUD_OWNER_USERNAME || acc.email === 'vallapuneni6@gmail.com'
                              ? 'Owners, branches, managers & package edit/delete'
                              : acc.username === SUPER_OWNER_USERNAME || acc.email === 'vallapuneni@live.com'
                              ? 'Owners, branches & managers · package view/import/export'
                              : 'Branches & managers · package view/import/export';
                          return (
                            <button
                              key={acc.id}
                              type="button"
                              disabled={isSubmitting}
                              onClick={() => handleQuickDemoSignIn(acc.username)}
                              className="w-full text-left px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-naturals-50 hover:border-naturals-300 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <span className="block text-xs font-medium text-slate-900">
                                {acc.name}
                              </span>
                              <span className="block text-[11px] font-mono text-slate-500 truncate">
                                @{acc.username} · {subtitle}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Default password for manual login: <span className="font-mono font-medium text-slate-700">demo123</span>
                    </p>
                  </div>
                )}
              </>
            )}
          </div>

        <p className="mt-5 text-xs text-slate-500 text-center">
          {USE_LOCAL_MOCK_DATA
            ? 'Local Demo Mode: all changes stay in your browser. Database connection is preserved for later.'
            : 'Both Manager and Owner views sync live with your cloud Firestore database.'}
        </p>
      </div>
    </div>
  );
};
