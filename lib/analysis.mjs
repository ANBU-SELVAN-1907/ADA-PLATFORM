import { sourceMap } from "./source-map.mjs";
import {
  code,
  manifest,
  entry,
  docs,
  deployment,
  testPath,
} from "./github.mjs";
import { tasks } from "./providers.mjs";

export const order = [
  "overview",
  "architecture",
  "code",
  "data",
  "stack",
  "dependencies",
  "flows",
  "infrastructure",
  "security",
  "telemetry",
  "docs",
];
const lang = {
  js: "JavaScript",
  jsx: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  ts: "TypeScript",
  tsx: "TypeScript",
  py: "Python",
  rb: "Ruby",
  rs: "Rust",
  go: "Go",
  java: "Java",
  php: "PHP",
  cs: "C#",
  kt: "Kotlin",
  cpp: "C++",
  swift: "Swift",
  dart: "Dart",
  sql: "SQL",
  sh: "Shell",
  vue: "Vue",
  svelte: "Svelte",
  c: "C",
  scala: "Scala",
  ex: "Elixir",
};
function rank(values) {
  const counts = new Map();
  for (const item of values)
    if (item) counts.set(item, (counts.get(item) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}
function packages(samples) {
  const deps = [],
    scripts = [];
  for (const { body, path } of samples) {
    if (!manifest.test(path)) continue;
    if (/package\.json$/i.test(path) || /composer\.json$/i.test(path)) {
      try {
        const json = JSON.parse(body);
        for (const group of [
          "dependencies",
          "devDependencies",
          "peerDependencies",
          "require",
          "require-dev",
        ]) {
          for (const [key, version] of Object.entries(json[group] || {})) {
            deps.push([
              key,
              (/^[~^<>=*\dv. |x-]+$/i.test(String(version))
                ? String(version)
                : "custom") +
                " · " +
                group,
              path,
            ]);
          }
        }
        for (const key of Object.keys(json.scripts || {}))
          scripts.push([key, "Declared script", path]);
      } catch {}
    } else {
      const pattern = /\.csproj$/.test(path)
        ? /<PackageReference Include="([^"]+)"(?: Version="([^"]+)")?/g
        : /pom.xml$/.test(path)
          ? /<artifactId>([^<\n]+)<\/artifactId>(?:\s*<version>([^<]+))?/g
          : /go.mod$/.test(path)
            ? /^\s*(?:require )?([\w./-]+)\s+(v[\d.]+)/gm
            : /requirements/.test(path)
              ? /^\s*([\w.-]+)([>=<~!.\d]+)?(?:\s|$)/gm
              : /gemfile/i.test(path)
                ? /gem\s+['"]([\w-]+)['"]/g
                : /(?:^|\n)(?:\s*["']([\w.-]+)([>=<~!.\d]*)["']|\s*([\w.-]+)\s*[:=]\s*["']?([\^~<>=\d.]+))/g;
      for (const m of body.matchAll(pattern))
        if ((m[1] || m[3]) !== "version")
          deps.push([m[1] || m[3], m[2] || m[4] || "Declared", path]);
    }
  }
  return { deps, scripts };
}
function signals(samples, rules) {
  return rules.flatMap(([label, re]) => {
    const sample = samples.find(
      (f) =>
        (code.test(f.path) ||
          manifest.test(f.path) ||
          deployment.test(f.path)) &&
        re.test(f.body),
    );
    if (!sample) return [];
    const match = sample.body.match(re);
    return [[label, match[0], sample.path]];
  });
}
export function factsFor(samples) {
  const telemetry = signals(samples, [
    [
      "Logging",
      /winston|pino\b|logging\.|log4j|slf4j|console\.(?:log|error)|loguru/i,
    ],
    ["Traces", /opentelemetry|otel\/|jaeger|zipkin/i],
    ["Metrics", /prometheus|prom-client|statsd|micrometer/i],
    ["Error tracking", /sentry|bugsnag|\brollbar\b/i],
    ["Health probe", /\/health[\w/-]*|livenessProbe|readinessProbe/i],
    ["Timeouts", /timeout|AbortSignal/i],
    ["Caching", /\bredis\b|lru-cache|cache-control/i],
  ]);
  const controls = signals(samples, [
    [
      "Authentication",
      /oauth|passport|jsonwebtoken|next-auth|jwt\b|authlib|clerk/i,
    ],
    ["Data validation", /zod\b|pydantic|joi\b|class-validator/i],
    ["Browser policy", /helmet|CORSMiddleware|content-security-policy|cors\b/i],
    ["Rate controls", /rate.limit|slowapi|throttl/i],
    ["Configuration", /process\.env|os\.getenv|os\.environ|dotenv/i],
    ["Identity storage", /bcrypt|argon2|sessionmiddleware/i],
  ]);
  const db = signals(samples, [
    [
      "Database",
      /postgres(?:ql)?|mysql|mongodb|sqlite|dynamodb|supabase|firebase|mariadb/i,
    ],
    [
      "Persistence",
      /prisma|sequelize|sqlalchemy|mongoose|typeorm|drizzle-orm/i,
    ],
    ["Messaging", /kafka|rabbitmq|celery|bullmq|\bredis\b/i],
  ]);
  const records = signals(samples, [
    ["Schema", /\b(?:schema|interface|dataclass|BaseModel|CREATE TABLE)\b/i],
    ["Encoding", /JSON\.(?:stringify|parse)|json\.(?:dumps|loads)|serialize/i],
    ["Local state", /localStorage|sessionStorage|useState|indexedDB/i],
    ["Mutation", /\b(?:INSERT INTO|upsert|deleteMany|updateOne|setItem)\b/i],
  ]);
  const routes = [],
    edges = [];
  for (const { body, path } of samples.filter((f) => code.test(f.path))) {
    if (testPath.test(path)) continue;
    for (const m of body.matchAll(
      /(?:app|server|router|api|route|bp|fastify)\.(get|post|put|delete|patch|route)\s*\(\s*['"]([^'"\s]{1,140})['"]/gi,
    ))
      routes.push([m[1].toUpperCase(), m[2], path]);
    for (const m of body.matchAll(
      /(?:from\s+|require\s*\(\s*|import\s+|import\s*\(\s*)['"]([.@/][\w@./-]+)['"]|^from\s+([\w.]+)\s+import/gm,
    ))
      edges.push([path.split("/").pop(), "→ " + (m[1] || m[2]), path]);
  }
  return {
    ...packages(samples),
    telemetry,
    controls,
    db,
    records,
    routes,
    edges,
  };
}
export function inspect(
  data,
  modules = sourceMap(data),
  facts = factsFor(data.samples),
) {
  const { paths, samples, total, description, branch, license, commit, slug } =
    data;
  const src = paths.filter((p) => code.test(p)),
    langs = rank(src.map((p) => lang[p.split(".").pop()]));
  const roots = rank(
    paths.map((p) => (p.includes("/") ? p.split("/")[0] + "/" : "Root files")),
  );
  const { deps, scripts, telemetry, controls, db, records, routes, edges } =
    facts;
  const entries = paths
      .filter((p) => entry.test(p) && code.test(p) && !testPath.test(p))
      .sort(
        (a, b) =>
          Number(/(main|server|app)\./i.test(b)) -
            Number(/(main|server|app)\./i.test(a)) || a.length - b.length,
      ),
    manifests = paths.filter((p) => manifest.test(p));
  const infra = paths.filter((p) => deployment.test(p)),
    guides = paths.filter((p) => docs.test(p));
  const checks = paths.filter((p) =>
    /(^|\/)(__tests__|tests?|spec)\/|(\.test\.|\.spec\.|test_\w+\.py|_test\.go)/i.test(
      p,
    ),
  );
  const frameworks = [
    ["Next.js", /^next$/i],
    ["React", /^react$/i],
    ["Vue", /^vue$/i],
    ["Angular", /^@angular\/core$/i],
    ["Svelte", /^svelte$/i],
    ["Express", /^express$/i],
    ["Fastify", /^fastify$/i],
    ["NestJS", /^@nestjs\/core$/i],
    ["Django", /^django$/i],
    ["FastAPI", /^fastapi$/i],
    ["Flask", /^flask$/i],
    ["Spring Boot", /^spring-boot/i],
    ["Rails", /^rails$/i],
    ["LangGraph", /^langgraph$/i],
    ["LangChain", /^langchain$/i],
    ["Vite", /^vite$/i],
    ["Vercel AI SDK", /^ai$/i],
    ["PyTorch", /^torch$/i],
    ["TensorFlow", /^tensorflow$/i],
  ].flatMap(([name, pattern]) => {
    const dep = deps.find((d) => pattern.test(d[0]));
    return dep ? [[name, dep[1], dep[2]]] : [];
  });
  const tech = frameworks
    .slice(0, 6)
    .map((r) => r[0])
    .join(", ");
  const rows = (list, label) => list.map((p) => [p.split("/").pop(), label, p]);
  const sections = {};
  function add(id, summary, head, items, next) {
    sections[id] = {
      id,
      title: tasks[id][0],
      summary,
      head,
      items: items
        .slice(0, 40)
        .map((row) => row.map((cell) => String(cell).slice(0, 240))),
      count: items.length,
      next,
      findings: [],
      ai: false,
    };
  }
  const basis = langs.length
    ? langs
        .slice(0, 3)
        .map(([l, n]) => l + " (" + n + ")")
        .join(", ")
    : "No recognized language extensions";
  add(
    "overview",
    (description ? description + " " : "") +
      slug +
      " contains " +
      total.toLocaleString("en-US") +
      " indexed files on " +
      branch +
      ". " +
      (langs.length
        ? langs[0][0] +
          " accounts for " +
          langs[0][1] +
          " of " +
          src.length +
          " recognized source files. "
        : "") +
      (tech ? "Declared dependencies include " + tech + ". " : "") +
      (routes.length
        ? "The source exposes " +
          routes.length +
          " route declarations, including " +
          routes[0][0] +
          " " +
          routes[0][1] +
          " in " +
          routes[0][2] +
          ". "
        : "") +
      "This snapshot includes " +
      manifests.length +
      " package manifests and " +
      infra.length +
      " infrastructure files.",
    ["Property", "Value"],
    [
      ["Default branch", branch],
      ["Revision", commit.slice(0, 12)],
      ["License", license],
      ["Language mix", basis],
      [
        "Content coverage",
        samples.length +
          " text files read from " +
          paths.length +
          " retained paths",
      ],
    ],
    data.truncated
      ? "Review the omitted areas before basing a migration estimate on this partial index."
      : infra.length
        ? "Compare " +
          infra[0] +
          " with the running environment. Confirm release ownership and the rollback process before planning changes."
        : "Confirm runtime ownership and deployment details with the maintainers before planning changes.",
  );
  add(
    "architecture",
    "The retained tree spans " +
      roots.length +
      " top-level groups. " +
      (entries.length
        ? "Start with " +
          (routes[0]?.[2] || entries[0]) +
          " and trace the imports in Interfaces & data flow."
        : "No conventional entry file was identified by name."),
    ["Area", "Files or role"],
    [
      ...roots
        .slice(0, 10)
        .map(([k, n]) => [
          k,
          String(n),
          paths.find((p) =>
            k === "Root files" ? !p.includes("/") : p.startsWith(k),
          ),
        ]),
      ...rows(entries.slice(0, 10), "Entry candidate"),
    ],
    "Verify which entry points run together and which are built or deployed independently.",
  );
  add(
    "stack",
    basis +
      ". Counts use file extensions across the inventory. " +
      (tech
        ? "The reviewed manifests declare " + tech + "."
        : "No supported framework was identified in the reviewed declarations."),
    ["Technology", "Evidence"],
    [
      ...langs.map(([l, n]) => [
        l,
        n + " files",
        src.find((p) => lang[p.split(".").pop()] === l),
      ]),
      ...frameworks,
      ...rows(manifests, "Manifest"),
    ],
    "Compare declared runtime versions with the versions used in deployment and CI.",
  );
  add(
    "code",
    modules.length +
      " source files were mapped. " +
      (modules.find((m) => m.entry)
        ? "Begin with " +
          modules.find((m) => m.entry).path +
          " and follow the local imports in the source index. "
        : "Check the startup command to identify the entry point. ") +
      "The index lists declaration candidates and resolved imports. Confirm runtime call order separately.",
    ["Declaration or module", "Location and local imports"],
    modules.map((m) => [
      m.symbols[0]?.name || m.path.split("/").pop(),
      [
        m.entry ? "Entry candidate" : "",
        m.symbols[0] ? "L" + m.symbols[0].line : "",
        m.imports.length + " local imports",
      ]
        .filter(Boolean)
        .join(" · "),
      m.path,
    ]),
    "Trace an example input from the first handler to its return value and record every side effect. Check early returns and recovery paths.",
  );
  add(
    "data",
    records.length +
      " data handling patterns and " +
      db.length +
      " storage or messaging references matched in the reviewed text. Verify field ownership and retention against actual configuration.",
    ["Stage", "Reference"],
    [...records, ...db],
    "Trace one record from validation through transformation to storage or disposal. Verify retention and deletion with a test record.",
  );
  add(
    "dependencies",
    deps.length +
      " package declarations were extracted from the reviewed text. " +
      (db.length
        ? "Storage or messaging references appear in " +
          db
            .map((r) => r[2])
            .filter((v, i, a) => a.indexOf(v) === i)
            .join(", ") +
          "."
        : "Persistence could not be established from the reviewed text."),
    ["Package or layer", "Declaration"],
    [...db, ...deps],
    "Check resolved versions in lockfiles. Verify the owner, retention policy and backup process for each data store.",
  );
  add(
    "flows",
    routes.length +
      " route declarations and " +
      edges.length +
      " import references matched the supported patterns. Mounted prefixes and dynamically registered routes require runtime confirmation.",
    ["Origin", "Route or import"],
    [...routes, ...edges],
    routes.length
      ? "Trace " +
          routes[0][0] +
          " " +
          routes[0][1] +
          " through " +
          routes[0][2] +
          ". Check the input contract, authorization, storage calls and error responses."
      : "Trace a representative request from validation through business logic, storage and error handling.",
  );
  add(
    "infrastructure",
    infra.length +
      " deployment or automation files were identified by path. Configuration files describe intended deployment, not live resources.",
    ["Configuration", "Purpose"],
    infra.map((p) => [
      p.split("/").pop(),
      /workflows|jenkins|gitlab/i.test(p)
        ? "Automation"
        : /docker|compose/i.test(p)
          ? "Container"
          : /\.tf$/.test(p)
            ? "Provisioning"
            : "Deployment",
      p,
    ]),
    "Verify the build command, runtime limits, release approvals and rollback procedure in the active environment.",
  );
  add(
    "security",
    controls.length +
      " control categories have matching references. Library names alone cannot establish enforcement. This review covers design signals only.",
    ["Control", "Observed reference"],
    controls,
    "Confirm least-privilege access, request validation, secret handling and the controls applied at each external interface.",
  );
  add(
    "telemetry",
    telemetry.length +
      " operational signal categories appear in the reviewed text. Matching references may include documentation or inactive code.",
    ["Signal", "Observed reference"],
    telemetry,
    "Follow one failed request across logs, traces and alerts. Check which team receives and resolves the alert.",
  );
  add(
    "docs",
    guides.length +
      " documentation paths and " +
      checks.length +
      " test-related paths were found. " +
      scripts.length +
      " package scripts were identified.",
    ["Resource", "Type"],
    [
      ...rows(guides.slice(0, 8), "Guide or API reference"),
      ...scripts,
      ...rows(checks.slice(0, 8), "Test candidate"),
    ],
    checks.length
      ? "Reproduce the documented setup in a clean environment and run the test suite. Start with " +
          checks[0] +
          "."
      : "Confirm where automated tests run. No conventional test path was found in the retained tree. Document the test command and expected results.",
  );
  return sections;
}

// Single-request compatibility API. Larger jobs run through the batch worker.
export function contextFor(data, id, sections) {
  return {
    repo: data.slug,
    branch: data.branch,
    commit: data.commit,
    excerpts: data.samples.map(({ path, body }) => ({
      path,
      startLine: 1,
      text: body,
    })),
    notes:
      id === "overview"
        ? order
            .slice(1)
            .map((k) => sections[k].summary)
            .join("\n")
        : "",
  };
}
