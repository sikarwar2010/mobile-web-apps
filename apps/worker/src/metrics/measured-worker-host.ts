import { WorkerHost } from "@nestjs/bullmq"
import type { Job } from "bullmq"
import { jobDuration, jobWait } from "./metrics.registry.js"

/** A processor that records how long its jobs waited and ran. Subclasses implement `run` instead of `process`. */
export abstract class MeasuredWorkerHost<Payload> extends WorkerHost {
  protected abstract run(job: Job<Payload>): Promise<void>

  async process(job: Job<Payload>): Promise<void> {
    const labels = { queue: job.queueName, job: job.name }
    if (job.attemptsMade === 0) {
      const readyAt = job.timestamp + (job.opts.delay ?? 0)
      jobWait.observe(labels, Math.max(0, (job.processedOn ?? Date.now()) - readyAt) / 1_000)
    }
    const stop = jobDuration.startTimer(labels)
    try {
      await this.run(job)
      stop({ outcome: "ok" })
    } catch (error) {
      stop({ outcome: "error" })
      throw error
    }
  }
}
