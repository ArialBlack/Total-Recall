-- Поиск (этап 8): в полнотекстовый индекс попадают теги, сайт, магазин, категория и домен ссылки.
-- Generated-колонка читает только свою строку, поэтому принятые теги памяти копируются
-- в "tagNames" триггерами на memory_tags и tags.

ALTER TABLE "memories" ADD COLUMN "tagNames" TEXT;

-- Принятые теги памяти через пробел (по алфавиту); NULL — тегов нет
CREATE FUNCTION "memory_tag_names_refresh"(mid TEXT) RETURNS void LANGUAGE plpgsql AS $$
DECLARE names TEXT;
BEGIN
  SELECT string_agg(t."name", ' ' ORDER BY t."name") INTO names
  FROM "memory_tags" mt JOIN "tags" t ON t."id" = mt."tagId"
  WHERE mt."memoryId" = mid AND mt."status" = 'accepted';
  UPDATE "memories" SET "tagNames" = names WHERE "id" = mid AND "tagNames" IS DISTINCT FROM names;
END $$;

CREATE FUNCTION "memory_tags_changed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM "memory_tag_names_refresh"(OLD."memoryId"); END IF;
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW."memoryId" IS DISTINCT FROM OLD."memoryId") THEN
    PERFORM "memory_tag_names_refresh"(NEW."memoryId");
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER "memory_tags_names" AFTER INSERT OR UPDATE OR DELETE ON "memory_tags"
  FOR EACH ROW EXECUTE FUNCTION "memory_tags_changed"();

CREATE FUNCTION "tags_renamed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM "memory_tag_names_refresh"(mt."memoryId") FROM "memory_tags" mt WHERE mt."tagId" = NEW."id";
  RETURN NULL;
END $$;

CREATE TRIGGER "tags_names" AFTER UPDATE OF "name" ON "tags"
  FOR EACH ROW WHEN (OLD."name" IS DISTINCT FROM NEW."name") EXECUTE FUNCTION "tags_renamed"();

-- Уже сохранённые теги
UPDATE "memories" m SET "tagNames" = s.names
FROM (
  SELECT mt."memoryId", string_agg(t."name", ' ' ORDER BY t."name") AS names
  FROM "memory_tags" mt JOIN "tags" t ON t."id" = mt."tagId"
  WHERE mt."status" = 'accepted'
  GROUP BY mt."memoryId"
) s
WHERE s."memoryId" = m."id";

-- Индекс заново. Конфигурация russian: русские слова — russian_stem, латиница — english_stem.
-- A — заголовок; B — теги, описание, саммари, заметка, сайт, магазин, категория; C — текст; D — домен ссылки
DROP INDEX "memories_searchVector_idx";
ALTER TABLE "memories" DROP COLUMN "searchVector";
ALTER TABLE "memories" ADD COLUMN "searchVector" tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('russian'::regconfig, COALESCE("title", '')), 'A') ||
    setweight(to_tsvector('russian'::regconfig,
        COALESCE("tagNames", '') || ' ' || COALESCE("excerpt", '') || ' ' || COALESCE("summary", '') || ' ' ||
        COALESCE("note", '') || ' ' || COALESCE("siteName", '') || ' ' || COALESCE("store", '') || ' ' || COALESCE("category", '')), 'B') ||
    setweight(to_tsvector('russian'::regconfig, LEFT(COALESCE("contentText", ''), 200000)), 'C') ||
    -- "https://www.youtube.com/watch?v=…" → "youtube com"
    setweight(to_tsvector('russian'::regconfig,
        translate(regexp_replace(COALESCE("url", ''), '^[a-z]+://(www\.)?([^/?#:]*).*$', '\2', 'i'), '.', ' ')), 'D')
) STORED;
CREATE INDEX "memories_searchVector_idx" ON "memories" USING GIN ("searchVector");
