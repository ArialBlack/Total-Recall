-- Android app: sign-in through the browser (one-time codes), the app a token belongs to, memories from the phone
ALTER TYPE "MemorySource" ADD VALUE 'android';

ALTER TABLE "api_tokens" ADD COLUMN "client" TEXT;

CREATE TABLE "device_codes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "client" TEXT NOT NULL,
    "deviceName" TEXT NOT NULL,
    "challenge" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "device_codes_codeHash_key" ON "device_codes"("codeHash");
CREATE INDEX "device_codes_userId_idx" ON "device_codes"("userId");

ALTER TABLE "device_codes" ADD CONSTRAINT "device_codes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
