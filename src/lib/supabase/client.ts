import { createBrowserClient } from "@supabase/ssr";
import { getSupabasePublicConfig } from "@/lib/env";

export function createClient() {
  const { url, publishableKey, configured } = getSupabasePublicConfig();

  if (!configured) {
    throw new Error(
      "Supabase is not configured yet. Please add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local."
    );
  }

  return createBrowserClient(url, publishableKey);
}
