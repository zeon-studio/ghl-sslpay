-- CreateTable
CREATE TABLE "AgencyInstallation" (
    "id" SERIAL NOT NULL,
    "companyId" TEXT NOT NULL,
    "ghlAccessToken" TEXT NOT NULL,
    "ghlRefreshToken" TEXT NOT NULL,
    "ghlTokenExpiresAt" TIMESTAMP(3) NOT NULL,
    "userId" TEXT,
    "scope" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgencyInstallation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AgencyInstallation_companyId_key" ON "AgencyInstallation"("companyId");
