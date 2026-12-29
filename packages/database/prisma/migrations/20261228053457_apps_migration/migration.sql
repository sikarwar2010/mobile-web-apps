/*
  Warnings:

  - You are about to drop the column `createdAt` on the `survey_audits` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "co_owners_name_trgm_idx";

-- DropIndex
DROP INDEX "surveys_parcelNumber_trgm_idx";

-- DropIndex
DROP INDEX "surveys_propertyId_trgm_idx";

-- DropIndex
DROP INDEX "surveys_respondentName_trgm_idx";

-- AlterTable
ALTER TABLE "survey_audits" DROP COLUMN "createdAt";

-- CreateIndex
CREATE INDEX "wards_ulbId_wardCode_idx" ON "wards"("ulbId", "wardCode");
