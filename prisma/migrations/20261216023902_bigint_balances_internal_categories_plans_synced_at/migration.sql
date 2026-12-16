-- AlterTable
ALTER TABLE "Account" ALTER COLUMN "balance" SET DATA TYPE BIGINT;

-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "internal" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "balance" SET DATA TYPE BIGINT;

-- AlterTable
ALTER TABLE "YnabIntegration" ADD COLUMN     "plansSyncedAt" TIMESTAMPTZ;

-- Force a full (non-delta) sync of every plan on its next load so the new
-- "internal" column gets filled in for existing categories: delta syncs only
-- return categories that changed. Account and category rows (and their
-- assignments) are kept; the full sync upserts over them.
UPDATE "Plan" SET "serverKnowledge" = NULL;
