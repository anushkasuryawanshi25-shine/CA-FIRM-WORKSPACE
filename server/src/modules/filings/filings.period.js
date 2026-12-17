import { AppError } from '../../utils/AppError.js';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONTHLY_KEY_REGEX = /^(\d{4})-(0[1-9]|1[0-2])$/;
const QUARTERLY_KEY_REGEX = /^FY(\d{4})-(\d{2})-Q([1-4])$/;
const ANNUAL_KEY_REGEX = /^FY(\d{4})-(\d{2})$/;

const MIN_FY_YEAR = 2000;
const MAX_FY_YEAR = 2099;

export function startOfUtcDayMs(value) {
  const d = value instanceof Date ? value : new Date(value);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function getTodayUtcMidnight() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
}

export function formatShortFyEnd(startYear) {
  return String((startYear + 1) % 100).padStart(2, '0');
}

export function computeIndianFinancialYear(year, monthOneBased) {
  const fyStart = monthOneBased >= 4 ? year : year - 1;
  return `FY${fyStart}-${formatShortFyEnd(fyStart)}`;
}

/**
 * Parses a canonical filingPeriodKey regardless of enrollment's current frequency.
 * Returns deterministic frequency, label, FY, and UTC date bounds ([startMs, endMs] | null for ONE_TIME).
 */
export function parseAnyCanonicalFilingPeriodKey(rawKey) {
  if (typeof rawKey !== 'string') {
    throw new AppError(400, 'INVALID_FILING_PERIOD', 'Filing period key must be a string');
  }
  const key = rawKey.trim().toUpperCase();

  if (key === 'ONE_TIME') {
    return {
      key: 'ONE_TIME',
      frequency: 'ONE_TIME',
      periodLabel: 'One-Time Engagement',
      financialYear: null,
      periodStart: null,
      periodEnd: null,
      periodStartMs: null,
      periodEndMs: null,
    };
  }

  const mMatch = key.match(MONTHLY_KEY_REGEX);
  if (mMatch) {
    const year = Number(mMatch[1]);
    const month = Number(mMatch[2]); // 1..12
    if (year < MIN_FY_YEAR || year > MAX_FY_YEAR) {
      throw new AppError(
        400,
        'INVALID_FILING_PERIOD',
        `Monthly period year must be between ${MIN_FY_YEAR} and ${MAX_FY_YEAR}`
      );
    }
    const startMs = Date.UTC(year, month - 1, 1);
    const endMs = Date.UTC(year, month, 0); // last day of month UTC 00:00
    return {
      key,
      frequency: 'MONTHLY',
      periodLabel: `${MONTH_NAMES[month - 1]} ${year}`,
      financialYear: computeIndianFinancialYear(year, month),
      periodStart: new Date(startMs),
      periodEnd: new Date(endMs),
      periodStartMs: startMs,
      periodEndMs: endMs,
    };
  }

  const qMatch = key.match(QUARTERLY_KEY_REGEX);
  if (qMatch) {
    const fyStart = Number(qMatch[1]);
    const fyEndTwo = qMatch[2];
    const quarter = Number(qMatch[3]);
    if (fyStart < MIN_FY_YEAR || fyStart > MAX_FY_YEAR) {
      throw new AppError(
        400,
        'INVALID_FILING_PERIOD',
        `Quarterly FY start year must be between ${MIN_FY_YEAR} and ${MAX_FY_YEAR}`
      );
    }
    if (fyEndTwo !== formatShortFyEnd(fyStart)) {
      throw new AppError(
        400,
        'INVALID_FILING_PERIOD',
        `Financial year end digits must consecutively match FY${fyStart}-${formatShortFyEnd(fyStart)}-Q${quarter}`
      );
    }

    let startMs;
    let endMs;
    let rangeText;
    if (quarter === 1) {
      startMs = Date.UTC(fyStart, 3, 1); // Apr 1
      endMs = Date.UTC(fyStart, 5, 30); // Jun 30
      rangeText = `Apr–Jun ${fyStart}`;
    } else if (quarter === 2) {
      startMs = Date.UTC(fyStart, 6, 1); // Jul 1
      endMs = Date.UTC(fyStart, 8, 30); // Sep 30
      rangeText = `Jul–Sep ${fyStart}`;
    } else if (quarter === 3) {
      startMs = Date.UTC(fyStart, 9, 1); // Oct 1
      endMs = Date.UTC(fyStart, 11, 31); // Dec 31
      rangeText = `Oct–Dec ${fyStart}`;
    } else {
      startMs = Date.UTC(fyStart + 1, 0, 1); // Jan 1
      endMs = Date.UTC(fyStart + 1, 2, 31); // Mar 31
      rangeText = `Jan–Mar ${fyStart + 1}`;
    }

    const fy = `FY${fyStart}-${fyEndTwo}`;
    return {
      key,
      frequency: 'QUARTERLY',
      periodLabel: `Q${quarter} ${fy} (${rangeText})`,
      financialYear: fy,
      periodStart: new Date(startMs),
      periodEnd: new Date(endMs),
      periodStartMs: startMs,
      periodEndMs: endMs,
    };
  }

  const aMatch = key.match(ANNUAL_KEY_REGEX);
  if (aMatch) {
    const fyStart = Number(aMatch[1]);
    const fyEndTwo = aMatch[2];
    if (fyStart < MIN_FY_YEAR || fyStart > MAX_FY_YEAR) {
      throw new AppError(
        400,
        'INVALID_FILING_PERIOD',
        `Annual FY start year must be between ${MIN_FY_YEAR} and ${MAX_FY_YEAR}`
      );
    }
    if (fyEndTwo !== formatShortFyEnd(fyStart)) {
      throw new AppError(
        400,
        'INVALID_FILING_PERIOD',
        `Financial year end digits must consecutively match FY${fyStart}-${formatShortFyEnd(fyStart)}`
      );
    }
    const startMs = Date.UTC(fyStart, 3, 1); // Apr 1
    const endMs = Date.UTC(fyStart + 1, 2, 31); // Mar 31
    const fy = `FY${fyStart}-${fyEndTwo}`;
    return {
      key,
      frequency: 'ANNUAL',
      periodLabel: `${fy} (Annual)`,
      financialYear: fy,
      periodStart: new Date(startMs),
      periodEnd: new Date(endMs),
      periodStartMs: startMs,
      periodEndMs: endMs,
    };
  }

  throw new AppError(
    400,
    'INVALID_FILING_PERIOD',
    'Filing period key must use canonical format: YYYY-MM, FYyyyy-yy-QN, FYyyyy-yy, or ONE_TIME'
  );
}

/**
 * Resolves effective frequency for an enrollment (recurrence rule takes precedence over service default).
 */
export function resolveEffectiveEnrollmentFrequency(enrollment) {
  return enrollment?.recurrenceRule?.frequency || enrollment?.service?.defaultFrequency || null;
}

export function assertHistoricalPeriodWithinEnrollmentDates({ filingPeriodKey, enrollment, conflictStatus = 400 }) {
  const parsed = parseAnyCanonicalFilingPeriodKey(filingPeriodKey);
  if (parsed.frequency === 'ONE_TIME') {
    return parsed;
  }

  const enrStartMs = startOfUtcDayMs(enrollment.startDate);
  const enrEndMs = enrollment.endDate ? startOfUtcDayMs(enrollment.endDate) : null;

  if (parsed.periodEndMs < enrStartMs || (enrEndMs !== null && parsed.periodStartMs > enrEndMs)) {
    throw new AppError(
      conflictStatus,
      'PERIOD_OUTSIDE_ENROLLMENT',
      `Filing period "${parsed.key}" falls outside the enrollment effective date range`
    );
  }

  return parsed;
}

/**
 * Validates that a supplied filingPeriodKey conforms strictly to the enrollment's effective frequency,
 * derives deterministic periodLabel, financialYear, and checks enrollment effective date boundaries.
 */
export function resolveFilingPeriodForEnrollment({ rawKey, enrollment, referenceDate = getTodayUtcMidnight() }) {
  const effectiveFrequency = resolveEffectiveEnrollmentFrequency(enrollment);
  if (!effectiveFrequency) {
    throw new AppError(400, 'INVALID_FILING_PERIOD', 'Unable to resolve effective frequency for this enrollment');
  }

  const parsed = parseAnyCanonicalFilingPeriodKey(rawKey);
  if (parsed.frequency !== effectiveFrequency) {
    const expectedFormats = {
      MONTHLY: 'YYYY-MM (e.g., 2026-12)',
      QUARTERLY: 'FYyyyy-yy-QN (e.g., FY2026-27-Q3)',
      ANNUAL: 'FYyyyy-yy (e.g., FY2026-27)',
      ONE_TIME: 'ONE_TIME',
    };
    throw new AppError(
      400,
      'INVALID_FILING_PERIOD',
      `Period key "${parsed.key}" does not match enrollment effective frequency ${effectiveFrequency}. Expected format: ${expectedFormats[effectiveFrequency]}`
    );
  }

  if (parsed.frequency === 'ONE_TIME') {
    const refUtc = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
    const fy = computeIndianFinancialYear(refUtc.getUTCFullYear(), refUtc.getUTCMonth() + 1);
    const serviceCode = enrollment?.service?.code || 'SERVICE';
    return {
      ...parsed,
      periodLabel: `One-Time Engagement (${serviceCode})`,
      financialYear: fy,
    };
  }

  // Periodic frequency must overlap the enrollment's active effective window [startDate, endDate]
  return assertHistoricalPeriodWithinEnrollmentDates({
    filingPeriodKey: parsed.key,
    enrollment,
    conflictStatus: 400,
  });
}

/**
 * Checks whether a candidate canonical filing period overlaps any non-CANCELLED existing filings
 * under the same ClientService enrollment (handling cross-frequency and ONE_TIME switches deterministically).
 *
 * ONE_TIME policy:
 * Because enrollment startDate/endDate can be mutated after historical creation while ONE_TIME has no
 * separate period-start/end columns, any non-CANCELLED ONE_TIME filing is conservatively treated as
 * covering the entire enrollment lifecycle for cross-frequency overlap prevention (blocking new periodic
 * filings while active/historical, and blocking new ONE_TIME if non-cancelled periodic filings exist).
 */
export function assertNoOverlappingPeriod({ candidateKey, existingFilings, excludeFilingId = null }) {
  const candidate = parseAnyCanonicalFilingPeriodKey(candidateKey);

  for (const row of existingFilings) {
    if (excludeFilingId && row.id === excludeFilingId) {
      continue;
    }

    const rowKey = String(row.filingPeriodKey || '').trim().toUpperCase();

    // Exact canonical key match (even on CANCELLED rows) violates UNIQUE(clientServiceId, filingPeriodKey)
    if (rowKey === candidate.key) {
      throw new AppError(
        409,
        'DUPLICATE_FILING_PERIOD',
        `A filing for period "${candidate.key}" already exists for this enrollment (${row.status})`
      );
    }

    // Cancelled records do not block different canonical keys unless reopened
    if (row.status === 'CANCELLED') {
      continue;
    }

    let existingParsed;
    try {
      existingParsed = parseAnyCanonicalFilingPeriodKey(rowKey);
    } catch {
      // Fail-closed if an unrecognized legacy key exists alongside a candidate
      throw new AppError(
        409,
        'OVERLAPPING_FILING_PERIOD',
        `Existing filing "${rowKey}" prevents creating period "${candidate.key}" under the same enrollment`
      );
    }

    // Conservative ONE_TIME rule independent of mutable enrollment dates
    if (candidate.frequency === 'ONE_TIME' || existingParsed.frequency === 'ONE_TIME') {
      throw new AppError(
        409,
        'OVERLAPPING_FILING_PERIOD',
        `Cannot create "${candidate.key}" because non-cancelled filing "${rowKey}" (${existingParsed.frequency}) already exists for this enrollment`
      );
    }

    const overlaps =
      candidate.periodStartMs <= existingParsed.periodEndMs &&
      existingParsed.periodStartMs <= candidate.periodEndMs;

    if (overlaps) {
      throw new AppError(
        409,
        'OVERLAPPING_FILING_PERIOD',
        `Filing period "${candidate.key}" overlaps existing ${existingParsed.frequency} filing "${rowKey}" (${row.status}) under the same enrollment`
      );
    }
  }
}
