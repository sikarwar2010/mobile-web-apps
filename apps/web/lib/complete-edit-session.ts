import { apiPost } from "@/lib/api/client"
import { clearWebEditSessionId, getOrCreateWebEditSessionId } from "@/lib/edit-session"

export async function completeWebEditSession(surveyId: string): Promise<void> {
  const operationId = getOrCreateWebEditSessionId(surveyId)
  await apiPost(`/surveys/${surveyId}/edit-sessions/complete`, { operationId, source: "WEB" })
  clearWebEditSessionId(surveyId)
}

export function webEditSessionPatch(surveyId: string): { operationId: string; source: "WEB" } {
  return { operationId: getOrCreateWebEditSessionId(surveyId), source: "WEB" }
}
