-- Stage 9: AI enrichment and the vector index (server/jobs/ai-memory.ts).
-- aiHash / indexHash — fingerprints of what was enriched / indexed: unchanged memories are skipped on reindex.
ALTER TABLE "memories" ADD COLUMN "aiHash" TEXT;
ALTER TABLE "memories" ADD COLUMN "indexHash" TEXT;
ALTER TABLE "memories" ADD COLUMN "indexedAt" TIMESTAMP(3);
