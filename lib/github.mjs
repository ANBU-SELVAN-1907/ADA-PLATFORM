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
const ignore =
  /(^|\/)(node_modules|dist|build|out|vendor|coverage|target|__pycache__|\.git|\.venv|\.next|\.yarn|generated|fixtures?|snapshots?|bundle)(\/|$)|\.min\.|\.map$|lock\.json$|\.lock$/i;
const sensitive =
  /(\.env\b|\.pem\b|\.key\b|\.p12\b|\.npmrc|\.netrc|credential|secrets?|id_rsa|private[-_]key|\.keystore|\.pfx\b|\.tfstate|\.kube|service[-_]account|\.htpasswd)/i;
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
  const groups = [[], [], [], [], [], []];
  for (const f of tree) {
    const p = f.path;
    if (
      f.mode === "120000" ||
      f.size > 180000 ||
      f.size === 0 ||
      ignore.test(p) ||
      sensitive.test(p) ||
      redactGemini(p) !== p ||
      p.length > 240 ||
      /[\x00-\x1f\\]/.test(p)
    )
      continue;
    const bucket = manifest.test(p)
      ? 0
      : entry.test(p) && code.test(p)
        ? 1
        : docs.test(p)
          ? 2
          : deployment.test(p)
            ? 3
            : code.test(p)
              ? 4
              : -1;
    if (bucket >= 0) groups[testPath.test(p) ? 5 : bucket].push(f);
  }
  for (const g of groups)
    g.sort(
      (a, b) =>
        a.path.split("/").length - b.path.split("/").length ||
        a.path.length - b.path.length,
    );
  const picked = [];
  while (picked.length < 64 && groups.some((g) => g.length))
    for (const i of [0, 1, 2, 3, 4, 1, 4, 0, 5]) {
      if (groups[i].length && picked.length < 64)
        picked.push(groups[i].shift());
    }
  return picked;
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
  const slug = repository(input);
  async function github(path, raw = false) {
    const url = new URL("https://api.github.com/");
    const [route, query] = path.split("?");
    url.pathname = "/repos/" + slug + route;
    url.search = query || "";
    const res = await fetch(url, {
      headers: {
        Accept: raw
          ? "application/vnd.github.raw+json"
          : "application/vnd.github+json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any(
        [signal, AbortSignal.timeout(22000)].filter(Boolean),
      ),
    });
    if (!res.ok) {
      if ([429, 403].includes(res.status))
        throw new Error(
          "GitHub rate or access limit. Add a read-only GitHub token in settings or try again later.",
        );
      if (res.status === 401)
        throw new Error(
          "GitHub declined the token. Check its permissions or remove it.",
        );
      if (res.status === 404)
        throw new Error(
          "Repository unavailable. Check the URL and access permissions.",
        );
      if (res.status === 409)
        throw new Error("This repository has no commits yet.");
      throw new Error("GitHub could not load the repository. Please retry.");
    }
    const body = await limited(res, raw ? 200000 : 34000000);
    return raw ? body : JSON.parse(body);
  }
  const info = await github("");
  if (info.full_name.toLowerCase() !== slug.toLowerCase())
    throw new Error("Use the current GitHub repository URL.");
  const commit = (await github("/commits?per_page=1"))[0]?.sha;
  if (!commit) throw new Error("This repository has no commits yet.");
  if (!/^[a-f0-9]{40,64}$/.test(commit))
    throw Error("Invalid GitHub revision.");
  const { tree, truncated } = await github(
    "/git/trees/" + commit + "?recursive=1",
  );
  const files = tree.filter((f) => f.type === "blob");
  const picks = selectFiles(files);
  const samples = [];
  let cursor = 0,
    completed = 0;
  progress(0, picks.length);
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      while (cursor < picks.length) {
        const index = cursor++,
          f = picks[index];
        try {
          let body;
          if (
            !/^[a-f0-9]{40,64}$/.test(f.sha) ||
            f.path.split("/").some((s) => !s || s === "." || s === "..")
          )
            continue;
          if (token) body = await github("/git/blobs/" + f.sha, true);
          else {
            const url = new URL("https://raw.githubusercontent.com/");
            url.pathname =
              "/" +
              slug +
              "/" +
              commit +
              "/" +
              f.path.split("/").map(encodeURIComponent).join("/");
            const res = await fetch(url, {
              redirect: "error",
              signal: AbortSignal.any(
                [signal, AbortSignal.timeout(8500)].filter(Boolean),
              ),
            });
            if (!res.ok) continue;
            body = await limited(res, 200000);
          }
          if (!body.includes("\0"))
            samples[index] = {
              path: f.path,
              body: scrub(body).slice(0, manifest.test(f.path) ? 42000 : 32000),
              clipped: body.length > (manifest.test(f.path) ? 42000 : 32000),
            };
        } catch {
          if (signal?.aborted) throw signal.reason;
        } finally {
          if (!signal?.aborted) progress(++completed, picks.length);
        }
      }
    }),
  );
  const paths = files
    .map((f) => f.path)
    .filter(
      (p) =>
        !ignore.test(p) &&
        !sensitive.test(p) &&
        redactGemini(p) === p &&
        p.length <= 240 &&
        !/[\x00-\x1f\\]/.test(p),
    );
  // Retain paths spanning the entire tree when the payload must be capped.
  const retained = new Set(picks.map((f) => f.path));
  const slots = 8000 - retained.size;
  if (paths.length > 8000)
    for (let n = 0; n < slots; n++)
      retained.add(paths[Math.floor((n * paths.length) / slots)]);
  return {
    slug: info.full_name,
    private: !!info.private,
    description: scrub(info.description || "").slice(0, 400),
    branch: info.default_branch,
    commit,
    stars: info.stargazers_count,
    license: info.license?.spdx_id || "Unspecified",
    date: new Date().toISOString(),
    total: files.length,
    truncated: !!truncated || paths.length > 8000,
    paths: paths.length > 8000 ? [...retained] : paths,
    samples: samples.filter(Boolean),
    attempted: picks.length,
  };
}
