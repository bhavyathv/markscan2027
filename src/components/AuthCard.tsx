"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ScanLine,
  Mail,
  Lock,
  ArrowRight,
  CheckCircle2,
  Sparkles,
  FileSpreadsheet,
  ShieldCheck,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

interface AuthCardProps {
  mode: "login" | "signup";
}

export function AuthCard({ mode }: AuthCardProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const isSignup = mode === "signup";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);

    if (!email.trim() || !password) {
      setError("Please enter your email and password.");
      return;
    }

    if (isSignup) {
      if (password.length < 6) {
        setError("Password must be at least 6 characters.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
    }

    setLoading(true);
    try {
      const supabase = createClient();

      if (isSignup) {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });

        if (signUpError) {
          setError(signUpError.message);
          return;
        }

        // If email confirmation is disabled in Supabase, session is created immediately
        if (data.session) {
          router.push("/");
          router.refresh();
          return;
        }

        setMessage(
          "Account created! Please check your email inbox and click the confirmation link, then sign in."
        );
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (signInError) {
          setError(signInError.message);
          return;
        }

        router.push("/");
        router.refresh();
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-cream flex flex-col lg:flex-row">
      {/* Left Maroon Hero Panel */}
      <div className="relative lg:w-1/2 bg-gradient-to-br from-burgundy-dark via-burgundy to-maroon text-white p-8 sm:p-12 lg:p-16 flex flex-col justify-between overflow-hidden">
        {/* Decorative gold rings */}
        <div className="pointer-events-none absolute -top-24 -right-24 w-80 h-80 rounded-full border border-gold/20" />
        <div className="pointer-events-none absolute -bottom-28 -left-20 w-96 h-96 rounded-full border border-gold/15" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-gold to-gold-light text-burgundy-dark flex items-center justify-center shadow-lg">
            <ScanLine className="w-6 h-6" />
          </div>
          <div>
            <div className="font-serif text-2xl font-bold tracking-wide">
              MarkScan
            </div>
            <div className="text-xs text-gold-light tracking-widest uppercase">
              CAT Marks Assistant
            </div>
          </div>
        </div>

        <div className="relative z-10 my-10 lg:my-0 space-y-6 max-w-lg">
          <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-bold leading-tight">
            Stop typing exam marks by hand.
          </h1>
          <p className="text-white/85 text-base sm:text-lg leading-relaxed">
            Take a photo of each CAT answer sheet&apos;s front page. MarkScan
            reads handwritten marks, checks totals, ranks students fairly, and
            builds your formatted Excel sheet in seconds.
          </p>

          <div className="grid gap-3 pt-2">
            {[
              {
                icon: Sparkles,
                text: "AI reads handwritten marks & checks every warning",
              },
              {
                icon: FileSpreadsheet,
                text: "Color-coded Excel export with ranks & absentees tab",
              },
              {
                icon: ShieldCheck,
                text: "Private to your account with Supabase Row Level Security",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.text}
                  className="flex items-center gap-3 rounded-xl bg-white/8 border border-white/10 px-4 py-3 text-sm text-white/95"
                >
                  <Icon className="w-4 h-4 text-gold-light shrink-0" />
                  <span>{item.text}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="relative z-10 text-xs text-white/60">
          Built for college teachers · Free-tier powered
        </div>
      </div>

      {/* Right Form Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-14">
        <div className="card w-full max-w-md p-7 sm:p-9 animate-fade-in">
          <div className="mb-7">
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-burgundy">
              {isSignup ? "Create Teacher Account" : "Teacher Sign In"}
            </h2>
            <p className="text-sm text-muted mt-1.5">
              {isSignup
                ? "Sign up with your email to manage your own CAT exams securely."
                : "Welcome back! Sign in to continue working on your exams."}
            </p>
          </div>

          {error && (
            <div className="mb-5 rounded-xl bg-fail-row border border-red-300 px-4 py-3 text-sm text-red-900">
              {error}
            </div>
          )}

          {message && (
            <div className="mb-5 rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-3 text-sm text-emerald-900 flex gap-2.5 items-start">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" />
              <span>{message}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="email"
                className="block text-sm font-semibold text-ink mb-1.5"
              >
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="teacher@college.edu"
                  className="input-field pl-10"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-sm font-semibold text-ink mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete={isSignup ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSignup ? "Minimum 6 characters" : "Enter password"}
                  className="input-field pl-10"
                />
              </div>
            </div>

            {isSignup && (
              <div>
                <label
                  htmlFor="confirmPassword"
                  className="block text-sm font-semibold text-ink mb-1.5"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="confirmPassword"
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="input-field pl-10"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full py-3 text-base mt-2"
            >
              {loading
                ? isSignup
                  ? "Creating account..."
                  : "Signing in..."
                : isSignup
                  ? "Create Account"
                  : "Sign In"}
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#EADFE2] text-center text-sm text-muted">
            {isSignup ? (
              <>
                Already have an account?{" "}
                <Link
                  href="/login"
                  className="font-semibold text-maroon hover:text-burgundy underline underline-offset-2"
                >
                  Sign in here
                </Link>
              </>
            ) : (
              <>
                New to MarkScan?{" "}
                <Link
                  href="/signup"
                  className="font-semibold text-maroon hover:text-burgundy underline underline-offset-2"
                >
                  Create a teacher account
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
