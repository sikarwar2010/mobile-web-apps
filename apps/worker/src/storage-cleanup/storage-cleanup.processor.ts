import { Processor } from "@nestjs/bullmq"
import { JOB_QUEUE_NAMES, type StorageCleanupPayload } from "@workspace/jobs"
import type { Job } from "bullmq"
import { StorageCleanupService } from "./storage-cleanup.service.js"
import { MeasuredWorkerHost } from "../metrics/measured-worker-host.js"

@Processor(JOB_QUEUE_NAMES.storageCleanup, { concurrency: 5 })
export class StorageCleanupProcessor extends MeasuredWorkerHost<StorageCleanupPayload> {
  constructor(private readonly storageCleanupService: StorageCleanupService) {
    super()
  }

  protected async run(job: Job<StorageCleanupPayload>): Promise<void> {
    await this.storageCleanupService.process(job.data, async (progress) => {
      await job.updateProgress(progress)
    })
  }
}
