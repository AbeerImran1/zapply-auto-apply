# Job-site integrations: Simplify+ and employer ATS platforms

This guide explains what Zapply can and cannot integrate with. **Do not assume that because Simplify Copilot supports an ATS, Zapply's independent Playwright form runner supports every form on that ATS.** Each provider uses custom forms, embedded widgets, login flows, and changing page layouts.

## 1. Simplify+ integration

Simplify provides an official Model Context Protocol (MCP) connection at:

`https://mcp.simplify.jobs/mcp`

Official help: [Use Simplify in Claude, ChatGPT and Codex](https://help.simplify.jobs/en/help/articles/8107058-use-simplify-in-claude-chatgpt-and-codex-mcp)

With an active Simplify+ subscription and a completed profile/default resume, the official MCP connection can:
- Search jobs and read personalized matches and job details.
- Read your candidate profile, preferences, resumes, Job Tracker, Autopilot status, and credit balance.
- With the separate **Apply and update your profile** permission, save jobs, update tracker/preferences, create tailored resume copies, change Autopilot settings, and start applications through Simplify Autopilot.

### Simplify Copilot and supported ATS sites

Simplify's official Copilot browser extension supports many application forms on **Workday, Greenhouse, Lever, Ashby, iCIMS, and Taleo**. Support depends on the individual employer form, so a provider being listed does not guarantee every custom page will work. Copilot autofills fields from your Simplify profile and selected documents; its normal Copilot flow still asks you to review and click the employer's final Submit button.

- [Install and set up Simplify Copilot](https://help.simplify.jobs/en/help/articles/1749022-install-and-set-up-copilot)
- [Use Copilot to autofill applications](https://help.simplify.jobs/en/help/articles/2415391-use-copilot-to-autofill-applications)

For desktop, the documented browsers include Chrome and Chromium-based Edge, Brave, and Arc; Firefox support is more limited. Chrome or Edge is the safer setup choice if the extension is not offered in your normal browser.

### Important limitation

Simplify's own MCP documentation states that the assistant will not submit an application without asking you first. Simplify's normal Autopilot is also started by selecting a supported job, choosing preparation settings, and confirming the run. Once started, Simplify fills and submits the supported application without a further review step.

That means Simplify+ is a useful official application engine, but its MCP route is **not an unattended background API for Zapply**. Do not scrape the Simplify website, automate its private web app, reuse browser cookies, or attempt to bypass its confirmation. Simplify's terms restrict automated access except through access that Simplify expressly authorizes.

### Connect Simplify to a compatible assistant

For ChatGPT on the web, when your account/workspace supports custom MCP write actions:

1. Open **Plugins** and select **Add custom MCP server**.
2. Name it `Simplify`.
3. Set the server URL to `https://mcp.simplify.jobs/mcp`.
4. Choose OAuth authentication.
5. Create the connection and sign in to Simplify.
6. Choose **Apply and update your profile** only if you want to allow saving jobs, updating the tracker/preferences, tailoring resumes, and starting Autopilot applications.
7. In a new conversation, mention `@Simplify` and ask it to search jobs or summarize your tracker.

For the ChatGPT desktop app, Simplify's guide describes **Settings → Integrations → Plugins → Add → Add MCP server**, using **Streamable HTTP** and the same URL, then OAuth authentication.

**ChatGPT plan note:** OpenAI's current documentation says full custom-MCP support is available on Business and Enterprise/Edu. Pro can connect custom MCP servers with read/fetch permissions only; the current documentation does not list Free as supporting custom MCP connections. Do not assume a Free ChatGPT account can use Simplify's MCP connection. This is separate from your Simplify+ subscription. You can still use Simplify's own website/iOS app and its Autopilot feature.

### Configure Simplify itself

1. Sign in to the Simplify account that has Simplify+.
2. Install the [Simplify Copilot extension](https://simplify.jobs/copilot) in Chrome or Edge, sign in to it, and pin the extension to your toolbar.
3. Complete **Profile**: name, email, phone, location, work history, education, skills, LinkedIn/GitHub/portfolio, and accurate work-authorisation answers.
4. Upload your current CV under **Documents** and mark the correct CV as **Default**.
5. Set job preferences and target titles/locations.
6. Open **Profile → Settings → Autopilot**. Decide whether to use the default CV or generate a tailored CV, and set the tailoring options to facts you can support.
7. Check your Autopilot credit balance. Simplify currently documents 100 credits per week for Simplify+; one credit is used for a successfully submitted application, and unused credits do not roll over.
8. For a job that Simplify marks as Autopilot-supported, select **Autopilot**, choose the resume/cover-letter options, and confirm the run. Check the result in the Autopilot tab.

Official guides:
- [Simplify Autopilot setup](https://help.simplify.jobs/en/help/articles/1784339-get-started-with-autopilot)
- [Apply with Autopilot](https://help.simplify.jobs/en/help/articles/1787280-apply-to-a-job-with-autopilot)
- [Credits and failed applications](https://help.simplify.jobs/en/help/articles/4455305-autopilot-credits-and-failed-applications)

## 2. Other employer application sites

Zapply's own Playwright runner can attempt ordinary, visible HTML forms on HTTPS sites you explicitly allowlist. It is a generic form runner, not a certified integration for every ATS. It can stop when a site uses an embedded form, a custom multi-step flow, mandatory unsupported fields, CAPTCHA, login walls, or other bot protection.

The following are **candidate hostnames to test**, not a guarantee of compatibility or permission. Add only the sites you have checked and are allowed to automate:

| Provider | Example application host |
|---|---|
| Greenhouse | `boards.greenhouse.io` |
| Lever | `jobs.lever.co` |
| Ashby | `jobs.ashbyhq.com` |
| Workday | `myworkdayjobs.com` |
| SmartRecruiters | `jobs.smartrecruiters.com` |
| Workable | `apply.workable.com` |
| iCIMS | `icims.com` |
| Taleo | `taleo.net` |
| Jobvite | `jobs.jobvite.com` |
| BambooHR | `bamboohr.com` |
| Recruitee | `recruitee.com` |

A provider may use a custom company domain or a different hostname. Do not add a wildcard. The configuration parser accepts a bare hostname and Zapply will allow that host and its subdomains. Zapply also checks the form's action host and the final redirect host.

### Add approved domains

Copy only the entries you have reviewed into `.env`:

```dotenv
AUTO_APPLY_ALLOWED_HOSTS=boards.greenhouse.io,jobs.lever.co,jobs.ashbyhq.com,myworkdayjobs.com,jobs.smartrecruiters.com,apply.workable.com
```

The list above is an example only; it is not automatically enabled by the project. Add the employer or ATS domain only after checking the site's terms and confirming it permits this use. The current runner is best-effort and may not handle every provider's custom fields or application flow.

### Job boards vs employer ATS

Job boards such as LinkedIn, Indeed, Glassdoor, Reed, and Totaljobs are not automatically approved sources for browser automation. Zapply should receive job links through permitted job alerts, Discord posts, or other official feeds, then apply on the employer's permitted application site. Do not add a job-board domain just to scrape/search it or evade bot protections.

## 3. What actually runs unattended

Once a job reaches Zapply from a configured Discord source:
1. Zapply analyses the post and filters it against the saved candidate preferences.
2. It creates a tailored CV and cover-letter PDF using only information in the saved candidate files.
3. If an explicit recruiter email is present, it can send only when SMTP is configured **and** the recipient domain is allowlisted.
4. Otherwise, it attempts a supported web form only when the application host is allowlisted.
5. A clear confirmation is recorded as submitted. Unknown required answers, protected questions, login/CAPTCHA challenges, unsupported forms, and uncertain confirmations are recorded for manual attention and are not blindly retried.

A Simplify MCP connection in ChatGPT is a separate official assistant integration; it does not automatically share its OAuth session or permissions with the local Node.js Zapply process. A separate, documented authorization route from Simplify would be required before a standalone Zapply service could call it directly.

## 4. Security and accuracy

- Never put your Simplify password, cookies, OAuth tokens, or browser profile in `.env` or GitHub.
- Never commit your CV or candidate profile.
- Do not invent qualifications, grades, right-to-work status, salary expectations, notice period, or other application answers.
- Do not submit demographic, medical, legal, consent, signature, payment, or identity declarations automatically.
- Do not bypass CAPTCHA or site restrictions.
- Verify that the application site's own terms permit automation before allowlisting it.
