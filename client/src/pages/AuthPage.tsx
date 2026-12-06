import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Mail,
  Lock,
  User,
  Eye,
  EyeOff,
  ArrowRight,
  KeyRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../services/api';
import { NexoraLogo } from '../components/ui/NexoraLogo';
import { AuthGlassSphere3D } from '../components/three/AuthGlassSphere3D';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { useToast } from '../components/ui/Toast';

type AuthMode = 'login' | 'register' | 'forgot' | 'reset' | 'verify';

function evaluatePasswordStrength(pw: string): { score: number; label: string } {
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) score++;
  const labels = ['Too weak', 'Fair', 'Good', 'Strong', 'Excellent'];
  return { score, label: labels[score] || 'Too weak' };
}

export const AuthPage: React.FC = () => {
  const { login, register } = useAuth();
  const { pushToast } = useToast();

  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [devHintToken, setDevHintToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (mode === 'register') {
      if (password !== confirmPassword) {
        const msg = 'Passwords do not match.';
        pushToast({ type: 'error', title: 'Validation error', description: msg });
        return;
      }
      if (!acceptedTerms) {
        const msg = 'Please accept the workspace terms and privacy notice.';
        pushToast({ type: 'error', title: 'Terms required', description: msg });
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        await login(email, password);
        if (rememberMe) {
          try {
            localStorage.setItem('nexora_last_email', email);
          } catch {
            // Ignore
          }
        }
        pushToast({ type: 'success', title: 'Welcome back to NEXORA' });
      } else if (mode === 'register') {
        const res = await register({ email, password, displayName });
        if (res.devVerificationToken) {
          setDevHintToken(res.devVerificationToken);
        }
        pushToast({
          type: 'success',
          title: 'Workspace account created',
          description: 'Signed in automatically.',
        });
      } else if (mode === 'forgot') {
        const res = await apiRequest<{ sent: boolean; devResetToken?: string }>(
          '/auth/forgot-password',
          {
            method: 'POST',
            skipAuthRefresh: true,
            body: JSON.stringify({ email }),
          }
        );
        if (res.devResetToken) {
          setTokenInput(res.devResetToken);
          setDevHintToken(res.devResetToken);
        }
        const msg = 'If an account exists for that email, reset instructions were generated.';
        pushToast({ type: 'success', title: 'Reset instructions ready', description: msg });
        setMode('reset');
      } else if (mode === 'reset') {
        await apiRequest('/auth/reset-password', {
          method: 'POST',
          skipAuthRefresh: true,
          body: JSON.stringify({ token: tokenInput, password }),
        });
        const msg = 'Password updated. You can now sign in with your new password.';
        pushToast({ type: 'success', title: 'Password updated', description: msg });
        setMode('login');
      } else if (mode === 'verify') {
        await apiRequest('/auth/verify-email', {
          method: 'POST',
          skipAuthRefresh: true,
          body: JSON.stringify({ token: tokenInput }),
        });
        const msg = 'Email verified successfully.';
        pushToast({ type: 'success', title: 'Email verified', description: msg });
        setMode('login');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication request failed.';
      pushToast({ type: 'error', title: 'Authentication error', description: msg });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden p-4 sm:p-6"
      style={{
        background:
          'radial-gradient(circle at 20% 15%, rgba(35,134,83,0.42), transparent 45%), radial-gradient(circle at 82% 80%, rgba(217,244,90,0.14), transparent 45%), linear-gradient(145deg, #092B1B 0%, #0D3824 48%, #10452C 100%)',
      }}
    >
      {/* Full-Screen Interactive 3D Emerald Glass Sphere & Floating Rings */}
      <AuthGlassSphere3D />

      {/* Top Subtle Brand Pill */}
      <motion.div
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative z-10 mb-5 flex flex-col items-center text-center"
      >
        <NexoraLogo size={38} />
        <p className="mt-1.5 text-xs tracking-wide text-[#B7CDBB]">
          Connect. Collaborate. Create Without Limits.
        </p>
      </motion.div>

      {/* Glassmorphism Authentication Container centered inside the 3D sphere */}
      <motion.div
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full max-w-md rounded-[28px] border border-[#D9F45A]/22 bg-[#092B1B]/68 p-6 sm:p-8 shadow-[0_28px_70px_-14px_rgba(3,18,10,0.82),inset_0_1px_0_rgba(245,248,242,0.14)] backdrop-blur-2xl"
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={mode}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
          >
            <div className="text-center">
              <h1 className="font-display text-2xl font-extrabold text-[#F5F8F2]">
                {mode === 'login' && 'Welcome Back'}
                {mode === 'register' && 'Create Your Account'}
                {mode === 'forgot' && 'Recover Password'}
                {mode === 'reset' && 'Set New Password'}
                {mode === 'verify' && 'Verify Email'}
              </h1>
              <p className="mt-1 text-xs text-[#B7CDBB]">
                {mode === 'login' && 'Sign in to enter your live forest-emerald collaboration studio.'}
                {mode === 'register' && 'Join NEXORA for real-time WebRTC meetings, chat, and whiteboards.'}
                {mode === 'forgot' && 'Enter your email to generate a secure password reset token.'}
                {mode === 'reset' && 'Paste your reset token and choose a strong password.'}
                {mode === 'verify' && 'Enter your verification token to confirm your email.'}
              </p>
            </div>

            {devHintToken && (
              <div className="mt-3 rounded-xl border border-[#D9F45A]/30 bg-[#10452C]/70 px-3 py-2 text-xs text-[#E8F7A0]">
                Dev Token: <code className="font-mono break-all">{devHintToken}</code>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
              {mode === 'register' && (
                <Input
                  label="Full Name"
                  name="displayName"
                  required
                  placeholder="Enter your full name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  leftIcon={<User className="h-4 w-4" />}
                />
              )}

              {(mode === 'login' || mode === 'register' || mode === 'forgot') && (
                <Input
                  label="Email Address"
                  name="email"
                  type="email"
                  required
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  leftIcon={<Mail className="h-4 w-4" />}
                />
              )}

              {(mode === 'reset' || mode === 'verify') && (
                <Input
                  label="Token"
                  name="token"
                  required
                  placeholder="Paste verification or reset token"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  leftIcon={<KeyRound className="h-4 w-4" />}
                />
              )}

              {(mode === 'login' || mode === 'register' || mode === 'reset') && (
                <Input
                  label={mode === 'reset' ? 'New Password' : 'Password'}
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="••••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  leftIcon={<Lock className="h-4 w-4" />}
                  rightSlot={
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="rounded-lg p-1 text-[#B7CDBB] hover:text-[#F5F8F2] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  }
                />
              )}

              {mode === 'register' && (
                <>
                  <Input
                    label="Confirm Password"
                    name="confirmPassword"
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="Re-enter password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    leftIcon={<Lock className="h-4 w-4" />}
                  />
                  {/* Password Strength Meter */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs text-[#B7CDBB]">
                      <span>Password Strength</span>
                      <span className="font-medium text-[#D9F45A]">{strength.label}</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[1, 2, 3, 4].map((step) => (
                        <span
                          key={step}
                          className={`h-1.5 rounded-full transition-colors ${
                            strength.score >= step
                              ? step >= 3
                                ? 'bg-[#D9F45A]'
                                : 'bg-[#328B58]'
                              : 'bg-white/10'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  <label className="flex items-start gap-2 text-xs text-[#B7CDBB] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      className="mt-0.5 accent-[#D9F45A]"
                    />
                    <span>I accept the NEXORA Workspace Terms and Privacy Notice.</span>
                  </label>
                </>
              )}

              {mode === 'login' && (
                <div className="flex items-center justify-between text-xs text-[#B7CDBB]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="accent-[#D9F45A]"
                    />
                    <span>Remember me</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                    }}
                    className="text-[#D9F45A] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              <Button
                type="submit"
                isLoading={loading}
                size="lg"
                className="w-full font-bold"
                rightIcon={<ArrowRight className="h-4 w-4" />}
              >
                {mode === 'login' && 'Login to Workspace'}
                {mode === 'register' && 'Create Account'}
                {mode === 'forgot' && 'Generate Reset Token'}
                {mode === 'reset' && 'Update Password'}
                {mode === 'verify' && 'Verify Email'}
              </Button>
            </form>

            {/* Switch Login / Register */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#B7CDBB]">
              {mode === 'login' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                    }}
                    className="hover:text-[#F5F8F2] underline-offset-4 hover:underline cursor-pointer"
                  >
                    New here? Create an account
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('verify');
                    }}
                    className="hover:text-[#F5F8F2] cursor-pointer"
                  >
                    Verify email
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                  }}
                  className="text-[#D9F45A] hover:underline cursor-pointer"
                >
                  Already have an account? Login
                </button>
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </div>
  );
};
