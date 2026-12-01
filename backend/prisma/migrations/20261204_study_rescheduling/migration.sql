ALTER TABLE "StudyPlan" ADD COLUMN "replacementForId" TEXT;
CREATE INDEX "StudyPlan_userId_replacementForId_idx" ON "StudyPlan"("userId", "replacementForId");
ALTER TABLE "StudyPlan" ADD CONSTRAINT "StudyPlan_replacementForId_fkey" FOREIGN KEY ("replacementForId") REFERENCES "StudyPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
