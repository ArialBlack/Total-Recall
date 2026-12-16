-- Telegram @username and first name of a linked account (Settings shows them)
ALTER TABLE "telegram_links" ADD COLUMN "username" TEXT, ADD COLUMN "firstName" TEXT;
