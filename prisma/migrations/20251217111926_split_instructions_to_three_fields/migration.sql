/*
  Warnings:

  - You are about to drop the column `parsingInstructions` on the `users` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "users" DROP COLUMN "parsingInstructions",
ADD COLUMN     "categorizationInstructions" TEXT,
ADD COLUMN     "taggingInstructions" TEXT,
ADD COLUMN     "visionInstructions" TEXT;
