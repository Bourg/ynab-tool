-- Replace the hashedPassword + salt columns with one self-describing
-- passwordHash, and add sessionVersion for session revocation.
--
-- Existing PBKDF2 hashes are converted to
--   $pbkdf2-sha512$i=654321,l=128$<salt>$<hash>
-- where <salt> is the salt column verbatim (a hex string that the old code
-- passed to pbkdf2 as a UTF-8 string, not decoded bytes) and <hash> is the
-- 128-byte derived key in hex. app/server/password.ts verifies this format and
-- re-hashes with Argon2id on the user's next successful login.

-- AlterTable
ALTER TABLE "User" ADD COLUMN "passwordHash" TEXT,
ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;

UPDATE "User"
SET "passwordHash" = '$pbkdf2-sha512$i=654321,l=128$' || "salt" || '$' || "hashedPassword";

ALTER TABLE "User" ALTER COLUMN "passwordHash" SET NOT NULL;

-- DropIndex
DROP INDEX "User_hashedPassword_key";

-- DropIndex
DROP INDEX "User_salt_key";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "hashedPassword",
DROP COLUMN "salt";
