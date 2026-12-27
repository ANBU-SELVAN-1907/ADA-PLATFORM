import { openRepo, exclusion, decodeFile } from "./corpus.mjs";
export function repository(value) {
  const match =
    /^(?:https:\/\/github\.com\/)?([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9._-]{1,104})\/?$/i.exec(
      value.trim(),
    );
  const name = match?.[2].replace(/\.git$/i, "");
  if (!match || !name || /^\.+$/.test(name) || name.length > 100)
    throw new Error("Enter a GitHub repository URL or owner/repository.");
  return match[1] + "/" + name;
}

export const manifest =
  /(^|\/)(package\.json|pyproject\.toml|requirements[^/]*\.txt|cargo\.toml|go\.mod|composer\.json|gemfile|pom\.xml|build\.gradle(\.kts)?|[^/]+\.csproj|pubspec\.yaml)$/i;
export const deployment =
  /(^|\/)(dockerfile[^/]*|(?:docker-)?compose[^/]*\.ya?ml|\.github\/workflows\/.+\.ya?ml|vercel\.json|\.gitlab-ci\.yml|jenkinsfile|[^/]+\.tf|k8s\/.+\.ya?ml|netlify\.toml|fly\.toml)$/i;
export const docs =
  /(^|\/)(readme[^/]*|contributing\.md|docs\/.+\.mdx?|openapi\..+|swagger\..+)$/i;
export const entry =
  /(^|\/)(main|index|server|app|routes?|router|orchestrat(?:or|ion)|workflow|pipeline|program|middleware|application|urls|manage|settings|config|layout|page|api|auth|schema|db)\.\w+$/i;
export const code =
  /\.(?:[cm]?[tj]sx?|py|go|rs|rb|kt|java|php|cs|scala|swift|vue|svelte|cpp|c|dart|ex|sql|sh|prisma)$/i;
export function redactGemini(value) {
  return value.replace(/(?:AQ\.|AIza)[\w-]{12,}/g, "[redacted]");
}
export function scrub(value) {
  return redactGemini(value)
    .replace(
      /-----BEGIN [^-]+-----[\s\S]*?(?:-----END [^-]+-----|$)/g,
      (block) => "[redacted]" + "\n".repeat(block.split("\n").length - 1),
    )
    .replace(
      /^.*(?:password|api[_-]?key|access[_-]?key|authorization|bearer |secret|token\s*[=:]|:\/\/[^/\s]+:[^/\s]+@|AKIA[A-Z0-9]{16}|gh[pousr]_|github_pat_|AIza|sk-[\w-]{12,}).*$/gim,
      "[redacted]",
    )
    .replace(
      /(?:gh[pousr]_|github_pat_|sk-|AIza|xox[baprs]-|glpat-|npm_|AKIA)[a-zA-Z0-9_.-]{10,}/g,
      "[redacted]",
    )
    .replace(/[\w+/=-]{56,}/g, "[redacted]")
    .replace(
      /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,
      "",
    );
}
export const testPath =
  /(^|\/)(__tests__|tests?|spec|examples?|demos?|benchmarks?|tutorials?)(\/|$)|\.test\.|\.spec\.|test_\w+\.py|_test\.go/i;
export function selectFiles(tree) {
  return tree
    .filter((f) => !exclusion(f))
    .sort(
      (a, b) => Number(testPath.test(a.path)) - Number(testPath.test(b.path)),
    );
}
export async function limited(response, limit) {
  if (Number(response.headers.get("content-length")) > limit)
    throw new Error("The response exceeds the analysis size limit.");
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let size = 0,
    out = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return out + decoder.decode();
      if ((size += value.length) > limit)
        throw new Error("The response exceeds the analysis size limit.");
      out += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
/** @param {string} input @param {string} [token] @param {AbortSignal} [signal] */
export async function snapshot(
  input,
  token = "",
  signal = undefined,
  progress = (_completed, _total) => {},
) {
  const repo = await openRepo(
    input,
    token,
    signal ?? new AbortController().signal,
  );
  const picks = selectFiles(repo.files);
  if (picks.reduce((sum, f) => sum + f.size + f.path.length, 0) > 2000000)
    throw Error(
      "Use the full repository workflow in ADA for large repositories.",
    );
  const samples = [],
    paths = picks.map((f) => f.path);
  let n = 0;
  progress(0, picks.length);
  for (let i = 0; i < picks.length; i += 5) {
    const files = await Promise.all(
      picks.slice(i, i + 5).map(async (f) => decodeFile(f, await repo.read(f))),
    );
    for (const file of files) {
      if (!file.reason) samples.push(file);
      progress(++n, picks.length);
    }
  }
  return { ...repo.meta, paths, samples, attempted: picks.length };
}
