import { Module } from "@nestjs/common"
import { JobsModule } from "../jobs/jobs.module.js"
import { StorageModule } from "../storage/storage.module.js"
import { DependencyMetricsService } from "./dependency-metrics.service.js"
import { SignInEventsController } from "./sign-in-events.controller.js"

@Module({
  imports: [JobsModule, StorageModule],
  controllers: [SignInEventsController],
  providers: [DependencyMetricsService],
  exports: [DependencyMetricsService],
})
export class MetricsModule {}
