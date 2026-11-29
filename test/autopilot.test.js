import test from 'node:test';
import assert from 'node:assert/strict';
import { hostIsAllowed, emailDomainIsAllowed, protectedQuestion, resolveCandidateValue } from '../src/web-applier.js';
import { fieldContext, normaliseLabel, optionMatch, fillField } from '../src/form-engine.js';
import { jobMatchesPreferences, validateApplicationProfile } from '../src/autopilot.js';
import { parseAllowedHosts, parseBoolean } from '../src/config.js';
import { parseAnnualSalaryGBP } from '../src/utils.js';

const profile = {
  personal: { firstName: 'Alex', lastName: 'Example', email: 'alex@example.com', city: 'London' },
  workAuthorisation: { authorisedToWork: true, requiresSponsorship: false },
  preferences: { keywords: ['junior developer'], locations: ['London'] },
  answers: { 'Notice period': 'Two weeks' },
};

test('web allowlist accepts HTTPS exact and subdomains only', () => {
  const allow = new Set(['greenhouse.io', 'jobs.example.com']);
  assert.equal(hostIsAllowed('https://boards.greenhouse.io/acme/jobs/1', allow), true);
  assert.equal(hostIsAllowed('https://jobs.example.com/apply', allow), true);
  assert.equal(hostIsAllowed('https://evilgreenhouse.io/apply', allow), false);
  assert.equal(hostIsAllowed('http://greenhouse.io/apply', allow), false);
  assert.equal(hostIsAllowed('https://user:pass@greenhouse.io/apply', allow), false);
  assert.equal(hostIsAllowed('https://unknown.example/apply', allow), false);
});

test('email allowlist only accepts the configured recipient domains', () => {
  const allow = new Set(['example.com', 'recruitment.co.uk']);
  assert.equal(emailDomainIsAllowed('jobs@example.com', allow), true);
  assert.equal(emailDomainIsAllowed('hr@careers.example.com', allow), true);
  assert.equal(emailDomainIsAllowed('jobs@evil-example.com', allow), false);
  assert.equal(emailDomainIsAllowed('not-an-email', allow), false);
});

test('candidate form field mapping uses only explicit profile values', () => {
  assert.equal(resolveCandidateValue({ label: 'First name', name: 'first_name' }, profile).value, 'Alex');
  assert.equal(resolveCandidateValue({ label: 'Last name' }, profile).value, 'Example');
  assert.equal(resolveCandidateValue({ label: 'Email address' }, profile).value, 'alex@example.com');
  assert.equal(resolveCandidateValue({ label: 'Notice period' }, profile).value, 'Two weeks');
  assert.equal(resolveCandidateValue({ label: 'Expected salary' }, profile).kind, 'unknown');
});

test('protected, legal, demographic and consent questions are never autofilled', () => {
  for (const label of ['Disability status', 'Race or ethnicity', 'Date of birth', 'I agree to the terms and conditions', 'Electronic signature']) {
    assert.equal(protectedQuestion(label), true);
    assert.equal(resolveCandidateValue({ label }, profile).kind, 'blocked');
  }
  assert.equal(protectedQuestion('Right to work in the UK'), false);
  assert.equal(resolveCandidateValue({ label: 'Are you authorised to work in the UK?' }, profile).value, 'Yes');
});

test('job preferences include allowed target roles and exclude unwanted posts', () => {
  const job = { role: 'Junior Developer', company: 'Example', location: 'London', employmentType: 'Full-time', description: 'Entry level software engineering role.' };
  assert.equal(jobMatchesPreferences(job, profile.preferences), true);
  assert.equal(jobMatchesPreferences(job, { ...profile.preferences, keywords: ['retail assistant'] }), false);
  assert.equal(jobMatchesPreferences(job, { ...profile.preferences, excludeKeywords: ['software engineering'] }), false);
  assert.equal(jobMatchesPreferences({ ...job, location: 'Manchester' }, profile.preferences), false);
});

test('autopilot config accepts bare HTTPS hostnames and rejects wildcards or paths', () => {
  assert.deepEqual([...parseAllowedHosts('greenhouse.io, jobs.lever.co')], ['greenhouse.io', 'jobs.lever.co']);
  assert.throws(() => parseAllowedHosts('*.example.com'), /AUTO_APPLY_ALLOWED_HOSTS/);
  assert.throws(() => parseAllowedHosts('example.com/apply'), /Invalid AUTO_APPLY_ALLOWED_HOSTS/);
  assert.throws(() => parseAllowedHosts('http://example.com'), /Invalid AUTO_APPLY_ALLOWED_HOSTS/);
});

test('boolean configuration is explicit and validates invalid values', () => {
  assert.equal(parseBoolean(undefined, false), false);
  assert.equal(parseBoolean('true'), true);
  assert.equal(parseBoolean('0'), false);
  assert.throws(() => parseBoolean('sometimes'), /must be true or false/);
});

test('autopilot refuses placeholder candidate identity and example email addresses', () => {
  assert.throws(() => validateApplicationProfile({
    personal: { firstName: 'REPLACE_WITH_YOUR_FIRST_NAME', lastName: 'Name', email: 'person@example.com' },
    preferences: { keywords: ['junior developer'] },
  }), /placeholder/);
  assert.throws(() => validateApplicationProfile({
    personal: { firstName: 'Alex', lastName: 'Example', email: 'alex@example.com' },
    preferences: { keywords: ['junior developer'] },
  }), /real personal.email/);
});

test('autopilot requires real target keywords and explicit boolean work-authorisation answers', () => {
  assert.throws(() => validateApplicationProfile({
    personal: { firstName: 'Alex', lastName: 'Taylor', email: 'alex.taylor@mail.test' },
    preferences: { keywords: [] },
  }), /target keyword/);
  assert.throws(() => validateApplicationProfile({
    personal: { firstName: 'Alex', lastName: 'Taylor', email: 'alex.taylor@mail.test' },
    preferences: { keywords: ['junior developer'] },
    workAuthorisation: { authorisedToWork: 'probably' },
  }), /true, false, or null/);
  assert.equal(validateApplicationProfile({
    personal: { firstName: 'Alex', lastName: 'Taylor', email: 'alex.taylor@mail.test' },
    preferences: { keywords: ['junior developer'] },
    workAuthorisation: { authorisedToWork: null, requiresSponsorship: false },
  }).personal.firstName, 'Alex');
});


test('annual salary parser reads stated salary ranges and fixed annual rates', () => {
  assert.deepEqual(parseAnnualSalaryGBP('Salary: £22,000 - £25,000 per annum'), {
    minimumAnnualGBP: 22000, maximumAnnualGBP: 25000, basis: 'annual',
  });
  assert.deepEqual(parseAnnualSalaryGBP('Annual salary £22k–£28k'), {
    minimumAnnualGBP: 22000, maximumAnnualGBP: 28000, basis: 'annual',
  });
  assert.deepEqual(parseAnnualSalaryGBP('Salary: £21,500 per year'), {
    minimumAnnualGBP: 21500, maximumAnnualGBP: 21500, basis: 'annual',
  });
});

test('salary parser does not annualise hourly, daily, monthly, or undisclosed pay', () => {
  const unknown = { minimumAnnualGBP: null, maximumAnnualGBP: null, basis: 'unknown' };
  assert.deepEqual(parseAnnualSalaryGBP('Pay: £14.50 per hour'), unknown);
  assert.deepEqual(parseAnnualSalaryGBP('Pay: £120 per day'), unknown);
  assert.deepEqual(parseAnnualSalaryGBP('Competitive salary, depending on experience'), unknown);
});

test('salary filter rejects disclosed annual maximums below £22k but keeps unknown and overlapping ranges', () => {
  const prefs = {
    keywords: ['IT support'], locations: ['London'],
    employmentTypes: ['Full-time'], minimumAnnualSalaryGBP: 22000,
  };
  const base = {
    role: 'IT support technician', company: 'Example',
    location: 'London', employmentType: 'Full-time',
  };
  assert.equal(jobMatchesPreferences({ ...base, description: 'Salary: £19,000-£21,000 per annum' }, prefs), false);
  assert.equal(jobMatchesPreferences({ ...base, description: 'Salary: £22,000-£26,000 per annum' }, prefs), true);
  assert.equal(jobMatchesPreferences({ ...base, description: 'Salary: £20,000-£24,000 per annum' }, prefs), true);
  assert.equal(jobMatchesPreferences({ ...base, description: 'Competitive salary, DOE' }, prefs), true);
  assert.equal(jobMatchesPreferences({ ...base, description: 'Pay: £12 per hour' }, prefs), true);
});

test('location filters cover UK-wide roles, remote, hybrid and exclude known overseas locations', () => {
  const base = {
    role: 'Customer service assistant', company: 'Example',
    description: 'Hybrid role', employmentType: 'Fixed-term contract',
  };
  const prefs = {
    keywords: ['customer service'],
    locations: ['London', 'Remote', 'Hybrid', 'Anywhere in the UK'],
    employmentTypes: ['Temporary'],
    minimumAnnualSalaryGBP: 22000,
  };
  assert.equal(jobMatchesPreferences({ ...base, location: 'Manchester, United Kingdom' }, prefs), true);
  assert.equal(jobMatchesPreferences({ ...base, location: 'Remote within UK' }, prefs), true);
  assert.equal(jobMatchesPreferences({ ...base, location: 'New York, USA' }, prefs), false);
});

test('unknown employment type remains eligible instead of being guessed', () => {
  const base = {
    role: 'IT support technician', company: 'Example', location: 'London',
    employmentType: '', description: 'IT support role',
  };
  assert.equal(jobMatchesPreferences(base, {
    keywords: ['IT support'], locations: ['London'],
    employmentTypes: ['Full-time', 'Part-time'],
  }), true);
});


test('accessible form metadata combines fieldset questions, labels and ARIA names', () => {
  const context = fieldContext({
    question: 'What is your employment history?',
    label: 'Current employer',
    ariaLabel: '',
    ariaLabelledBy: 'experience-heading',
    placeholder: 'Company name',
  });
  assert.match(context, /employment history/);
  assert.match(context, /current employer/);
  assert.match(context, /experience heading/);
  assert.equal(normaliseLabel('Employment Type / Full-Time'), 'employment type full time');
});

test('form answer resolver uses immediate notice and Summer 2027 availability', () => {
  const candidate = {
    availability: { noticePeriod: 'Immediate', internshipAvailability: 'Summer 2027' },
    personal: {},
    workAuthorisation: {},
    answers: {},
  };
  assert.equal(resolveCandidateValue({ label: 'Notice period' }, candidate).value, 'Immediate');
  assert.equal(resolveCandidateValue({ label: 'Internship availability' }, candidate).value, 'Summer 2027');
});

test('explicit custom answers match the exact field question only', () => {
  const candidate = { personal: {}, workAuthorisation: {}, answers: { 'Are you willing to relocate?': 'No' } };
  assert.deepEqual(
    resolveCandidateValue({ question: 'Are you willing to relocate?', label: 'Answer' }, candidate),
    { kind: 'value', value: 'No', source: 'explicit_answer' },
  );
  assert.equal(resolveCandidateValue({ question: 'Do you drive?' }, candidate).kind, 'unknown');
});

test('custom dropdown matching prefers exact accessible option labels', () => {
  const options = [
    { value: 'ft', text: 'Full-time', disabled: false },
    { value: 'pt', text: 'Part-time', disabled: false },
    { value: '', text: 'Select an option', disabled: true },
  ];
  assert.deepEqual(optionMatch(options, 'Full-time'), options[0]);
  assert.equal(optionMatch(options, 'Unpaid'), null);
});

test('expanded protected-field detection blocks identity, legal and financial declarations', () => {
  for (const phrase of [
    'I confirm that the details are accurate',
    'National Insurance number',
    'Passport number',
    'Bank account number',
    'I agree to the terms and conditions',
  ]) assert.equal(protectedQuestion(phrase), true);
});


test('required checkbox is checked only when an explicit saved answer says yes', async () => {
  const state = { checked: false };
  const field = {
    async check() { state.checked = true; },
    async uncheck() { state.checked = false; },
  };
  const result = await fillField({
    field,
    meta: { tag: 'input', type: 'checkbox', role: '', required: true, disabled: false, checked: false, question: 'Are you willing to relocate?', label: 'Willing to relocate' },
    profile: { personal: {}, workAuthorisation: {}, answers: { 'Are you willing to relocate?': 'Yes' } },
    pack: {},
    scope: {},
  });
  assert.equal(result.outcome, 'filled');
  assert.equal(state.checked, true);
});

test('required checkbox with no saved answer remains unresolved', async () => {
  const state = { checked: false };
  const field = {
    async check() { state.checked = true; },
    async uncheck() { state.checked = false; },
  };
  const result = await fillField({
    field,
    meta: { tag: 'input', type: 'checkbox', role: '', required: true, disabled: false, checked: false, question: 'Are you willing to relocate?', label: 'Willing to relocate' },
    profile: { personal: {}, workAuthorisation: {}, answers: {} },
    pack: {},
    scope: {},
  });
  assert.equal(result.outcome, 'unresolved');
  assert.equal(state.checked, false);
});
