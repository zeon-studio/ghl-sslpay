-- CreateTable
CREATE TABLE "LocationProvider" (
    "id" SERIAL NOT NULL,
    "locationId" TEXT NOT NULL,
    "ghlAccessToken" TEXT NOT NULL,
    "ghlRefreshToken" TEXT NOT NULL,
    "ghlTokenExpiresAt" TIMESTAMP(3) NOT NULL,
    "sslczStoreId" TEXT NOT NULL,
    "sslczStorePasswordEnc" TEXT NOT NULL,
    "sslczEnvironment" TEXT NOT NULL DEFAULT 'sandbox',
    "providerType" TEXT NOT NULL DEFAULT 'OneTime',
    "liveApiKey" TEXT NOT NULL,
    "livePublishableKey" TEXT NOT NULL,
    "testApiKey" TEXT NOT NULL,
    "testPublishableKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LocationProvider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transaction" (
    "id" SERIAL NOT NULL,
    "locationId" TEXT NOT NULL,
    "tranId" TEXT NOT NULL,
    "valId" TEXT,
    "ghlOrderId" TEXT,
    "ghlTransactionId" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BDT',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "cardType" TEXT,
    "bankTranId" TEXT,
    "rawGatewayPayload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" SERIAL NOT NULL,
    "locationId" TEXT NOT NULL,
    "ghlSubscriptionId" TEXT NOT NULL,
    "pattern" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "nextChargeAt" TIMESTAMP(3),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookLog" (
    "id" SERIAL NOT NULL,
    "source" TEXT NOT NULL,
    "locationId" TEXT,
    "tranId" TEXT,
    "payload" JSONB NOT NULL,
    "processed" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LocationProvider_locationId_key" ON "LocationProvider"("locationId");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_tranId_key" ON "Transaction"("tranId");

-- CreateIndex
CREATE INDEX "Transaction_locationId_idx" ON "Transaction"("locationId");

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_ghlSubscriptionId_key" ON "Subscription"("ghlSubscriptionId");

-- CreateIndex
CREATE INDEX "Subscription_locationId_idx" ON "Subscription"("locationId");

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "LocationProvider"("locationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "LocationProvider"("locationId") ON DELETE RESTRICT ON UPDATE CASCADE;
