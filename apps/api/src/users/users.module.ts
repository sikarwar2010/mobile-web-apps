import { Module } from "@nestjs/common"
import { ClerkIdentityService } from "./clerk-identity.service.js"
import { ClerkReconcileService } from "./clerk-reconcile.service.js"
import { ClerkUserSyncService } from "./clerk-user-sync.service.js"
import { UserImportService } from "./user-import.service.js"
import { UserUpsertService } from "./user-upsert.service.js"
import { UsersController } from "./users.controller.js"
import { UsersRepository } from "./users.repository.js"
import { UsersService } from "./users.service.js"

@Module({
  controllers: [UsersController],
  providers: [
    UsersService,
    UsersRepository,
    UserUpsertService,
    ClerkUserSyncService,
    ClerkIdentityService,
    ClerkReconcileService,
    UserImportService,
  ],
  exports: [UsersService, UsersRepository, UserUpsertService, ClerkIdentityService],
})
export class UsersModule {}
