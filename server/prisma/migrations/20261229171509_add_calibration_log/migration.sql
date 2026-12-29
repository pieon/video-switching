-- CreateTable
CREATE TABLE "calibration_attempts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "calibrationAttemptId" TEXT,
    "startedAt" DATETIME NOT NULL,
    "endedAt" DATETIME NOT NULL,
    "overallPercent" INTEGER,
    "passed" BOOLEAN,
    "usedForExperiment" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "calibration_attempts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "calibration_targets" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "attemptId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "x" REAL NOT NULL,
    "y" REAL NOT NULL,
    "shownAt" DATETIME NOT NULL,
    "hiddenAt" DATETIME NOT NULL,
    "percentInROI" INTEGER,
    "offsetCm" INTEGER,
    "meanDistPx" INTEGER,
    "sampleCount" INTEGER,
    CONSTRAINT "calibration_targets_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "calibration_attempts" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
