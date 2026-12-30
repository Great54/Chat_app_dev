import AccountSafety from '../components/AccountSafety';
import { accountRequest, accountServerConfigured } from '../utils/accountApi';
import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
  Lock,
  User as UserIcon,
  Mail,
  ArrowRight,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  ShieldCheck,
} from 'lucide-react';

export default function AuthView() {
  const { login, signup } = useAuth();

  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [showPassword, setShowPassword] = useState(false);

  // Form states
  const [userIdOrEmail, setUserIdOrEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  // Signup fields (strictly username, email, password)
  const [signupUsername, setSignupUsername] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');

  // Forgot password fields
  const [forgotInput, setForgotInput] = useState('');
  const [forgotUsername, setForgotUsername] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');

  // Status feedback
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [slowSignup, setSlowSignup] = useState(false);
  React.useEffect(() => {
    if (!loading || mode !== 'signup') return;
    const timer = window.setTimeout(() => setSlowSignup(true), 6000);
    return () => { window.clearTimeout(timer); setSlowSignup(false); };
  }, [loading, mode]);

  async function handleCredentials(event: React.FormEvent) {
    event.preventDefault();
    if (loading) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);
    const result = mode === 'login'
      ? await login(userIdOrEmail, loginPassword)
      : await signup(signupUsername, signupEmail, signupPassword);
    setLoading(false);
    if (!result.success) setErrorMsg(result.error || 'Please check your details and try again.');
  }

  const [resendSeconds, setResendSeconds] = useState(0);
  React.useEffect(() => {
    if (!resendSeconds) return;
    const timer = window.setTimeout(() => setResendSeconds(value => Math.max(0,value-1)), 1000);
    return () => clearTimeout(timer);
  }, [resendSeconds]);

  async function handleForgotPassword(event: React.SyntheticEvent, resend = false) {
    event.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);
    const email = forgotInput.trim().toLowerCase() || undefined;
    const username = forgotUsername.trim() || undefined;
    try {
      if (!accountServerConfigured) throw new Error('Email recovery requires the account server. This build is in local preview mode.');
      if (!email && !username) throw new Error('Enter your username or email.');
      if (!codeSent || resend) {
        await accountRequest('forgot-password', { email, username });
        setResetCode('');
        setResendSeconds(60);
        setCodeSent(true);
        setSuccessMsg('If the details match, check your inbox and spam folder. The code expires in 15 minutes.');
      } else {
        await accountRequest('reset-password', { email, username, token: resetCode.trim(), new_password: newPasswordInput });
        setUserIdOrEmail(username ?? email ?? '');
        setLoginPassword('');
        setResetCode('');
        setNewPasswordInput('');
        setCodeSent(false);
        setMode('login');
        setSuccessMsg('Password updated. Sign in with your new password.');
      }
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-screen min-h-dvh text-slate-800 flex flex-col justify-center items-center px-4 py-6 sm:py-10">
      <div className="w-full max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-12 items-center">
        <div className="lg:col-span-7 flex flex-col gap-3 lg:gap-5 text-center lg:text-left items-center lg:items-start">
          <div className="inline-flex items-center gap-2.5">
            <img src="/brand/genc-vibez-3d.png" alt="" width={48} height={48} className="auth-brand-mark object-contain" />
            <span className="auth-wordmark text-xl font-black tracking-tight sm:text-2xl">GenC Vibez</span>
          </div>

          <div className="space-y-2 max-w-lg">
            <h1 className="auth-headline text-2xl sm:text-3xl lg:text-5xl font-black tracking-tight leading-tight">
              Your World. Your People. <span>Your Vibe.</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed font-medium">
              Meet new people, explore virtual spaces and find your community.
            </p>
          </div>

          <div className="auth-portrait-stage" aria-hidden="true">
            <img src="/shop/chest-rewards/bramble-scout.png" alt="" className="auth-portrait auth-portrait--left" />
            <img src="/shop/chest-rewards/prism-puffin.png" alt="" className="auth-portrait auth-portrait--right" />
            <img src="/shop/chest-rewards/ember-ace.png" alt="" className="auth-portrait auth-portrait--front" />
          </div>
        </div>

        <div className="lg:col-span-5 w-full flex justify-center">
          <div className="auth-card w-full max-w-md rounded-3xl p-5 sm:p-7">
            {/* Login / Sign Up Tabs */}
            {mode !== 'forgot' && (
              <div className="flex p-1 bg-violet-100 rounded-xl mb-5">
                <button
                  type="button" disabled={loading}
                  onClick={() => {
                    setMode('login');
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className={`flex-1 py-2 rounded-lg font-bold text-xs sm:text-sm transition-all flex items-center justify-center gap-1.5 ${
                    mode === 'login'
                      ? 'auth-raised-button text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <UserIcon className="w-3.5 h-3.5" />
                  <span>Log In</span>
                </button>
                <button
                  type="button" disabled={loading}
                  onClick={() => {
                    setMode('signup');
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className={`flex-1 py-2 rounded-lg font-bold text-xs sm:text-sm transition-all flex items-center justify-center gap-1.5 ${
                    mode === 'signup'
                      ? 'auth-raised-button text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>Sign Up</span>
                </button>
              </div>
            )}

            {!accountServerConfigured && <p className="mb-3 text-xs text-slate-600">Account server disconnected. Live features and email recovery are unavailable.</p>}
            {/* Error & Success Feedback Alerts */}
            {errorMsg && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
                <span className="font-medium leading-tight">{errorMsg}</span>
              </div>
            )}
            {successMsg && (
              <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                <span className="font-medium leading-tight">{successMsg}</span>
              </div>
            )}

            {/* TAB 1: LOGIN */}
            {mode === 'login' && (
              <form onSubmit={handleCredentials} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Username or email
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Username or email"
                      value={userIdOrEmail}
                      onChange={(e) => setUserIdOrEmail(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#FAF6F0] focus:bg-white border border-[#E3DACD] text-slate-900 text-xs sm:text-sm placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-3 focus:ring-teal-500/10 transition-all"
                      required
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-700">Password</label>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setErrorMsg(null);
                        setSuccessMsg(null);
                        setForgotInput(userIdOrEmail.includes('@') ? userIdOrEmail : '');
                        setForgotUsername(userIdOrEmail.includes('@') ? '' : userIdOrEmail);
                      }}
                      className="text-xs font-bold text-teal-700 hover:text-teal-900 transition-colors"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      placeholder="••••••••"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-[#FAF6F0] focus:bg-white border border-[#E3DACD] text-slate-900 text-xs sm:text-sm placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-3 focus:ring-teal-500/10 transition-all"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 transition-colors"
                      title={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-0.5">
                  <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-600 select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-[#D5C9BA] text-teal-600 focus:ring-teal-500/20"
                    />
                    <span className="font-medium">Remember me</span>
                  </label>

                </div>

                {/* Prominent Teal / Coral CTA Button */}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 sm:py-3 rounded-xl auth-raised-button hover:brightness-105 active:scale-[0.99] text-white font-extrabold text-xs sm:text-sm tracking-wide transition-all shadow-md shadow-teal-700/15 flex items-center justify-center gap-2 disabled:opacity-50 mt-2"
                >
                  <span>{loading ? 'Logging in...' : 'Sign In to GenC Vibez'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <p className="flex items-center justify-center gap-2 text-sm text-slate-700">
                  New to GenC Vibez?
                  <button type="button" disabled={loading} className="inline-flex min-h-11 items-center gap-1 font-extrabold text-violet-800 underline underline-offset-4"
                    onClick={() => {setMode('signup');setErrorMsg(null);setSuccessMsg(null)}}>
                    Sign up <ArrowRight aria-hidden="true" size={16}/>
                  </button>
                </p>
              </form>
            )}

            {/* TAB 2: SIGN UP */}
            {mode === 'signup' && (
              <form onSubmit={handleCredentials} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Username
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Choose a username"
                      value={signupUsername}
                      onChange={(e) => setSignupUsername(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#FAF6F0] focus:bg-white border border-[#E3DACD] text-slate-900 text-xs sm:text-sm placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-3 focus:ring-teal-500/10 transition-all"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Email address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      placeholder="you@example.com"
                      value={signupEmail}
                      onChange={(e) => setSignupEmail(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#FAF6F0] focus:bg-white border border-[#E3DACD] text-slate-900 text-xs sm:text-sm placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-3 focus:ring-teal-500/10 transition-all"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Create password (min 4 characters)"
                      value={signupPassword}
                      onChange={(e) => setSignupPassword(e.target.value)}
                      className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-[#FAF6F0] focus:bg-white border border-[#E3DACD] text-slate-900 text-xs sm:text-sm placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-3 focus:ring-teal-500/10 transition-all"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 transition-colors"
                      title={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <label className="block text-xs text-slate-700"><input type="checkbox" required/> I agree to the Terms, including the community rules, and have read the Privacy policy below.</label>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 sm:py-3 rounded-xl auth-raised-button hover:brightness-105 active:scale-[0.99] text-white font-extrabold text-xs sm:text-sm tracking-wide transition-all shadow-md shadow-coral-500/20 flex items-center justify-center gap-2 disabled:opacity-50 mt-2"
                >
                  <span role="status">{slowSignup && loading ? 'Still connecting… Please wait.' : loading ? 'Creating Account...' : 'Complete Sign Up'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            {/* TAB 3: FORGOT PASSWORD */}
            {mode === 'forgot' && (
              <form onSubmit={event => handleForgotPassword(event)} className="space-y-3.5">
                <div className="flex items-center gap-2.5 mb-1">
                  <div className="p-2 rounded-xl bg-teal-50 text-teal-700 border border-teal-200">
                    <KeyRound className="w-4 h-4 text-teal-600" />
                  </div>
                  <div>
                    <h2 className="font-extrabold text-sm text-slate-900">
                      Reset Password
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {codeSent ? 'Enter the code from your email.' : 'Enter your username or email. For a shared email, include your username.'}
                    </p>
                  </div>
                </div>

                <label className="block text-xs font-bold text-slate-700">
                  Username
                  <input value={forgotUsername} onChange={event => setForgotUsername(event.target.value)}
                    autoComplete="username" readOnly={codeSent} required={!forgotInput.trim()}
                    className="mt-1 block w-full rounded-xl border border-[#E3DACD] bg-[#FAF6F0] px-3 py-2.5" />
                </label>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Account email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      readOnly={codeSent}
                      placeholder="you@example.com"
                      value={forgotInput}
                      onChange={(e) => setForgotInput(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#FAF6F0] focus:bg-white border border-[#E3DACD] text-slate-900 text-xs sm:text-sm placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-3 focus:ring-teal-500/10 transition-all"
                      required={!forgotUsername.trim()}
                    />
                  </div>
                </div>

                {codeSent && <>
                <label className="block text-xs font-bold text-slate-700">
                  Six-digit code
                  <input value={resetCode} onChange={event => setResetCode(event.target.value)}
                    inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required
                    className="mt-1 block w-full rounded-xl border border-[#E3DACD] bg-[#FAF6F0] px-3 py-2.5" />
                </label>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    New Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="password"
                      placeholder="Enter new password"
                      autoComplete="new-password" minLength={6} maxLength={72}
                      value={newPasswordInput}
                      onChange={(e) => setNewPasswordInput(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#FAF6F0] focus:bg-white border border-[#E3DACD] text-slate-900 text-xs sm:text-sm placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-3 focus:ring-teal-500/10 transition-all"
                      required
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs font-bold text-teal-800">
                  <button type="button" disabled={loading} className="min-h-11" onClick={()=>{
                    setCodeSent(false); setResetCode(''); setNewPasswordInput('');
                    setErrorMsg(null); setSuccessMsg(null);
                  }}>Change account</button>
                  <button type="button" disabled={loading || resendSeconds>0}
                    className="min-h-11 disabled:text-slate-500" onClick={event=>handleForgotPassword(event,true)}>
                    {resendSeconds ? 'Resend in '+resendSeconds+'s' : 'Resend code'}
                  </button>
                </div>
                </>}
                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button" disabled={loading}
                    onClick={() => {
                      setCodeSent(false);
                      setResetCode('');
                      setNewPasswordInput('');
                      setMode('login');
                      setErrorMsg(null);
                      setSuccessMsg(null);
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-[#F0EAE1] hover:bg-[#E5DCD0] text-slate-700 font-bold text-xs transition-colors"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white font-extrabold text-xs transition-all shadow-xs disabled:opacity-50"
                  >
                    {loading ? 'Please wait…' : codeSent ? 'Reset password' : 'Send code'}
                  </button>
                </div>
              </form>
            )}

            <AccountSafety/>
{/* Small Security Message Footer */}
            <div className="mt-5 pt-3.5 border-t border-[#EADBCE] flex items-center justify-center gap-1.5 text-[11px] text-slate-500 font-medium">
              <ShieldCheck className="w-3.5 h-3.5 text-teal-600 shrink-0" />
              <span>Secure authentication · Privacy protected</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
