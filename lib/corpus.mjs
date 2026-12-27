import { repository, redactGemini, scrub } from "./github.mjs";
const validHash = /^[a-f0-9]{40,64}$/;
const protectedFile =
  /(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|\.netrc|\.pypirc|\.htpasswd|id_(?:rsa|dsa|ed25519)|(?:credentials?|secrets?|service[-_]account|private[-_]key)(?:\.[^.\/]+)?)$|\.(?:pem|key|p12|pfx|keystore|tfstate|jks|kdbx)$/i;
export function exclusion(file) {
  const p = file.path;
  if (file.type === "commit") return "Submodule pointer";
  if (file.mode === "120000") return "Symbolic link";
  if (
    redactGemini(p) !== p ||
    p.split("/").some((k) => !k || k === "." || k === "..") ||
    /[\x00-\x1f\\]/.test(p)
  )
    return "Unsafe path";
  if (
    protectedFile.test(p) &&
    !/(?:^|\/)\.env\.(?:sample|example|template)$|\.tf$/i.test(p)
  )
    return "Protected file";
  return "";
}

export async function treeAt(commit, read) {
  const result = await read(commit, true);
  if (!result.truncated) return result.tree.filter((f) => f.type !== "tree");
  const files = [],
    queue = [{ sha: commit, prefix: "" }];
  for (let n = 0; n < queue.length; n++) {
    const { sha, prefix } = queue[n];
    const page = await read(sha, false);
    if (page.truncated)
      throw Error(
        "GitHub returned an incomplete directory. Coverage cannot be verified.",
      );
    for (const f of page.tree) {
      const path = prefix + f.path;
      if (f.type === "tree") queue.push({ sha: f.sha, prefix: path + "/" });
      else files.push({ ...f, path });
    }
  }
  return files;
}
export async function openRepo(input, token, signal) {
  const slug = repository(input);
  async function request(path, raw = false) {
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
      signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]),
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
    });
    if ([403, 429].includes(res.status))
      throw Error(
        "GitHub rate or access limit. Wait for the quota to reset or add a read-only GitHub token.",
      );
    if (res.status === 401)
      throw Error("GitHub declined the token. Check its permissions.");
    if (res.status === 404)
      throw Error(
        "Repository unavailable. Check the URL and access permissions.",
      );
    if (res.status === 409) throw Error("This repository has no commits yet.");
    if (!res.ok)
      throw Error("GitHub could not read this revision. Please retry.");
    return raw ? res : res.json();
  }
  const info = await request("");
  if (info.full_name.toLowerCase() !== slug.toLowerCase())
    throw Error("Use the current GitHub repository URL.");
  const commit = (await request("/commits?per_page=1"))[0]?.sha;
  if (!validHash.test(commit))
    throw Error("GitHub returned an invalid revision.");
  const files = await treeAt(commit, (sha, recursive) => {
    if (!validHash.test(sha)) throw Error("GitHub returned an invalid tree.");
    return request("/git/trees/" + sha + (recursive ? "?recursive=1" : ""));
  });
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const meta = {
    slug: info.full_name,
    commit,
    branch: info.default_branch,
    license: info.license?.spdx_id || "Unspecified",
    private: !!info.private,
    date: new Date().toISOString(),
    description: scrub(info.description || "").slice(0, 400),
    total: files.length,
    truncated: false,
  };
  async function read(f) {
    if (exclusion(f) || !validHash.test(f.sha))
      throw Error("GitHub returned an invalid file reference.");
    if (!f.size) return new Uint8Array();
    const url = new URL("https://raw.githubusercontent.com/");
    url.pathname =
      "/" +
      slug +
      "/" +
      commit +
      "/" +
      f.path.split("/").map(encodeURIComponent).join("/");
    const res = meta.private
      ? await request("/git/blobs/" + f.sha, true)
      : await fetch(url, {
          signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]),
          cache: "no-store",
          redirect: "error",
          credentials: "omit",
        });
    if (!res.ok)
      throw Error("GitHub failed to return a file. Retry to continue.");
    return new Uint8Array(await res.arrayBuffer());
  }
  return { meta, files, read };
}

export function decodeFile(file, bytes) {
  if (bytes.byteLength !== file.size)
    throw Error(
      "GitHub file length changed or the download was incomplete. Retry to continue.",
    );
  let text;
  try {
    const enc =
      bytes[0] === 255 && bytes[1] === 254
        ? "utf-16le"
        : bytes[0] === 254 && bytes[1] === 255
          ? "utf-16be"
          : "utf-8";
    text = new TextDecoder(enc, { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return { reason: "Binary or unsupported encoding" };
  }
  if (text.includes("\0")) return { reason: "Binary file" };
  if (/^version https:\/\/git-lfs\.github\.com\/spec\/v1\r?\n/.test(text))
    return { reason: "Git LFS pointer" };
  // Mask known credentials before splitting. Preserve physical line numbers, including PEM blocks.
  const body = scrub(text);
  return {
    path: file.path,
    body,
    redacted: body !== text,
    bytes: bytes.byteLength,
  };
}

// Groups bound working memory. A single large blob is decoded once and split
// into as many contiguous parts as required, without splitting surrogate pairs.
export function plan(files, width) {
  const groups = [],
    excluded = [];
  let bytes = 0,
    group = [];
  function close() {
    if (group.length) groups.push(group);
    bytes = 0;
    group = [];
  }
  for (const f of files) {
    const reason = exclusion(f);
    if (reason) {
      excluded.push({
        path: reason === "Unsafe path" ? "[protected path]" : f.path,
        reason,
      });
      continue;
    }
    if (!Number.isSafeInteger(f.size) || f.size < 0)
      throw Error("GitHub did not provide a valid file size.");
    if (bytes + f.size > width || group.length >= 180) close();
    group.push(f);
    bytes += f.size;
  }
  close();
  return { groups, excluded };
}
export function* partitions(files, width) {
  let batch = [],
    used = 0;
  for (const { path, body } of files) {
    let pos = 0,
      line = 1;
    do {
      if (
        batch.length &&
        (used + body.length - pos > width || batch.length >= 180)
      ) {
        yield batch;
        batch = [];
        used = 0;
      }
      let end = Math.min(body.length, pos + width);
      if (end < body.length) {
        const br = pos + body.slice(pos, end).lastIndexOf("\n");
        if (br > pos + width * 0.7) end = br + 1;
        if (/[\uD800-\uDBFF]/.test(body[end - 1])) end--;
      }
      if (end <= pos && body.length > pos)
        throw Error("Invalid segment length.");
      const text = body.slice(pos, end);
      batch.push({ path, text, startLine: line, offset: pos });
      line += text.split("\n").length - 1;
      pos = end;
      used += text.length;
    } while (pos < body.length);
  }
  if (batch.length) yield batch;
}
