import { KeyRound, Database, FileCode2, ArrowRight } from "lucide-react";

export function SetupRequiredCard() {
  return (
    <div className="min-h-screen bg-cream flex items-center justify-center p-4 sm:p-8">
      <div className="card max-w-2xl w-full overflow-hidden animate-fade-in">
        <div className="bg-gradient-to-r from-burgundy via-maroon to-maroon-light p-6 sm:p-8 text-white">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold tracking-wide text-gold-light mb-3">
            <KeyRound className="w-3.5 h-3.5" />
            FIRST-TIME SETUP
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold">
            Welcome to MarkScan
          </h1>
          <p className="text-white/85 mt-2 text-sm sm:text-base">
            The app is installed and ready! Finish these 3 quick free-tier steps
            to connect your Supabase database.
          </p>
        </div>

        <div className="p-6 sm:p-8 space-y-5">
          <div className="flex gap-4 items-start">
            <div className="w-9 h-9 rounded-xl bg-gold-soft text-burgundy flex items-center justify-center shrink-0 font-bold">
              1
            </div>
            <div>
              <h2 className="font-semibold text-ink flex items-center gap-2">
                <Database className="w-4 h-4 text-maroon" />
                Create a free Supabase project
              </h2>
              <p className="text-sm text-muted mt-1">
                Go to <strong>supabase.com</strong>, sign up for free, and click{" "}
                <strong>New Project</strong>. Pick a name like{" "}
                <code>markscan</code> and the Free plan.
              </p>
            </div>
          </div>

          <div className="flex gap-4 items-start">
            <div className="w-9 h-9 rounded-xl bg-gold-soft text-burgundy flex items-center justify-center shrink-0 font-bold">
              2
            </div>
            <div>
              <h2 className="font-semibold text-ink flex items-center gap-2">
                <FileCode2 className="w-4 h-4 text-maroon" />
                Run the database SQL file
              </h2>
              <p className="text-sm text-muted mt-1">
                Open <code>supabase/migrations/001_initial_schema.sql</code> in
                your MarkScan folder, copy everything inside it, paste it into{" "}
                <strong>Supabase → SQL Editor → New query</strong>, and click{" "}
                <strong>Run</strong>.
              </p>
            </div>
          </div>

          <div className="flex gap-4 items-start">
            <div className="w-9 h-9 rounded-xl bg-gold-soft text-burgundy flex items-center justify-center shrink-0 font-bold">
              3
            </div>
            <div>
              <h2 className="font-semibold text-ink flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-maroon" />
                Paste your keys into <code>.env.local</code>
              </h2>
              <p className="text-sm text-muted mt-1">
                In Supabase, go to <strong>Project Settings → API Keys</strong>{" "}
                and copy your <strong>Project URL</strong>,{" "}
                <strong>Publishable key</strong> (<code>sb_publishable_...</code>
                ), and <strong>Secret key</strong> (<code>sb_secret_...</code>)
                into <code>.env.local</code>. Then restart the dev server.
              </p>
              <div className="mt-3 rounded-xl bg-cream-dark border border-[#E5D6DC] p-3 text-xs font-mono text-burgundy space-y-1">
                <div>NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co</div>
                <div>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...</div>
                <div>SUPABASE_SECRET_KEY=sb_secret_...</div>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-[#EADFE2] flex items-center justify-between text-xs text-muted">
            <span>Never paste secret keys into chat or GitHub.</span>
            <span className="inline-flex items-center gap-1 text-maroon font-semibold">
              Refresh after saving <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
