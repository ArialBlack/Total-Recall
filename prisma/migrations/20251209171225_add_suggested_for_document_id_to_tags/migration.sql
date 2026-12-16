-- AlterTable
ALTER TABLE "tags" ADD COLUMN     "suggestedForDocumentId" TEXT;

-- CreateIndex
CREATE INDEX "tags_suggestedForDocumentId_idx" ON "tags"("suggestedForDocumentId");
