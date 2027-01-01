import { getApiBaseUrl } from "@/lib/env"
import { Platform } from "react-native"
import { sendSignInReport, type SignInReport } from "./sign-in-report"

export function reportSignIn(report: Omit<SignInReport, "platform">): void {
  const platform = Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "web"
  let baseUrl: string
  try {
    baseUrl = getApiBaseUrl()
  } catch {
    return
  }
  void sendSignInReport(baseUrl, { platform, ...report })
}
