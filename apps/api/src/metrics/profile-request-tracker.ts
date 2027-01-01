import { profileRequestsTotal } from "./metrics.registry.js"

const REPEAT_WINDOW_MS = 5_000
const MAX_TRACKED_USERS = 5_000

/** Counts profile requests and flags quick repeats, the signature of a client request loop. */
export class ProfileRequestTracker {
  private readonly lastSeen = new Map<string, number>()

  record(userId: string, now = Date.now()): boolean {
    const previous = this.lastSeen.get(userId)
    // Re-insert so the map stays ordered by recency and the oldest entry is the one dropped.
    this.lastSeen.delete(userId)
    this.lastSeen.set(userId, now)
    if (this.lastSeen.size > MAX_TRACKED_USERS) {
      const oldest = this.lastSeen.keys().next().value
      if (oldest !== undefined) this.lastSeen.delete(oldest)
    }
    const repeated = previous !== undefined && now - previous < REPEAT_WINDOW_MS
    profileRequestsTotal.inc({ repeated: String(repeated) })
    return repeated
  }
}
