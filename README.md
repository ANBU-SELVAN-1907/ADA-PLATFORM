# ADA · Application Discovery Agent

ADA turns the default branch of a GitHub repository into a commit-linked discovery report. This branch replaces the AWS runtime with a Vite client and a stateless Vercel Node function. The previous Python and ECS deployment remains in the Git history.

## Run

Use Node 22. Run `npm ci`, `npm test`, `npm run build` and `npm run dev`. Vite serves the same API handler during development. Import the project root into Vercel using the Vite preset. No AWS account or project-wide provider key is required. GET /api/discovery returns the service version. POST accepts JSON actions source, snapshot, models, test and discover. The old job and polling URLs are retired.

## Use

1. Paste a GitHub URL or owner/repository. Source analysis needs no model key. Use Model settings for an optional fine-grained GitHub token with read-only Contents permission.
2. For model analysis, choose the intended provider before entering the key. Select List models, choose a chat model or enter its ID, run Test key, and save. Listing does not prove chat access. Testing sends a short completion that can incur charges.
3. OpenAI, DeepSeek, Google Gemini, Anthropic and OpenRouter use preset endpoints. OmniRoute, Azure and custom providers require the trusted API base URL including its version path. OpenAI-compatible gateways need chat/completions and optionally models. Use a deployment ID for Azure. A local HTTP gateway on localhost or 127.0.0.1 runs directly in the browser and needs compatible CORS and local-network permissions. Remote gateways require public HTTPS on port 443.
4. Keep the tab open. The full-screen pipeline shows actual stage events and parallel work. Download PDF prepares one file in the browser. Choose Format for Word or open Developer options for JSON. Use Save as where supported if your browser loses the filename. Exports are built on demand in the browser. History stores up to eight public repository names on this device. It does not store reports.

## Execution and coverage

The snapshot reader resolves the latest default-branch commit and reads the recursive tree, retaining up to 8,000 filtered paths and sampling up to 64 manifests, entry points, guides, deployment files and source files with concurrency five. GitHub truncation and size caps limit coverage. The reader skips common secret filenames, generated directories, symlinks and files larger than 180 KB. Content is clipped at 32,000 characters or 42,000 for manifests. Regex-based source analysis identifies declarations and references, not live behavior. Each section displays up to 40 evidence rows. When shared unauthenticated GitHub limits are reached, the browser can retry public reads directly.

Source-only and cloud review requests stream stage status and file counts over NDJSON. No-key runs use source evidence and never invoke a model. The engineering handoff includes review tasks, acceptance criteria, and code locations for data handling, errors, and telemetry where present. This is static evidence. Bring separately verified advisories, tests, and runtime metrics to the implementation review.

For cloud models a single server request pins the repository, streams progress via NDJSON and schedules ten independent specialists with concurrency three. Each uses the configured model with a separate role, evidence selection and conversation. An eleventh call synthesizes all ten briefs, including static fallbacks. Local loopback gateways execute the same workflow in the browser. Private excerpts require the explicit GitHub access checkbox. Each specialist receives up to 16 excerpts totaling up to 30,000 characters plus metadata. Nine ranked files are supplemented by distributed assignments to include every sampled file across a successful run. The source index follows likely entry points and uses bounded pattern matching for declarations and unambiguous relative JS/TS and Python imports. Dynamic references, aliases, unsupported syntax, clipped files and runtime dispatch limit coverage. A supplied line anchor must match a unique fragment in the selected file. Unanchored citations link to files only. The server provides task prompts, network restrictions, timeouts and request validation. Findings must reference an included file. File checks do not verify claims. Missing or malformed output falls back to static evidence per section. Cancel stops further scheduling and aborts active browser requests. Provider work already accepted may still be billed.

## Data boundary

Keys are held in tab memory and forwarded as needed via the same-origin function. GitHub receives the GitHub token, while only the selected model endpoint receives the model key. The application does not save keys in browser storage, a database, or application logs. Providers and infrastructure have their own retention policies. Heuristic redaction is incomplete. Only analyze code you have permission to share and never assume that private code is safe to forward. External content is untrusted. No repository code is executed.

The public deployment uses a cross-site firewall rule, best-effort per-instance request and concurrency limits, a restricted outbound transport, origin checks and bounded inputs. It is a bring-your-own-key application with no organization login, durable jobs, cross-instance quotas or tenant storage. Before organization-wide use, configure identity, network and retention policies, Vercel edge rate limits, monitoring and budget alerts. Review generated reports before distribution.

## Delivery and review

Run npm run verify for header checks, dependency integrity, the npm advisory audit, API and orchestration tests, TypeScript checks and the production build. Run npm run test:browser after installing Playwright Chromium on Linux or using Edge on Windows. Tests use controlled fixtures and do not require AI credentials. The pinned GitHub Actions workflow additionally checks registry signatures, generates a CycloneDX SBOM in runner temporary storage, scans secrets and runs CodeQL. On pull requests the workflow also reviews dependency changes. Do not put provider keys or GitHub tokens in the static client bundle, Git, workflow logs or sample reports.

Target pull requests at vercel-production. The ADA release gate must pass before production promotion. Changes to the original main branch do not update this deployment. To recover a bad change, use Vercel rollback to the last known good deployment, then submit a revert pull request. A cancelled or timed-out model request may still incur charges. The service has no persistent job store. Retry manually after an interrupted connection.

## References

- [GitHub tree API](https://docs.github.com/en/rest/git/trees) and [Vercel function limits](https://vercel.com/docs/functions/limitations)
- [OpenAI model list](https://developers.openai.com/api/reference/resources/models/methods/list), [Gemini models](https://ai.google.dev/api/models), [DeepSeek API](https://api-docs.deepseek.com/api/list-models) and [OmniRoute compatibility](https://github.com/cheaper-inference/OmniRoute/blob/release/v3.8.56/docs/reference/OPENAI_COMPATIBILITY.md)
- [Animation performance](https://web.dev/articles/animations-guide) and [reduced-motion guidance](https://www.w3.org/WAI/WCAG21/Understanding/animation-from-interactions)
