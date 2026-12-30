-- Optional rental occupancy. Existing surveys remain NOT_RECORDED.
-- Historical ETL tables and survey records are unchanged.

CREATE TYPE "occupancyStatus" AS ENUM ('NOT_RECORDED', 'OWNER_OCCUPIED', 'FULLY_RENTED', 'PARTIALLY_RENTED');

ALTER TABLE "surveys" ADD COLUMN "occupancyStatus" "occupancyStatus" NOT NULL DEFAULT 'NOT_RECORDED';

CREATE TABLE "survey_rentals" (
    "id" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "tenantName" TEXT NOT NULL,
    "monthlyRent" DECIMAL(12,2),
    "rentedPortion" TEXT,
    "floorId" TEXT,
    "tenantMobile" TEXT,
    "tenancyStartDate" TIMESTAMP(3),
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,

    CONSTRAINT "survey_rentals_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "survey_rentals_surveyId_idx" ON "survey_rentals"("surveyId");
CREATE INDEX "survey_rentals_floorId_idx" ON "survey_rentals"("floorId");
CREATE INDEX "surveys_occupancyStatus_idx" ON "surveys"("occupancyStatus");

ALTER TABLE "survey_rentals" ADD CONSTRAINT "survey_rentals_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "surveys"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "survey_rentals" ADD CONSTRAINT "survey_rentals_floorId_fkey" FOREIGN KEY ("floorId") REFERENCES "floors"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "survey_rentals" ADD CONSTRAINT "survey_rentals_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "survey_rentals" ADD CONSTRAINT "survey_rentals_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
