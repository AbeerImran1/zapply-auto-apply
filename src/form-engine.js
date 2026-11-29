const NORMALISE = (value) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function normaliseLabel(value) {
  return NORMALISE(value);
}

export function protectedQuestion(label) {
  return /\b(disability|disabled|medical|health|race|ethnic|ethnicity|gender|sexual orientation|religion|belief|veteran|military service|criminal record|conviction|background check consent|date of birth|birth date|age|equal opportunity|diversity|demographic|i certify|i attest|i agree|i confirm|i declare|terms and conditions|electronic signature|signature|consent|waiver|national insurance|social security|passport number|bank account|sort code|payment details|immigration document|visa number)\b/i.test(label);
}

export function fieldContext(meta) {
  return NORMALISE([
    meta.question, meta.label, meta.ariaLabel, meta.ariaLabelledBy,
    meta.placeholder, meta.name, meta.id, meta.autocomplete, meta.title,
    meta.dataLabel, meta.testId, meta.automationId,
  ].join(' '));
}

export function resolveCandidateValue(meta, profile) {
  const context = fieldContext(meta);
  if (protectedQuestion(context)) return { kind: 'blocked', reason: 'Protected, legal, identity, or consent question.' };

  const personal = profile.personal ?? {};
  const work = profile.workAuthorisation ?? {};
  const availability = profile.availability ?? {};
  const answers = profile.answers ?? {};

  const labels = [meta.question, meta.label, meta.ariaLabel, meta.name, meta.id]
    .map(NORMALISE).filter(Boolean);
  for (const [key, answer] of Object.entries(answers)) {
    const normalizedKey = NORMALISE(key);
    if (normalizedKey && labels.some((label) => label === normalizedKey) && answer !== undefined
        && answer !== null && String(answer).trim() !== '') {
      return { kind: 'value', value: String(answer).trim(), source: 'explicit_answer' };
    }
  }

  const rules = [
    [/\b(first name|given name|forename)\b/i, personal.firstName],
    [/\b(last name|family name|surname)\b/i, personal.lastName],
    [/\b(full name|candidate name|applicant name)\b/i, [personal.firstName, personal.lastName].filter(Boolean).join(' ')],
    [/\b(email|e mail|email address)\b/i, personal.email],
    [/\b(phone|mobile|telephone)\b/i, personal.phone],
    [/\b(linkedin)\b/i, personal.linkedinUrl],
    [/\b(github|git hub)\b/i, personal.githubUrl],
    [/\b(portfolio|personal website|website url)\b/i, personal.portfolioUrl],
    [/\b(postcode|postal code|zip code)\b/i, personal.postalCode],
    [/\b(address line 1|street address|address)\b/i, personal.addressLine1],
    [/\b(address line 2|apartment|flat number)\b/i, personal.addressLine2],
    [/\b(city|town|current location|city of residence)\b/i, personal.city],
    [/\b(country|country of residence)\b/i, personal.country],
    [/\b(notice period)\b/i, availability.noticePeriod],
    [/\b(available start date|when can you start|availability date)\b/i, availability.startDate],
    [/\b(internship availability|internship start|summer internship availability)\b/i, availability.internshipAvailability],
    [/\b(authorized|authorised) to work|right to work|legally eligible to work/i,
      work.authorisedToWork === true ? 'Yes' : work.authorisedToWork === false ? 'No' : undefined],
    [/\b(require|need) (visa )?sponsorship|sponsorship (required|needed)/i,
      work.requiresSponsorship === true ? 'Yes' : work.requiresSponsorship === false ? 'No' : undefined],
    [/\b(resume|curriculum vitae|cv upload)\b/i, '__RESUME_FILE__'],
    [/\b(cover letter|coverletter)\b/i, '__COVER_FILE__'],
  ];

  for (const [pattern, value] of rules) {
    if (pattern.test(context) && value !== undefined && value !== null && String(value).trim()) {
      return value === '__RESUME_FILE__' ? { kind: 'file', key: 'cv' }
        : value === '__COVER_FILE__' ? { kind: 'file', key: 'cover' }
          : { kind: 'value', value: String(value), source: 'profile' };
    }
  }
  return { kind: 'unknown', reason: 'No explicitly configured answer matches this field.' };
}

export async function inspectField(locator) {
  return locator.evaluate((element) => {
    const textOf = (node) => node?.innerText?.trim?.() || node?.textContent?.trim?.() || '';
    const labelledBy = (element.getAttribute('aria-labelledby') || '').split(/\s+/)
      .map((id) => document.getElementById(id)).filter(Boolean).map(textOf).join(' ');
    const wrappingLabel = element.closest('label');
    const fieldset = element.closest('fieldset');
    const legend = fieldset?.querySelector('legend');
    const group = element.closest('[data-field], [data-automation-id], [data-testid], .form-group, .field, [class*="formField"], [class*="field-container"]');
    const labelNodes = Array.from(element.labels || []).map(textOf);
    const nearbyLabel = group?.querySelector('label, [class*="label"], [data-automation-id*="label"], [data-testid*="label"]');
    const question = [textOf(legend), textOf(nearbyLabel)].filter(Boolean).join(' ');
    const tag = element.tagName.toLowerCase();
    return {
      tag,
      type: (element.getAttribute('type') || '').toLowerCase(),
      role: element.getAttribute('role') || '',
      name: element.getAttribute('name') || '',
      id: element.id || '',
      placeholder: element.getAttribute('placeholder') || '',
      ariaLabel: element.getAttribute('aria-label') || '',
      ariaLabelledBy: labelledBy,
      title: element.getAttribute('title') || '',
      autocomplete: element.getAttribute('autocomplete') || '',
      dataLabel: element.getAttribute('data-label') || '',
      testId: element.getAttribute('data-testid') || '',
      automationId: element.getAttribute('data-automation-id') || '',
      required: Boolean(element.required || element.getAttribute('aria-required') === 'true'),
      disabled: Boolean(element.disabled || element.getAttribute('aria-disabled') === 'true'),
      checked: Boolean(element.checked || element.getAttribute('aria-checked') === 'true'),
      multiple: Boolean(element.multiple),
      contentEditable: element.getAttribute('contenteditable') === 'true',
      label: [...labelNodes, textOf(wrappingLabel)].filter(Boolean).join(' '),
      question,
      value: element.value ?? '',
      options: tag === 'select'
        ? Array.from(element.options).map((option) => ({ value: option.value, text: option.textContent?.trim() || '', disabled: option.disabled }))
        : [],
    };
  });
}

export function optionMatch(options, wanted) {
  const normalWanted = NORMALISE(wanted);
  if (!normalWanted) return null;
  const usable = options.filter((option) => !option.disabled && option.value !== '');
  return usable.find((option) => NORMALISE(option.text) === normalWanted || NORMALISE(option.value) === normalWanted)
    ?? usable.find((option) => NORMALISE(option.text).includes(normalWanted) || normalWanted.includes(NORMALISE(option.text)))
    ?? null;
}

export async function chooseApplicationForm(scope) {
  const selectors = ['form', '[role="form"]'];
  let best = null;
  let bestScore = -1;

  for (const selector of selectors) {
    const candidates = scope.locator(selector);
    const count = await candidates.count().catch(() => 0);
    for (let index = 0; index < count; index += 1) {
      const candidate = candidates.nth(index);
      if (!(await candidate.isVisible().catch(() => false))) continue;
      const text = (await candidate.innerText().catch(() => '')).slice(0, 10000);
      const fields = candidate.locator('input,select,textarea,[role="textbox"],[role="combobox"],[contenteditable="true"]');
      const fieldCount = await fields.count().catch(() => 0);
      if (!fieldCount) continue;
      const applicationContext = /\b(application|resume|curriculum vitae|cover letter|apply for|work experience|education history)\b/i.test(text);
      const score = fieldCount + (applicationContext ? 30 : 0);
      if (score > bestScore) { best = candidate; bestScore = score; }
    }
  }
  const fallbacks = [
    'main',
    '[role="main"]',
    '[data-testid*="application" i]',
    '[data-automation-id*="application" i]',
    '[aria-label*="application" i]',
    'section',
  ];
  for (const selector of fallbacks) {
    const candidates = scope.locator(selector);
    const count = await candidates.count().catch(() => 0);
    for (let index = 0; index < count; index += 1) {
      const candidate = candidates.nth(index);
      if (!(await candidate.isVisible().catch(() => false))) continue;
      const text = (await candidate.innerText().catch(() => '')).slice(0, 10000);
      if (!/\b(application|resume|curriculum vitae|cover letter|apply for|work experience|education history)\b/i.test(text)) continue;
      const fields = candidate.locator('input,select,textarea,[role="textbox"],[role="combobox"],[contenteditable="true"]');
      const fieldCount = await fields.count().catch(() => 0);
      const score = fieldCount + 30;
      if (fieldCount > 0 && score > bestScore) { best = candidate; bestScore = score; }
    }
  }
  return best;
}

async function inspectRequiredControls(form) {
  const fields = form.locator('input:not([type="hidden"]),select,textarea,[role="textbox"],[role="combobox"],[contenteditable="true"]');
  const count = await fields.count();
  const unresolved = [];
  const inspected = [];
  for (let i = 0; i < count; i += 1) {
    const field = fields.nth(i);
    if (!(await field.isVisible().catch(() => false))) continue;
    const meta = await inspectField(field);
    inspected.push({ field, meta });
    if (meta.required && !meta.disabled && !meta.value && !meta.checked) {
      if (['checkbox','radio'].includes(meta.type) || ['checkbox','radio'].includes(meta.role)) {
        unresolved.push(meta.question || meta.label || meta.name || 'Required choice');
      }
    }
  }
  return { inspected, unresolved };
}

export async function fillField({ field, meta, profile, pack, scope }) {
  if (meta.disabled || ['hidden','submit','button','reset','image'].includes(meta.type)) {
    return { outcome: 'ignored' };
  }
  if (['checkbox','radio'].includes(meta.type) || ['checkbox','radio'].includes(meta.role)) {
    const choice = resolveCandidateValue(meta, profile);
    if (choice.kind === 'blocked') {
      return { outcome: meta.required ? 'unresolved' : 'ignored', label: meta.question || meta.label || 'Protected choice' };
    }
    if (choice.kind === 'value') {
      const wanted = NORMALISE(choice.value);
      const option = NORMALISE(meta.label);
      const matches = option === wanted || option.startsWith(wanted + ' ')
        || (wanted === 'yes' && /^(yes|true)$/i.test(meta.value))
        || (wanted === 'no' && /^(no|false)$/i.test(meta.value));
      if (matches) {
        if (meta.type === 'radio' || meta.role === 'radio') await field.check();
        else if (/^(yes|true|1)$/i.test(String(choice.value))) await field.check();
        else await field.uncheck().catch(() => {});
        return { outcome: 'filled' };
      }
      if (meta.type === 'checkbox' || meta.role === 'checkbox') {
        if (/^(yes|true|1)$/i.test(String(choice.value))) {
          await field.check();
          return { outcome: 'filled' };
        }
        if (/^(no|false|0)$/i.test(String(choice.value))) {
          await field.uncheck().catch(() => {});
          return { outcome: 'filled' };
        }
      }
      return { outcome: meta.required ? 'unresolved' : 'ignored', label: meta.question || meta.label || meta.name || 'Required choice option not found' };
    }
    if (!meta.required && meta.checked) await field.uncheck().catch(() => {});
    return { outcome: meta.required ? 'unresolved' : 'ignored', label: meta.question || meta.label || meta.name || 'Required choice' };
  }
  if (meta.type === 'password') {
    return { outcome: meta.required ? 'unresolved' : 'ignored', label: meta.label || 'Password field' };
  }

  const mapped = resolveCandidateValue(meta, profile);
  if (mapped.kind === 'blocked') {
    return { outcome: meta.required ? 'unresolved' : 'ignored', label: meta.question || meta.label || 'Protected field' };
  }
  if (mapped.kind === 'unknown') {
    return { outcome: meta.required ? 'unresolved' : 'ignored', label: meta.label || meta.question || meta.name || meta.id || 'Unknown field' };
  }
  if (mapped.kind === 'file') {
    const filePath = mapped.key === 'cv' ? pack.cvPath : pack.coverPath;
    if (!filePath) return { outcome: meta.required ? 'unresolved' : 'ignored', label: meta.label || 'File upload' };
    await field.setInputFiles(filePath);
    return { outcome: 'filled' };
  }

  if (meta.tag === 'select') {
    if (meta.multiple) return { outcome: meta.required ? 'unresolved' : 'ignored', label: meta.label || 'Multi-select field' };
    const match = optionMatch(meta.options, mapped.value);
    if (!match) return { outcome: meta.required ? 'unresolved' : 'ignored', label: meta.label || meta.question || 'Dropdown option not found' };
    await field.selectOption(match.value);
    return { outcome: 'filled' };
  }

  if (meta.role === 'combobox') {
    await field.click();
    if (meta.tag === 'input' || meta.contentEditable) {
      await field.fill(String(mapped.value)).catch(() => {});
    }
    const options = scope.getByRole('option');
    const optionCount = await options.count().catch(() => 0);
    for (let i = 0; i < optionCount; i += 1) {
      const option = options.nth(i);
      const text = await option.innerText().catch(() => '');
      if (NORMALISE(text) === NORMALISE(mapped.value)) {
        await option.click();
        return { outcome: 'filled' };
      }
    }
    return { outcome: meta.required ? 'unresolved' : 'ignored', label: meta.label || meta.question || 'Custom dropdown option not found' };
  }

  if (meta.tag === 'input' || meta.tag === 'textarea' || meta.role === 'textbox' || meta.contentEditable) {
    await field.fill(String(mapped.value));
    return { outcome: 'filled' };
  }

  return { outcome: meta.required ? 'unresolved' : 'ignored', label: meta.label || meta.question || 'Unsupported control' };
}

export async function fillApplicationStep({ form, profile, pack, scope }) {
  const fields = form.locator('input:not([type="hidden"]),select,textarea,[role="textbox"],[role="combobox"],[contenteditable="true"]');
  const count = await fields.count();
  const unresolved = [];
  const radioGroups = new Map();
  let filled = 0;

  for (let i = 0; i < count; i += 1) {
    const field = fields.nth(i);
    if (!(await field.isVisible().catch(() => false))) continue;
    const meta = await inspectField(field);
    const isRadio = meta.type === 'radio' || meta.role === 'radio';
    const groupKey = meta.name || meta.question || meta.ariaLabelledBy || ('radio-' + i);
    const result = await fillField({ field, meta, profile, pack, scope });
    if (result.outcome === 'unresolved') unresolved.push(result.label);
    if (result.outcome === 'filled') filled += 1;

    if (isRadio) {
      const checked = await field.isChecked().catch(async () =>
        (await field.getAttribute('aria-checked').catch(() => 'false')) === 'true');
      const group = radioGroups.get(groupKey) ?? { required: false, checked: false, label: meta.question || meta.label || meta.name || 'Required choice' };
      group.required ||= meta.required;
      group.checked ||= checked;
      radioGroups.set(groupKey, group);
    }
  }

  for (const group of radioGroups.values()) {
    if (group.required && !group.checked) unresolved.push(group.label);
  }
  return { unresolved: [...new Set(unresolved)], filled };
}

export async function findActionButton(form, kind) {
  const pattern = kind === 'next'
    ? /^(next|continue|save and continue|continue to next step|proceed)$/i
    : /^(apply|submit|submit application|send application|finish application)$/i;
  const buttons = form.getByRole('button', { name: pattern });
  const count = await buttons.count().catch(() => 0);
  if (count !== 1 || !(await buttons.first().isVisible().catch(() => false))) return null;
  return buttons.first();
}
