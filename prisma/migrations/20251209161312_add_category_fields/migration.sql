-- AlterTable
ALTER TABLE "documents" ADD COLUMN     "category" TEXT,
ADD COLUMN     "suggestedCategory" TEXT;

-- CreateIndex
CREATE INDEX "documents_category_idx" ON "documents"("category");
