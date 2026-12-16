-- v2: documents → memories. Данные переносятся на месте: id памяти = id документа,
-- чтобы ссылки, чаты и коллекции не потерялись. Файлы получают строки в assets;
-- размеры картинок дозаполняет `npm run migrate:v2` (sharp).

CREATE EXTENSION IF NOT EXISTS "vector";

-- ───────────── Enums ─────────────
CREATE TYPE "MemoryKind" AS ENUM ('link', 'note', 'image', 'file', 'product', 'answer');
CREATE TYPE "MemoryStatus" AS ENUM ('processing', 'ready', 'failed');
CREATE TYPE "MemorySource" AS ENUM ('web', 'telegram', 'extension', 'upload', 'ai');
CREATE TYPE "TodoVerb" AS ENUM ('do', 'watch', 'read', 'play', 'listen', 'buy', 'visit', 'cook');
CREATE TYPE "AssetKind" AS ENUM ('image', 'file', 'cover');
CREATE TYPE "TagStatus" AS ENUM ('suggested', 'accepted');
CREATE TYPE "ContactSource" AS ENUM ('phone', 'manual');
CREATE TYPE "AnswerSection" AS ENUM ('memory', 'web');
CREATE TYPE "ConversationScope" AS ENUM ('memory', 'collection', 'global');

-- ───────────── user_settings (инструкции переезжают из users) ─────────────
CREATE TABLE "user_settings" (
    "userId" TEXT NOT NULL,
    "aiSummary" BOOLEAN NOT NULL DEFAULT true,
    "aiTags" BOOLEAN NOT NULL DEFAULT true,
    "aiCategory" BOOLEAN NOT NULL DEFAULT true,
    "aiOcr" BOOLEAN NOT NULL DEFAULT true,
    "aiWeb" BOOLEAN NOT NULL DEFAULT true,
    "taggingInstructions" TEXT,
    "categorizationInstructions" TEXT,
    "visionInstructions" TEXT,
    "urlInstructions" TEXT,
    "fileInstructions" TEXT,
    "textInstructions" TEXT,
    "feedView" TEXT,
    "theme" TEXT,
    "timezone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "user_settings_pkey" PRIMARY KEY ("userId")
);

INSERT INTO "user_settings" ("userId", "taggingInstructions", "categorizationInstructions", "visionInstructions",
                             "urlInstructions", "fileInstructions", "textInstructions", "updatedAt")
SELECT "id", "taggingInstructions", "categorizationInstructions", "visionInstructions",
       "urlEnrichmentInstructions", "fileEnrichmentInstructions", "textEnrichmentInstructions", CURRENT_TIMESTAMP
FROM "users"
WHERE COALESCE("taggingInstructions", "categorizationInstructions", "visionInstructions",
               "urlEnrichmentInstructions", "fileEnrichmentInstructions", "textEnrichmentInstructions") IS NOT NULL;

ALTER TABLE "users" DROP COLUMN "categorizationInstructions",
DROP COLUMN "fileEnrichmentInstructions",
DROP COLUMN "taggingInstructions",
DROP COLUMN "textEnrichmentInstructions",
DROP COLUMN "urlEnrichmentInstructions",
DROP COLUMN "visionInstructions";

-- ───────────── memories ─────────────
CREATE TABLE "memories" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "MemoryKind" NOT NULL,
    "status" "MemoryStatus" NOT NULL DEFAULT 'processing',
    "error" TEXT,
    "source" "MemorySource",
    "title" TEXT NOT NULL DEFAULT '',
    "excerpt" TEXT,
    "summary" TEXT,
    "contentHtml" TEXT,
    "contentText" TEXT,
    "url" TEXT,
    "siteName" TEXT,
    "coverUrl" TEXT,
    "favorite" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "category" TEXT,
    "suggestedCategory" TEXT,
    "readAt" TIMESTAMP(3),
    "capturedAt" TIMESTAMP(3),
    "todoVerb" "TodoVerb",
    "todoDone" BOOLEAN NOT NULL DEFAULT false,
    "todoDue" DATE,
    "todoDueTime" VARCHAR(5),
    "todoDoneAt" TIMESTAMP(3),
    "price" DECIMAL(12,2),
    "currency" CHAR(3),
    "store" TEXT,
    "quantity" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    -- Полнотекстовый индекс. Конфигурация russian: русские слова — russian_stem,
    -- латиница — english_stem, так что работают оба языка.
    "searchVector" tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('russian'::regconfig, COALESCE("title", '')), 'A') ||
        setweight(to_tsvector('russian'::regconfig, COALESCE("excerpt", '') || ' ' || COALESCE("summary", '') || ' ' || COALESCE("note", '')), 'B') ||
        setweight(to_tsvector('russian'::regconfig, LEFT(COALESCE("contentText", ''), 200000)), 'C')
    ) STORED,
    CONSTRAINT "memories_pkey" PRIMARY KEY ("id")
);

-- Старые text-документы: HTML из редактора или простой текст из Telegram.
CREATE FUNCTION pg_temp.text_to_html(t TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN t IS NULL OR btrim(t) = '' THEN NULL
    WHEN t ~ '<[a-zA-Z][^>]*>' THEN t
    ELSE '<p>' || replace(replace(replace(replace(t, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), E'\n', '<br>') || '</p>'
  END
$$;

CREATE FUNCTION pg_temp.html_to_text(t TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT NULLIF(btrim(regexp_replace(regexp_replace(COALESCE(t, ''), '<[^>]+>', ' ', 'g'), '\s+', ' ', 'g')), '')
$$;

INSERT INTO "memories" (
    "id", "userId", "kind", "status", "error", "source", "title", "excerpt",
    "contentHtml", "contentText", "url", "siteName", "coverUrl", "note",
    "category", "suggestedCategory", "createdAt", "updatedAt")
SELECT
    d."id",
    d."userId",
    (CASE d."type" WHEN 'url' THEN 'link' WHEN 'image' THEN 'image' WHEN 'file' THEN 'file' ELSE 'note' END)::"MemoryKind",
    (CASE d."status" WHEN 'completed' THEN 'ready' ELSE 'failed' END)::"MemoryStatus",
    CASE
      WHEN d."status" = 'completed' THEN NULL
      WHEN d."status" = 'failed' THEN 'Processing failed'
      ELSE 'Processing was interrupted'
    END,
    (CASE
      WHEN m->>'source' = 'telegram' THEN 'telegram'
      WHEN m->>'source' IN ('chrome-extension', 'extension') THEN 'extension'
      WHEN d."type" IN ('image', 'file') THEN 'upload'
      ELSE 'web'
    END)::"MemorySource",
    COALESCE(NULLIF(btrim(m->>'title'), ''), NULLIF(btrim(m->>'tabTitle'), ''),
             NULLIF(btrim(m->>'fileName'), ''), NULLIF(btrim(m->>'filename'), ''), ''),
    NULLIF(btrim(m->>'description'), ''),
    CASE WHEN d."type" = 'text' THEN pg_temp.text_to_html(d."content") END,
    CASE WHEN d."type" = 'text' THEN pg_temp.html_to_text(d."content") ELSE NULLIF(btrim(d."content"), '') END,
    d."url",
    NULLIF(btrim(m->>'siteName'), ''),
    CASE
      WHEN d."customImageUrl" ~ '^https?://' THEN d."customImageUrl"
      WHEN d."type" = 'url' THEN NULLIF(m->>'ogImage', '')
      WHEN d."type" = 'image' AND d."filePath" IS NULL THEN NULLIF(m->>'imageUrl', '')
    END,
    NULLIF(btrim(d."userContext"), ''),
    d."category",
    d."suggestedCategory",
    d."createdAt",
    d."updatedAt"
FROM (SELECT *, COALESCE("metadata"::jsonb, '{}'::jsonb) AS m FROM "documents") d;

-- ───────────── assets ─────────────
CREATE TABLE "assets" (
    "id" TEXT NOT NULL,
    "memoryId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "AssetKind" NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "path" TEXT NOT NULL,
    "mime" TEXT,
    "size" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "fileName" TEXT,
    "caption" TEXT,
    "thumbPath" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- Фото и файлы документов
INSERT INTO "assets" ("id", "memoryId", "userId", "kind", "position", "path", "mime", "size", "fileName", "createdAt")
SELECT
    gen_random_uuid()::text,
    d."id",
    d."userId",
    (CASE WHEN d."type" = 'image' THEN 'image' ELSE 'file' END)::"AssetKind",
    0,
    d."filePath",
    NULLIF(m->>'mimeType', ''),
    CASE WHEN m->>'size' ~ '^[0-9]+$' THEN (m->>'size')::int END,
    COALESCE(NULLIF(m->>'fileName', ''), NULLIF(m->>'filename', '')),
    d."createdAt"
FROM (SELECT *, COALESCE("metadata"::jsonb, '{}'::jsonb) AS m FROM "documents") d
WHERE d."filePath" IS NOT NULL;

-- Свои обложки, загруженные в uploads (/api/uploads-public/<path> или /api/uploads/<path>)
INSERT INTO "assets" ("id", "memoryId", "userId", "kind", "position", "path", "createdAt")
SELECT
    gen_random_uuid()::text,
    d."id",
    d."userId",
    'cover'::"AssetKind",
    0,
    regexp_replace(d."customImageUrl", '^/api/uploads(-public)?/', ''),
    d."updatedAt"
FROM "documents" d
WHERE d."customImageUrl" ~ '^/api/uploads(-public)?/';

-- ───────────── chunks: documentId → memoryId (+ userId), вектор вместо ссылки на Qdrant ─────────────
ALTER TABLE "chunks" DROP CONSTRAINT "chunks_documentId_fkey";
DROP INDEX "chunks_documentId_idx";
DROP INDEX "chunks_embeddingId_idx";
ALTER TABLE "chunks" RENAME COLUMN "documentId" TO "memoryId";
ALTER TABLE "chunks"
    ADD COLUMN "userId" TEXT,
    ADD COLUMN "tokenCount" INTEGER,
    ADD COLUMN "embedding" vector(1024),
    ADD COLUMN "embeddingModel" TEXT;
UPDATE "chunks" c
SET "userId" = d."userId",
    "tokenCount" = CASE WHEN c."metadata"::jsonb->>'tokenCount' ~ '^[0-9]+$' THEN (c."metadata"::jsonb->>'tokenCount')::int END
FROM "documents" d
WHERE d."id" = c."memoryId";
DELETE FROM "chunks" WHERE "userId" IS NULL;
ALTER TABLE "chunks" ALTER COLUMN "userId" SET NOT NULL,
    DROP COLUMN "embeddingId",
    DROP COLUMN "metadata";

-- ───────────── tags: suggestedForDocumentId → memory_tags(status = suggested) ─────────────
CREATE TABLE "memory_tags" (
    "memoryId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,
    "status" "TagStatus" NOT NULL DEFAULT 'accepted',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "memory_tags_pkey" PRIMARY KEY ("memoryId","tagId")
);

INSERT INTO "memory_tags" ("memoryId", "tagId", "status", "createdAt")
SELECT "documentId", "tagId", 'accepted', "createdAt" FROM "document_tags"
ON CONFLICT DO NOTHING;

INSERT INTO "memory_tags" ("memoryId", "tagId", "status", "createdAt")
SELECT t."suggestedForDocumentId", t."id", 'suggested', t."createdAt"
FROM "tags" t
JOIN "documents" d ON d."id" = t."suggestedForDocumentId" AND d."userId" = t."userId"
ON CONFLICT DO NOTHING;

-- Автотеги, которые ни к чему не привязаны (документ удалён), больше не нужны
DELETE FROM "tags" t
WHERE t."type" = 'auto'
  AND NOT EXISTS (SELECT 1 FROM "memory_tags" mt WHERE mt."tagId" = t."id");

DROP INDEX "tags_suggestedForDocumentId_idx";
DROP INDEX "tags_userId_idx";
ALTER TABLE "tags" DROP COLUMN "suggestedForDocumentId", DROP COLUMN "type";

-- ───────────── collections ─────────────
ALTER TABLE "collections" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;
UPDATE "collections" c SET "position" = r.pos
FROM (SELECT "id", (ROW_NUMBER() OVER (PARTITION BY "userId" ORDER BY "createdAt") - 1)::int AS pos FROM "collections") r
WHERE r."id" = c."id";
DROP INDEX "collections_userId_idx";

CREATE TABLE "memory_collections" (
    "memoryId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "memory_collections_pkey" PRIMARY KEY ("memoryId","collectionId")
);

INSERT INTO "memory_collections" ("memoryId", "collectionId", "createdAt")
SELECT "documentId", "collectionId", "createdAt" FROM "document_collections"
ON CONFLICT DO NOTHING;

-- ───────────── conversations / chat_messages ─────────────
ALTER TABLE "conversations" DROP CONSTRAINT "conversations_documentId_fkey";
DROP INDEX "conversations_collectionId_idx";
DROP INDEX "conversations_documentId_idx";
DROP INDEX "conversations_userId_documentId_key";
DROP INDEX "conversations_userId_idx";
ALTER TABLE "conversations" RENAME COLUMN "documentId" TO "memoryId";
ALTER TABLE "conversations"
    ADD COLUMN "scope" "ConversationScope",
    ADD COLUMN "title" TEXT;
UPDATE "conversations" SET "scope" = (CASE
    WHEN "memoryId" IS NOT NULL THEN 'memory'
    WHEN "collectionId" IS NOT NULL THEN 'collection'
    ELSE 'global' END)::"ConversationScope";
ALTER TABLE "conversations" ALTER COLUMN "scope" SET NOT NULL;

DROP INDEX "chat_messages_conversationId_idx";
DROP INDEX "chat_messages_createdAt_idx";
ALTER TABLE "chat_messages" ADD COLUMN "sources" JSONB;
UPDATE "chat_messages"
SET "sources" = "metadata"::jsonb->'sources'
WHERE jsonb_typeof("metadata"::jsonb->'sources') = 'array';
ALTER TABLE "chat_messages" DROP COLUMN "metadata";

-- ───────────── старые таблицы ─────────────
DROP TABLE "document_collections";
DROP TABLE "document_tags";
DROP TABLE "documents";

-- ───────────── новые таблицы ─────────────
CREATE TABLE "contacts" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "avatar" TEXT,
    "relation" TEXT,
    "phone" TEXT,
    "source" "ContactSource" NOT NULL DEFAULT 'manual',
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "contacts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "memory_contacts" (
    "memoryId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    CONSTRAINT "memory_contacts_pkey" PRIMARY KEY ("memoryId","contactId")
);

CREATE TABLE "answers" (
    "memoryId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "fromMemoryHtml" TEXT NOT NULL,
    "beyondHtml" TEXT,
    CONSTRAINT "answers_pkey" PRIMARY KEY ("memoryId")
);

CREATE TABLE "answer_sources" (
    "id" TEXT NOT NULL,
    "answerMemoryId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "section" "AnswerSection" NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT,
    "memoryId" TEXT,
    CONSTRAINT "answer_sources_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "search_history" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "search_history_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "api_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "api_tokens_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "share_links" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "memoryId" TEXT,
    "collectionId" TEXT,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "share_links_pkey" PRIMARY KEY ("id")
);

-- ───────────── индексы ─────────────
CREATE INDEX "memories_userId_createdAt_idx" ON "memories"("userId", "createdAt" DESC);
CREATE INDEX "memories_userId_kind_idx" ON "memories"("userId", "kind");
CREATE INDEX "memories_userId_favorite_idx" ON "memories"("userId", "favorite");
CREATE INDEX "memories_userId_status_idx" ON "memories"("userId", "status");
CREATE INDEX "memories_userId_todoDone_todoDue_idx" ON "memories"("userId", "todoDone", "todoDue");
CREATE INDEX "assets_memoryId_kind_position_idx" ON "assets"("memoryId", "kind", "position");
CREATE INDEX "assets_userId_idx" ON "assets"("userId");
CREATE INDEX "memory_tags_tagId_idx" ON "memory_tags"("tagId");
CREATE INDEX "memory_collections_collectionId_idx" ON "memory_collections"("collectionId");
CREATE INDEX "contacts_userId_idx" ON "contacts"("userId");
CREATE UNIQUE INDEX "contacts_userId_externalId_key" ON "contacts"("userId", "externalId");
CREATE INDEX "memory_contacts_contactId_idx" ON "memory_contacts"("contactId");
CREATE INDEX "answer_sources_answerMemoryId_position_idx" ON "answer_sources"("answerMemoryId", "position");
CREATE INDEX "answer_sources_memoryId_idx" ON "answer_sources"("memoryId");
CREATE INDEX "search_history_userId_createdAt_idx" ON "search_history"("userId", "createdAt" DESC);
CREATE UNIQUE INDEX "api_tokens_tokenHash_key" ON "api_tokens"("tokenHash");
CREATE INDEX "api_tokens_userId_idx" ON "api_tokens"("userId");
CREATE UNIQUE INDEX "share_links_token_key" ON "share_links"("token");
CREATE INDEX "share_links_userId_idx" ON "share_links"("userId");
CREATE INDEX "chat_messages_conversationId_createdAt_idx" ON "chat_messages"("conversationId", "createdAt");
CREATE INDEX "chunks_memoryId_idx" ON "chunks"("memoryId");
CREATE INDEX "chunks_userId_idx" ON "chunks"("userId");
CREATE INDEX "collections_userId_position_idx" ON "collections"("userId", "position");
CREATE INDEX "conversations_userId_scope_updatedAt_idx" ON "conversations"("userId", "scope", "updatedAt" DESC);
CREATE UNIQUE INDEX "conversations_userId_memoryId_key" ON "conversations"("userId", "memoryId");

-- Индексы, которые Prisma не умеет описать в схеме (не удалять в будущих миграциях!)
CREATE INDEX "memories_searchVector_idx" ON "memories" USING GIN ("searchVector");
CREATE INDEX "chunks_embedding_idx" ON "chunks" USING hnsw ("embedding" vector_cosine_ops);

-- ───────────── внешние ключи ─────────────
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "memories" ADD CONSTRAINT "memories_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assets" ADD CONSTRAINT "assets_memoryId_fkey" FOREIGN KEY ("memoryId") REFERENCES "memories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assets" ADD CONSTRAINT "assets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_memoryId_fkey" FOREIGN KEY ("memoryId") REFERENCES "memories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "memory_tags" ADD CONSTRAINT "memory_tags_memoryId_fkey" FOREIGN KEY ("memoryId") REFERENCES "memories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "memory_tags" ADD CONSTRAINT "memory_tags_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "tags"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "memory_collections" ADD CONSTRAINT "memory_collections_memoryId_fkey" FOREIGN KEY ("memoryId") REFERENCES "memories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "memory_collections" ADD CONSTRAINT "memory_collections_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "memory_contacts" ADD CONSTRAINT "memory_contacts_memoryId_fkey" FOREIGN KEY ("memoryId") REFERENCES "memories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "memory_contacts" ADD CONSTRAINT "memory_contacts_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "answers" ADD CONSTRAINT "answers_memoryId_fkey" FOREIGN KEY ("memoryId") REFERENCES "memories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "answer_sources" ADD CONSTRAINT "answer_sources_answerMemoryId_fkey" FOREIGN KEY ("answerMemoryId") REFERENCES "answers"("memoryId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "answer_sources" ADD CONSTRAINT "answer_sources_memoryId_fkey" FOREIGN KEY ("memoryId") REFERENCES "memories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_memoryId_fkey" FOREIGN KEY ("memoryId") REFERENCES "memories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "search_history" ADD CONSTRAINT "search_history_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "share_links" ADD CONSTRAINT "share_links_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "share_links" ADD CONSTRAINT "share_links_memoryId_fkey" FOREIGN KEY ("memoryId") REFERENCES "memories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "share_links" ADD CONSTRAINT "share_links_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
