const PREFIX = "survey-edit-session:v1"

function key(surveyId: string): string {
  return `${PREFIX}:${surveyId}`
}

export function getOrCreateWebEditSessionId(surveyId: string): string {
  if (typeof window === "undefined") return crypto.randomUUID()
  const existing = window.sessionStorage.getItem(key(surveyId))
  if (existing?.trim()) return existing.trim()
  const created = crypto.randomUUID()
  window.sessionStorage.setItem(key(surveyId), created)
  return created
}

export function clearWebEditSessionId(surveyId: string): void {
  if (typeof window === "undefined") return
  window.sessionStorage.removeItem(key(surveyId))
}
