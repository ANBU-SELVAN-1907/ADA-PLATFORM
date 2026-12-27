import { chromium } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const server = await preview({
  preview: { port: 4187, host: "127.0.0.1", strictPort: true },
});
const browser = await chromium.launch({
  headless: true,
  ...(process.platform === "win32" ? { channel: "msedge" } : {}),
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const button = (name) => p.getByRole("button", { name, exact: true });
  await p.goto("http://127.0.0.1:4187/");
  await p.locator("form").waitFor();

  const footer = p.getByRole("contentinfo");
  for (const [label, url] of [
    ["Anbu Selvan T", "https://anbu-portfolio-seven.vercel.app/"],
    ["GitHub", "https://github.com/ANBU-SELVAN-1907"],
    ["LinkedIn", "https://www.linkedin.com/in/anbu-selvan-t"],
    ["anbu.t80555@gmail.com", "mailto:anbu.t80555@gmail.com"],
  ]) {
    const link = footer.getByRole("link", { name: label, exact: true });
    assert.equal(await link.getAttribute("href"), url);
    if (url.startsWith("https:"))
      assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
  }
  await p.evaluate(() => document.fonts.ready);
  await p.mouse.move(100, 480);
  await p.mouse.wheel(0, 430);
  await p.waitForFunction(() => scrollY > 300);
  await p.waitForTimeout(650);
  const actual = await p.evaluate(() => scrollY);
  assert.ok(actual >= 340 && actual < 530);
  await p.mouse.wheel(0, -800);
  await p.waitForFunction(() => scrollY < 2);
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.waitForFunction(
    () => !document.documentElement.classList.contains("lenis"),
  );
  await button("Model settings").click();
  await p.locator("#key").fill("temporary-test-value");
  await p.locator("#model").fill("test-chat");
  await button("Save settings").click();
  const snap = {
    slug: "example/app",
    branch: "main",
    commit: "a".repeat(40),
    total: 1,
    attempted: 1,
    paths: ["main.ts"],
    samples: [{ path: "main.ts", body: "export const name = 'app'" }],
    date: "2026-01-02",
    license: "MIT",
  };
  let release,
    calls = 0;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const context = p.context();
  await context.route("https://api.github.com/**", async (route) => {
    const url = route.request().url();
    await gate;
    await route.fulfill({
      json: url.endsWith("example/app")
        ? { full_name: snap.slug, default_branch: snap.branch, private: false }
        : url.includes("/commits?")
          ? [{ sha: snap.commit }]
          : {
              tree: [
                {
                  path: "main.ts",
                  type: "blob",
                  size: snap.samples[0].body.length,
                  sha: snap.commit,
                },
              ],
            },
    });
  });
  await context.route("https://raw.githubusercontent.com/**", (route) =>
    route.fulfill({ body: snap.samples[0].body }),
  );
  await context.route("**/api/discovery", async (route) => {
    const body = route.request().postDataJSON();
    assert.equal(body.action, "review");
    assert.equal(body.context.repo, snap.slug);
    if (body.task !== "overview")
      assert.equal(body.context.excerpts[0].text, snap.samples[0].body);
    calls++;
    await route.fulfill({
      json: { summary: "Controlled test response", findings: [] },
    });
  });
  await p.locator(".entry input").fill(snap.slug);
  await button("Analyze").click();
  await p.locator(".pipeline").waitFor();
  assert.equal(await p.locator(".pipe-list li").count(), 10);
  assert.equal(
    await p.locator(".pipe-message h2").innerText(),
    "Repository mapping",
  );
  assert.equal(await p.locator(".dial canvas").count(), 1);
  await p.locator(".pipe-list li").nth(5).focus();
  assert.equal(
    await p.locator(".pipe-list li").nth(5).getAttribute("data-state"),
    "queued",
  );
  release();
  await p.locator("dialog input[type=checkbox]").check();
  await button("Start full review").click();
  await p.locator(".results").waitFor();
  assert.equal(calls, 11);
  assert.ok(
    await p.evaluate(async () =>
      (await indexedDB.databases()).some(
        (db) => db.name === "ada-public-progress",
      ),
    ),
  );
  await p.locator(".handoff summary").click();
  assert.equal(await p.locator(".handoff section").count(), 5);
  await p.locator(".handoff summary").click();
  assert.equal(await p.locator("aside button").count(), 11);
  assert.match(await p.locator(".coverage").innerText(), /11 of 11/);
  await p.locator("aside button").nth(2).click();
  await p.locator(".module-map .source-ledger summary").first().click();
  assert.match(
    await p.locator(".module-map a").first().getAttribute("href"),
    /\/blob\/a{40}\/main.ts/,
  );
  await p.locator("aside button").first().click();
  for (const [format, sig] of [
    ["PDF", "%PDF"],
    ["DOCX", "PK"],
    ["JSON", "{"],
  ]) {
    if (format !== "PDF") {
      await button("Export report").click();
      if (format === "JSON") await p.getByText("Developer options").click();
      await p.locator(".export").filter({ hasText: format }).click();
    }
    const link = p.getByRole("link", {
      name: "Download " + format,
      exact: true,
    });
    await link.waitFor();
    assert.equal(
      await link.getAttribute("type"),
      {
        PDF: "application/pdf",
        DOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        JSON: "application/json",
      }[format],
    );
    const done = p.waitForEvent("download");
    await link.click();
    const item = await done;
    assert.equal(
      item.suggestedFilename(),
      "ADA-example-app-aaaaaaaa." + format.toLowerCase(),
    );
    const bytes = await readFile(await item.path());
    if (format === "JSON")
      assert.equal(JSON.parse(bytes).handoff.tickets.length, 5);
    if (format === "DOCX") assert.ok(bytes.includes("word/document.xml"));
    if (format === "PDF") assert.ok(bytes.includes("%%EOF"));

    assert.equal(bytes.subarray(0, sig.length).toString(), sig);
    assert.ok(!bytes.includes("temporary-test-value"));
  }
  await p.setViewportSize({ width: 360, height: 760 });
  await p.getByLabel("Report section", { exact: true }).selectOption("2");
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  assert.ok(
    !(
      await p.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
    ).includes("temporary-test-value"),
  );
  await button("New discovery").click();
  assert.deepEqual(errors, []);
  console.log(
    "Scroll, accessibility preference, report navigation, storage and all downloads passed.",
  );
} finally {
  await browser.close();
  await server.close();
}
