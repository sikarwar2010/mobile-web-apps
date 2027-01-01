import { AuthShell } from "@/components/auth/auth-shell"
import { SignUp } from "@clerk/nextjs"

export default function SignUpPage() {
  return (
    <AuthShell note="An administrator approves your role before you can open surveys.">
      <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" fallbackRedirectUrl="/dashboard" />
    </AuthShell>
  )
}
