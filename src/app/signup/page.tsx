import { isSupabaseConfigured } from "@/lib/env";
import { SetupRequiredCard } from "@/components/SetupRequiredCard";
import { AuthCard } from "@/components/AuthCard";

export default function SignupPage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequiredCard />;
  }
  return <AuthCard mode="signup" />;
}
