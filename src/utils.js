import { randomBytes } from 'node:crypto';

export function makeJobId() {
  return randomBytes(4).toString('hex');
}

export function extractUrls(text) {
  const matches = String(text ?? '').match(/https?:\/\/[^\s<>]+/gi) ?? [];
  return [...new Set(matches.map((url) => url.replace(/[),.!?]+$/, '')))];
}

export function extractEmails(text) {
  const matches = String(text ?? '').match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
  return [...new Set(matches.map((email) => email.toLowerCase()))];
}

export function isHttpUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:')
      && Boolean(url.hostname) && !url.username && !url.password;
  } catch { return false; }
}

export function isEmail(value) {
  return typeof value === 'string' && value.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function safeFilePart(value) {
  return String(value ?? 'application')
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'application';
}

export function trimText(value, maxLength = 12000) {
  return String(value ?? '').replace(/\u0000/g, '').trim().slice(0, maxLength);
}


/**
 * Parse only salary explicitly stated as an annual GBP amount.
 * Hourly/daily/monthly figures and undisclosed pay remain unknown; do not
 * annualise without an explicit working-hours assumption.
 */
export function parseAnnualSalaryGBP(text) {
  const lines = String(text ?? '').replace(/\u00a0/g, ' ').split(/\r?\n/);
  const amountPattern = /(?:£|GBP\s*)\s*(\d{1,3}(?:,\d{3})+|\d{4,6}|\d{1,3}(?:\.\d+)?)\s*(k)?/gi;

  for (const line of lines) {
    if (!/(salary|pay|compensation|remuneration|£|GBP)/i.test(line)) continue;
    const context = line.trim();
    if (/\b(per hour|an hour|hourly|\/hour|\/hr|per day|a day|daily|\/day|per month|a month|monthly|\/month)\b/i.test(context)) continue;

    const matches = [...context.matchAll(amountPattern)];
    const amounts = matches.map((match) => {
      const raw = Number(String(match[1]).replace(/,/g, ''));
      return Math.round(raw * (match[2] ? 1000 : 1));
    }).filter((amount) => Number.isFinite(amount) && amount >= 1000 && amount <= 1000000);
    if (!amounts.length) continue;

    const explicitAnnual = /\b(per annum|per year|a year|annually|annual|yearly|p\.?a\.?)\b/i.test(context);
    const likelyAnnualSalary = /\b(salary|pay|compensation|remuneration)\b/i.test(context)
      && amounts.some((amount) => amount >= 10000);
    if (!explicitAnnual && !likelyAnnualSalary) continue;

    const rangeBetween = matches.length >= 2
      && /^(?:\s*(?:-|–|—|to)\s*(?:£|GBP)?\s*)$/i.test(context.slice(matches[0].index + matches[0][0].length, matches[1].index));
    if (rangeBetween && amounts.length >= 2) {
      return {
        minimumAnnualGBP: Math.min(amounts[0], amounts[1]),
        maximumAnnualGBP: Math.max(amounts[0], amounts[1]),
        basis: 'annual',
      };
    }
    if (/\b(up to|maximum|max\.?)\b/i.test(context)) {
      return { minimumAnnualGBP: null, maximumAnnualGBP: amounts[0], basis: 'annual' };
    }
    if (/\b(from|starting at|starting salary)\b/i.test(context)
        || /\+\s*(?:per annum|per year|annually|annual|yearly|p\.?a\.?)?\s*$/i.test(context)) {
      return { minimumAnnualGBP: amounts[0], maximumAnnualGBP: null, basis: 'annual' };
    }
    return {
      minimumAnnualGBP: amounts[0],
      maximumAnnualGBP: amounts[0],
      basis: 'annual',
    };
  }
  return { minimumAnnualGBP: null, maximumAnnualGBP: null, basis: 'unknown' };
}

/** Accept application contacts only when AI explicitly selects a value in the source post. */
export function normaliseParsedJob(result, messageText) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new Error('The AI returned an invalid job record.');
  }
  const urls = extractUrls(messageText).filter(isHttpUrl);
  const emails = extractEmails(messageText).filter(isEmail);
  const proposedUrl = isHttpUrl(result.application_url) ? result.application_url : '';
  const proposedEmail = isEmail(result.application_email) ? result.application_email.toLowerCase() : '';
  const salary = parseAnnualSalaryGBP(messageText);
  const confidenceValue = Number(result.confidence);
  const confidence = Number.isFinite(confidenceValue)
    ? Math.max(0, Math.min(1, confidenceValue)) : 0;

  return {
    isJobPost: result.is_job_post === true,
    company: trimText(result.company, 160),
    role: trimText(result.role, 160),
    location: trimText(result.location, 160),
    employmentType: trimText(result.employment_type, 100),
    description: trimText(result.description || messageText, 12000),
    // Never guess the first URL/email if the model did not identify the application contact.
    applicationUrl: urls.includes(proposedUrl) ? proposedUrl : '',
    applicationEmail: emails.includes(proposedEmail) ? proposedEmail : '',
    deadline: trimText(result.deadline, 100),
    salaryMinAnnualGBP: salary.minimumAnnualGBP,
    salaryMaxAnnualGBP: salary.maximumAnnualGBP,
    salaryBasis: salary.basis,
    confidence,
  };
}

export function escapeDiscordText(value, maxLength = 700) {
  return trimText(value || 'Not provided', maxLength)
    .replace(/[\\\x60*_{}\[\]()<>|~]/g, '\\$&')
    .replace(/@/g, '@\u200b');
}
