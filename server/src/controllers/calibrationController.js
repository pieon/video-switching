const { prisma } = require('../config/database');

const VALID_KINDS = ['calibration', 'validation'];

// Client epoch-ms (or ISO string) -> Date, or null if not a valid time.
function toDate(value) {
  const d = new Date(value);
  return value != null && Number.isFinite(d.getTime()) ? d : null;
}

// Optional whole number: null when absent, undefined when present but invalid.
function optionalInt(value) {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : undefined;
}

/**
 * Store one finished calibration or validation attempt with its targets.
 * The attempt number is counted here, so it survives page reloads.
 * @route POST /api/calibration
 */
async function logAttempt(req, res) {
  try {
    const { kind, calibrationAttemptId, overallPercent, passed, targets } = req.body;
    const fail = (error) => res.status(400).json({ success: false, error });

    if (!VALID_KINDS.includes(kind)) {
      return fail(`kind must be one of: ${VALID_KINDS.join(', ')}`);
    }
    const startedAt = toDate(req.body.startedAt);
    const endedAt = toDate(req.body.endedAt);
    if (!startedAt || !endedAt) return fail('startedAt and endedAt must be valid times');
    if (!Array.isArray(targets) || targets.length === 0) return fail('targets must be a non-empty array');

    const targetRows = [];
    for (const [i, t] of targets.entries()) {
      const x = Number(t.x);
      const y = Number(t.y);
      const shownAt = toDate(t.shownAt);
      const hiddenAt = toDate(t.hiddenAt);
      const stats = {
        percentInROI: optionalInt(t.percentInROI),
        offsetCm: optionalInt(t.offsetCm),
        meanDistPx: optionalInt(t.meanDistPx),
        sampleCount: optionalInt(t.sampleCount),
      };
      if (
        typeof t.label !== 'string' ||
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !shownAt ||
        !hiddenAt ||
        Object.values(stats).includes(undefined)
      ) {
        return fail(`target ${i + 1} is invalid`);
      }
      targetRows.push({ order: i + 1, label: t.label, x, y, shownAt, hiddenAt, ...stats });
    }

    const overall = optionalInt(overallPercent);
    if (overall === undefined) return fail('overallPercent must be a number');

    // A validation must point at one of this participant's own calibrations.
    if (calibrationAttemptId) {
      const parent = await prisma.calibrationAttempt.findFirst({
        where: { id: calibrationAttemptId, userId: req.user.id, kind: 'calibration' },
      });
      if (!parent) return fail('calibrationAttemptId not found');
    }

    const previous = await prisma.calibrationAttempt.count({
      where: { userId: req.user.id, kind },
    });

    const attempt = await prisma.calibrationAttempt.create({
      data: {
        userId: req.user.id,
        kind,
        attemptNumber: previous + 1,
        calibrationAttemptId: calibrationAttemptId || null,
        startedAt,
        endedAt,
        overallPercent: overall,
        passed: typeof passed === 'boolean' ? passed : null,
        targets: { create: targetRows },
      },
    });

    res.status(201).json({
      success: true,
      data: { id: attempt.id, attemptNumber: attempt.attemptNumber },
    });
  } catch (error) {
    console.error('Log calibration attempt error:', error);
    res.status(500).json({ success: false, error: 'Failed to log calibration attempt' });
  }
}

/**
 * Mark the attempts the experiment went on with. Clears the flag on this
 * participant's other attempts first, so a later recalibration replaces it.
 * @route PUT /api/calibration/used
 */
async function markUsed(req, res) {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => typeof id === 'string')) {
      return res.status(400).json({ success: false, error: 'ids must be a non-empty array of strings' });
    }

    await prisma.$transaction([
      prisma.calibrationAttempt.updateMany({
        where: { userId: req.user.id },
        data: { usedForExperiment: false },
      }),
      prisma.calibrationAttempt.updateMany({
        where: { userId: req.user.id, id: { in: ids } },
        data: { usedForExperiment: true },
      }),
    ]);

    res.json({ success: true });
  } catch (error) {
    console.error('Mark calibration used error:', error);
    res.status(500).json({ success: false, error: 'Failed to mark calibration used' });
  }
}

module.exports = { logAttempt, markUsed };
