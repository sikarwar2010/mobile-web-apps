import { AuthShell } from "@/components/auth/auth-shell"
import { SignIn } from "@clerk/nextjs"

export default function SignInPage() {
  return (
    <AuthShell note="Property survey administration for municipal teams">
      <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" fallbackRedirectUrl="/dashboard" />
    </AuthShell>
  )
}
