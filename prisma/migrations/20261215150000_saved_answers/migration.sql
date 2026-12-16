-- Stage 9.5: "Save answer" — a chat answer saved as a memory (kind = answer) remembers it, so it isn't saved twice.
ALTER TABLE "chat_messages" ADD COLUMN "savedAnswerId" TEXT;

CREATE INDEX "chat_messages_savedAnswerId_idx" ON "chat_messages"("savedAnswerId");

ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_savedAnswerId_fkey" FOREIGN KEY ("savedAnswerId") REFERENCES "memories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
