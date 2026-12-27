import { code, entry, testPath } from "./github.mjs";

// Resolve only unambiguous paths present in this revision. Do not load modules.
function resolve(path, spec, paths, python) {
  const parts = path.split("/").slice(0, -1);
  if (python) {
    const dots = spec.match(/^\.+/)?.[0].length || 0;
    if (!dots) parts.length = 0;
    else if (dots > parts.length) return;
    else parts.length -= dots - 1;
    spec = spec.slice(dots).replaceAll(".", "/");
  } else if (!spec.startsWith(".")) return;
  for (const segment of spec.split("/")) {
    if (segment === "..") {
      if (!parts.length) return;
      parts.pop();
    } else if (segment && segment !== ".") parts.push(segment);
  }
  const base = parts.join("/");
  if (!python && paths.has(base)) return base;
  const root = base.replace(/\.jsx?$/, "");
  const candidates = python
    ? [base + ".py", base + "/__init__.py"]
    : [".ts", ".tsx", ".mjs", ".js", ".jsx", ".cjs"].flatMap((ext) => [
        root + ext,
        root + "/index" + ext,
      ]);
  const matches = candidates.filter((p) => paths.has(p));
  if (matches.length === 1) return matches[0];
}
export function sourceMap({ samples, paths }) {
  const known = paths instanceof Set ? paths : new Set(paths);
  const files = samples
    .filter((f) => code.test(f.path))
    .map(({ path, body, clipped }) => {
      const symbols = [],
        imports = [],
        seen = new Set();
      const python = path.endsWith(".py");
      const lines = body.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim().slice(0, 800);
        if (!line || /^(?:\/\/|#|\/\*|\*)/.test(line)) continue;
        const name =
          line.match(
            /^(?:(?:export|default|public|private|static|async|pub|abstract|declare|final)\s+)*(?:function\*?|class|def|fn|func(?:\s+\([^)]+\))?|interface|struct|enum|model|type)\s+([a-zA-Z_$][\w$]*)/,
          )?.[1] ??
          line.match(
            /^(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*[^=]{0,80}=\s*(?:async\s+)?(?:function\b|[^;]{0,140}=>)/,
          )?.[1];
        if (name && name.length <= 72 && symbols.length < 24)
          symbols.push({ name, line: i + 1 });
        if (imports.length >= 16) continue;
        const spec = python
          ? line.match(/^(?:from|import)\s+([\w.]+)/)?.[1]
          : line.match(
              /(?:^import\s+|(?:^|\s)from\s+|(?:require|import)\s*\(\s*)["'](\.{1,2}\/[\w@./-]+)["']/,
            )?.[1];
        const target = spec && resolve(path, spec, known, python);
        if (target && target !== path && !seen.has(target)) {
          imports.push({ target, line: i + 1 });
          seen.add(target);
        }
      }
      return {
        path,
        entry: entry.test(path) && !testPath.test(path),
        clipped: !!clipped,
        lines: lines.length,
        symbols,
        imports,
      };
    });
  return readingOrder(files);
}
export function readingOrder(files) {
  // Traverse from entry candidates so related modules stay together. Cycles are common.
  const index = new Map(files.map((f) => [f.path, f])),
    ordered = [];
  function visit(first) {
    const stack = [first];
    while (stack.length) {
      const f = stack.pop();
      if (!f || !index.delete(f.path)) continue;
      ordered.push(f);
      for (let i = f.imports.length - 1; i >= 0; i--)
        stack.push(index.get(f.imports[i].target));
    }
  }
  files.filter((f) => f.entry).forEach(visit);
  files.forEach(visit);
  return ordered;
}
