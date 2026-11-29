import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import {
  chooseApplicationForm,
  fillApplicationStep,
  findActionButton,
  protectedQuestion,
  resolveCandidateValue,
} from './form-engine.js';

export { protectedQuestion, resolveCandidateValue };

export function hostIsAllowed(rawUrl, allowedHosts) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    return [...(allowedHosts ?? [])].some((allowed) => {
      const domain = String(allowed).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '');
      return domain && (host === domain || host.endsWith('.' + domain));
    });
  } catch { return false; }
}

export function emailDomainIsAllowed(email, allowedDomains) {
  if (typeof email !== 'string' || !email.includes('@')) return false;
  const domain = email.split('@').at(-1).toLowerCase();
  return [...(allowedDomains ?? [])].some((allowed) => {
    const normal = String(allowed).trim().toLowerCase();
    return normal && (domain === normal || domain.endsWith('.' + normal));
  });
}

async function bodyText(scope) {
  return (await scope.locator('body').innerText({ timeout: 5000 }).catch(() => '')).slice(0, 16000);
}

async function isBlockedPage(page, frames = []) {
  for (const scope of [page, ...frames]) {
    const body = await bodyText(scope);
    if (/captcha|recaptcha|hcaptcha|verify you are human|checking your browser|unusual traffic|automated access|access denied|cloudflare ray id|sign in to apply|log in to apply|create an account to apply|robot check/i.test(body)) {
      return true;
    }
  }
  return false;
}

function candidateFrames(page, allowedHosts) {
  return page.frames().filter((frame) => {
    if (frame === page.mainFrame()) return hostIsAllowed(page.url(), allowedHosts);
    return hostIsAllowed(frame.url(), allowedHosts);
  });
}

async function locateApplicationForm(page, allowedHosts) {
  const frames = candidateFrames(page, allowedHosts);
  let best = null;
  let bestScore = -1;
  for (const frame of frames) {
    const form = await chooseApplicationForm(frame);
    if (!form) continue;
    const score = await form.locator('input,select,textarea,[role="textbox"],[role="combobox"],[contenteditable="true"]').count().catch(() => 0);
    if (score > bestScore) {
      best = { frame, form, score };
      bestScore = score;
    }
  }
  return best;
}

async function verifyFormDestination(form, frame, allowedHosts) {
  const action = await form.evaluate((element) => {
    if (element.tagName.toLowerCase() === 'form') return element.action || window.location.href;
    const nested = element.querySelector('form');
    return nested ? (nested.action || window.location.href) : window.location.href;
  }).catch(() => frame.url());
  return hostIsAllowed(action, allowedHosts);
}

async function findConfirmation(page, frame) {
  const pattern = /application (has been )?(submitted|received)|thank you for applying|successfully applied|we have received your application|we've received your application|application complete|submission successful/i;
  for (const scope of [frame, page]) {
    const confirmation = scope.getByText(pattern).first();
    const found = await confirmation.waitFor({ state: 'visible', timeout: 4000 }).then(() => true).catch(() => false);
    if (found) return (await confirmation.innerText().catch(() => '')).slice(0, 500);
  }
  return '';
}

export async function submitApplicationWithBrowser({ job, profile, pack, config }) {
  if (!hostIsAllowed(job.applicationUrl, config.autoApply.allowedHosts)) {
    return { outcome: 'skipped', reason: 'The application site is not on the configured HTTPS allowlist.' };
  }
  if (!profile.personal?.firstName || !profile.personal?.lastName || !profile.personal?.email) {
    return { outcome: 'skipped', reason: 'The application profile needs first name, last name, and email.' };
  }

  await mkdir(config.browserProfileDir, { recursive: true });
  const context = await chromium.launchPersistentContext(config.browserProfileDir, {
    headless: config.autoApply.headless,
    acceptDownloads: false,
    viewport: { width: 1365, height: 900 },
  });
  let submitted = false;
  try {
    const page = context.pages()[0] ?? await context.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(job.applicationUrl, { waitUntil: 'domcontentloaded', timeout: 35000 });

    if (!hostIsAllowed(page.url(), config.autoApply.allowedHosts)) {
      return { outcome: 'skipped', reason: 'The application link redirected outside the configured allowlist.' };
    }
    if (await isBlockedPage(page)) {
      return { outcome: 'skipped', reason: 'The site requires login, CAPTCHA, bot verification, or blocks automated access.' };
    }

    let stepsCompleted = 0;
    const maxSteps = 8;
    while (stepsCompleted < maxSteps) {
      const located = await locateApplicationForm(page, config.autoApply.allowedHosts);
      if (!located) {
        return { outcome: 'skipped', reason: 'No accessible application form was found in the page or approved embedded frames.' };
      }
      const { frame } = located;
      const form = located.form;

      if (!hostIsAllowed(frame.url(), config.autoApply.allowedHosts)
          || !(await verifyFormDestination(form, frame, config.autoApply.allowedHosts))) {
        return { outcome: 'skipped', reason: 'The application form or its embedded frame uses a host outside the configured allowlist.' };
      }
      if (await isBlockedPage(page, candidateFrames(page, config.autoApply.allowedHosts))) {
        return { outcome: 'skipped', reason: 'The application flow requires login, CAPTCHA, bot verification, or blocked access.' };
      }

      const result = await fillApplicationStep({ form, profile, pack, scope: frame });
      if (result.unresolved.length) {
        return {
          outcome: 'skipped',
          reason: 'The form has required fields that cannot be answered from your saved profile: ' + result.unresolved.slice(0, 8).join(', '),
        };
      }

      const submitButton = await findActionButton(form, 'submit');
      if (submitButton) {
        await submitButton.click();
        submitted = true;
        await page.waitForTimeout(800);
        if (!hostIsAllowed(page.url(), config.autoApply.allowedHosts)
            || !hostIsAllowed(frame.url(), config.autoApply.allowedHosts)) {
          return { outcome: 'unknown', reason: 'The site redirected outside the allowlist after submit. Check the application status before retrying.' };
        }
        const confirmation = await findConfirmation(page, frame);
        if (confirmation) return { outcome: 'submitted', confirmation, stepsCompleted };
        return { outcome: 'unknown', reason: 'The submit action was clicked, but no clear confirmation appeared. Do not retry automatically.' };
      }

      const nextButton = await findActionButton(form, 'next');
      if (!nextButton) {
        return { outcome: 'skipped', reason: 'The form has no recognised Next/Continue control or unambiguous final submit button.' };
      }

      const previousUrl = frame.url();
      const previousText = (await bodyText(frame)).slice(0, 6000);
      await nextButton.click();
      stepsCompleted += 1;
      await page.waitForTimeout(900);

      if (!hostIsAllowed(page.url(), config.autoApply.allowedHosts)) {
        return { outcome: 'skipped', reason: 'The application flow navigated outside the configured allowlist.' };
      }
      if (await isBlockedPage(page, candidateFrames(page, config.autoApply.allowedHosts))) {
        return { outcome: 'skipped', reason: 'The next application step requires login, CAPTCHA, or bot verification.' };
      }

      const newFrame = candidateFrames(page, config.autoApply.allowedHosts)
        .find((item) => item === frame) ?? candidateFrames(page, config.autoApply.allowedHosts)[0];
      if (!newFrame) return { outcome: 'skipped', reason: 'The application step moved to a frame outside the approved hosts.' };
      const nextText = (await bodyText(newFrame)).slice(0, 6000);
      if (newFrame.url() === previousUrl && nextText === previousText) {
        return { outcome: 'skipped', reason: 'The site did not advance to the next step; it may require a custom field or validation rule.' };
      }
    }

    return { outcome: 'skipped', reason: 'The application exceeded the eight-step support limit.' };
  } catch (error) {
    return submitted
      ? { outcome: 'unknown', reason: 'The submit action may have reached the site, but confirmation failed: ' + error.message }
      : { outcome: 'skipped', reason: 'The application form could not be completed safely: ' + error.message };
  } finally {
    await context.close().catch(() => {});
  }
}
