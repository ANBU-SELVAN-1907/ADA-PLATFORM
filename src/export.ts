import { handoff } from "../lib/handoff.mjs";
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import { scope, mix, source, type Report } from "./engine";
const orange = "#406514",
  ink = "#1B201F",
  grey = "#55615F",
  paper = "#F3F4F0";
const num = (i: number) => String(i + 1).padStart(2, "0");
const title = "Application discovery report";
const subtitle = (r: Report) =>
  [r.branch, r.commit.slice(0, 12), r.date.slice(0, 10)].join("   /   ");
const coverage = (s: Report["sections"][number]) =>
  s.count > s.items.length
    ? "Showing " + s.items.length + " of " + s.count + " references."
    : "";
const mode = (s: Report["sections"][number]) =>
  s.error && s.ai
    ? "Partial AI coverage"
    : s.ai
      ? "Model interpretation" +
        (s.windows?.length ? " · " + s.windows.length + " segments" : "")
      : s.error
        ? "Source analysis · model unavailable"
        : "Source analysis";
const wrap = (value: string) => value.replace(/(\S{29})/gu, "$1\u200b");
const indexNote =
  "Read entry candidates first. L marks a source line. Imports link modules by path and are not a runtime call trace. Declarations and imports are sampled.";
function sourceRows(r: Report) {
  const indexed = new Set(r.modules?.map((m) => m.path));
  return [
    ...(r.modules ?? []).map((m) => ({
      path: m.path,
      details: [
        m.entry ? "Entry candidate" : "",
        m.clipped ? "Partial file" : "",
        m.symbols.map((x) => x.name + " L" + x.line).join(" · "),
        ...m.imports.map((x) => "L" + x.line + " → " + x.target),
      ]
        .filter(Boolean)
        .join("\n"),
    })),
    ...r.samples
      .filter((p) => !indexed.has(p))
      .map((path) => ({ path, details: "" })),
  ];
}
function receipt(r: Report) {
  const c = r.coverage;
  if (!c) return indexNote;
  return [
    indexNote,
    ...(r.model
      ? c.batches.map(
          (b) =>
            "Batch " +
            b.pass +
            " · " +
            b.ranges.length +
            " file segments · " +
            b.completed.length +
            " of 10 specialists",
        )
      : []),
    ...c.exceptions.map((e) => e.path + " · " + e.reason),
    ...c.receipts.filter((f) => f.redacted).map((f) => f.path + " · Redacted"),
  ].join("\n");
}
async function pdf(r: Report) {
  const [{ default: pdfMake }, { default: fonts }] = await Promise.all([
    import("pdfmake/build/pdfmake"),
    import("pdfmake/build/vfs_fonts"),
  ]);
  const cap = (text: string): Content => ({
    text: text.toUpperCase(),
    fontSize: 9,
    color: orange,
    bold: true,
    characterSpacing: 1.25,
    margin: [0, 0, 0, 12],
  });
  const heading = (text: string): Content => ({
    text,
    fontSize: 24,
    bold: true,
    margin: [0, 0, 0, 16],
  });
  const link = (path: string, line?: number) => ({
    text: wrap(path) + (line ? " L" + line : ""),
    color: orange,
    link: source(r, path, line),
    fontSize: 9,
  });
  const content: Content[] = [
    {
      text: "ADA",
      fontSize: 23,
      bold: true,
      characterSpacing: 1.5,
      margin: [0, 12, 0, 54],
    },
    {
      canvas: [{ type: "rect", x: 0, y: 0, w: 46, h: 5, color: "#86BC25" }],
      margin: [0, 0, 0, 20],
    },
    {
      text: "Application discovery\nreport",
      fontSize: 40,
      lineHeight: 1.02,
      bold: true,
      margin: [0, 0, 0, 14],
    },
    {
      text: wrap(r.slug),
      fontSize: 17,
      color: orange,
      bold: true,
      link: "https://github.com/" + r.slug,
    },
    { text: subtitle(r), fontSize: 10, color: grey, margin: [0, 8, 0, 40] },
    cap("Contents"),
    ...r.sections.map(
      (s, i) =>
        ({
          text: [
            { text: num(i) + "     ", color: orange, bold: true },
            s.title,
          ],
          linkToDestination: s.id,
          margin: [0, 0, 0, 5],
        }) as Content,
    ),
    {
      text: num(r.sections.length) + "     Engineering handoff",
      linkToDestination: "handoff",
      margin: [0, 0, 0, 5],
    },
    {
      text: num(r.sections.length + 1) + "     Source index",
      linkToDestination: "sources",
    },
    { text: scope(r), fontSize: 9, color: grey, margin: [0, 25, 0, 0] },
  ];
  for (const [i, s] of r.sections.entries()) {
    content.push(
      { text: "", id: s.id, pageBreak: "before" },
      cap(num(i) + "    /    " + mode(s)),
      heading(s.title),
      {
        text: wrap(s.summary),
        fontSize: 11,
        lineHeight: 1.22,
        margin: [0, 0, 0, 15],
      },
    );
    content.push({
      unbreakable: true,
      stack: [
        cap("Recommended check"),
        { text: s.next, color: grey, fontSize: 10 },
      ],
      margin: [0, 0, 0, 17],
    });
    if (!i && mix(r).length) {
      const bands = mix(r);
      content.push(
        cap("Source files by language"),
        {
          canvas: bands.map((b, index) => ({
            type: "rect",
            x: bands.slice(0, index).reduce((n, m) => n + m.share * 496, 0),
            y: 0,
            w: b.share * 496,
            h: 9,
            color: b.color,
          })),
        },
        {
          text: bands
            .map((b) => b.name + "  " + b.count)
            .join("       /       "),
          fontSize: 9,
          color: grey,
          margin: [0, 7, 0, 22],
        },
      );
    }
    for (const f of s.findings)
      content.push({
        unbreakable: true,
        stack: [
          {
            text: wrap(f.title),
            bold: true,
            fontSize: 13,
            margin: [0, 0, 0, 5],
          },
          { text: wrap(f.detail) },
          {
            text: [
              { text: "Action   ", color: orange, bold: true },
              wrap(f.action),
            ],
            margin: [0, 4, 0, 5],
          },
          ...(f.test
            ? [
                {
                  text: "Acceptance test   " + wrap(f.test),
                  margin: [0, 0, 0, 5],
                } as Content,
              ]
            : []),
          link(f.source, f.line),
        ],
        margin: [0, 0, 0, 14],
      });
    if (s.items.length) {
      const head = [...s.head, ...(i ? ["Source"] : [])];
      content.push({
        table: {
          headerRows: 1,
          dontBreakRows: true,
          keepWithHeaderRows: 1,
          widths: i ? ["27%", "32%", "41%"] : ["32%", "68%"],
          body: [
            head.map((text) => ({
              text,
              bold: true,
              color: "#ffffff",
              fillColor: ink,
            })),
            ...s.items.map((row, j) =>
              row.map((v, k) => ({
                ...(k === 2 ? link(v) : { text: wrap(v.slice(0, 480)) }),
                fillColor: j % 2 ? "#FFFFFF" : paper,
              })),
            ),
          ],
        },
        fontSize: 9,
        layout: {
          hLineWidth: () => 0,
          vLineWidth: () => 0,
          paddingLeft: () => 8,
          paddingRight: () => 8,
          paddingTop: () => 4,
          paddingBottom: () => 4,
        },
      });
    } else
      content.push({
        text: "No matching evidence in the reviewed text.",
        color: grey,
      });
    if (coverage(s))
      content.push({
        text: coverage(s),
        fontSize: 9,
        color: grey,
        margin: [0, 5, 0, 0],
      });
  }
  const plan = r.handoff ?? handoff(r);
  content.push(
    { text: "", pageBreak: "before", id: "handoff" },
    cap(num(r.sections.length) + "    /    Change planning"),
    heading("Engineering handoff"),
    { text: plan.scope, color: grey, margin: [0, 0, 0, 18] },
    cap("Instructions for the coding assistant"),
    { text: wrap(plan.prompt), margin: [0, 0, 0, 20] },
  );
  for (const t of plan.tickets) {
    const stack: Content[] = [
      {
        text: t.id + "    " + t.title,
        fontSize: 14,
        bold: true,
        margin: [0, 0, 0, 6],
      },
    ];
    if (t.observation)
      stack.push({
        text: "Check   " + wrap(t.observation),
        color: orange,
        bold: true,
        margin: [0, 0, 0, 4],
      });
    stack.push(
      { text: t.task },
      { text: "Acceptance   " + t.accept, margin: [0, 4, 0, 5] },
    );
    if (t.test) stack.push({ text: wrap(t.test), margin: [0, 0, 0, 5] });
    if (t.source) stack.push(link(t.source, t.line));
    content.push({ stack, unbreakable: true, margin: [0, 0, 0, 16] });
  }
  if (r.signals?.length) {
    content.push(
      {
        text: "Data, errors and telemetry",
        bold: true,
        fontSize: 16,
        margin: [0, 8, 0, 7],
      },
      {
        text: "First matching location per signal in the reviewed source. Verify each in context.",
        color: grey,
        margin: [0, 0, 0, 10],
      },
    );
    for (const a of r.signals)
      content.push({
        columns: [{ text: a.label, width: "42%" }, link(a.source, a.line)],
        margin: [0, 0, 0, 5],
      });
  }

  content.push(
    { text: "", pageBreak: "before", id: "sources" },
    cap(num(r.sections.length + 1) + "    /    Method"),
    heading("Source index"),
    { text: scope(r), margin: [0, 0, 0, 10] },
    {
      text: "Commit   " + r.commit,
      link: "https://github.com/" + r.slug + "/commit/" + r.commit,
      color: grey,
      fontSize: 9,
      margin: [0, 0, 0, 19],
    },
    { text: wrap(receipt(r)), margin: [0, 0, 0, 15] },
    ...sourceRows(r).map(
      ({ path: p, details }, i) =>
        ({
          unbreakable: true,
          stack: [
            {
              text: [
                { text: num(i) + "    ", color: grey },
                { ...link(p), bold: true },
              ],
            },
            {
              text: wrap(details),
              fontSize: 9,
              color: grey,
              margin: [20, 4, 0, 6],
            },
          ],
          margin: [0, 0, 0, 6],
        }) as Content,
    ),
  );
  const definition: TDocumentDefinitions = {
    pageSize: "A4",
    pageMargins: [48, 66, 48, 58],
    info: { title: title + " — " + r.slug, author: "ADA" },
    defaultStyle: { fontSize: 10.5, color: ink, lineHeight: 1.17 },
    content,
    header: (n) =>
      n === 1
        ? (null as unknown as Content)
        : {
            columns: [
              { text: "ADA     /     DISCOVERY", color: orange, bold: true },
              { text: r.slug, alignment: "right", width: "65%" },
            ],
            fontSize: 9,
            color: grey,
            margin: [48, 26, 48, 0],
          },
    footer: (n, total) => ({
      columns: [
        { text: "ADA    /    " + r.commit.slice(0, 12) },
        { text: n + "    /    " + total, alignment: "right" },
      ],
      margin: [48, 23, 48, 0],
      color: grey,
      fontSize: 9,
    }),
  };
  return new Promise<Blob>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("PDF generation timed out. Try Word export.")),
      45000,
    );
    pdfMake
      .createPdf(definition, undefined, undefined, fonts)
      .getBlob((blob) => {
        clearTimeout(timer);
        resolve(blob);
      });
  });
}
async function word(r: Report) {
  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    Table,
    TableRow,
    TableCell,
    WidthType,
    HeadingLevel,
    Footer,
    Header,
    PageNumber,
    ExternalHyperlink,
    BorderStyle,
  } = await import("docx");
  const run = (text: string, size = 22, bold = false, color = ink) =>
    new TextRun({ text, font: "Calibri", bold, size, color: color.slice(1) });
  const p = (text: string, size = 22, bold = false, color = ink) =>
    new Paragraph({
      children: [run(text, size, bold, color)],
      spacing: { after: 150, line: 300, lineRule: "auto" },
      keepNext: bold,
    });
  const anchor = (path: string, line?: number) =>
    new Paragraph({
      children: [
        new ExternalHyperlink({
          children: [run(path + (line ? " L" + line : ""), 18, false, orange)],
          link: source(r, path, line),
        }),
      ],
    });
  const chapter = (i: number, text: string, label: string) => [
    new Paragraph({
      pageBreakBefore: true,
      children: [
        run(num(i) + "    /    " + label.toUpperCase(), 19, true, orange),
      ],
      keepNext: true,
      spacing: { after: 170 },
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      children: [run(text, 48, true)],
      keepNext: true,
      spacing: { after: 320 },
    }),
  ];
  const children: (
    InstanceType<typeof Paragraph> | InstanceType<typeof Table>
  )[] = [
    p("ADA    /    ENGINEERING", 24, true, orange),
    p("", 36),
    p(title, 66, true),
    p(r.slug, 35, true, orange),
    p(subtitle(r), 22, false, grey),
    p("", 32),
    p("CONTENTS", 20, true, orange),
    ...r.sections.map((s, i) => p(num(i) + "    " + s.title, 22)),
    p(num(r.sections.length) + "    Engineering handoff"),
    p(num(r.sections.length + 1) + "    Source index"),
    p(scope(r), 19, false, grey),
  ];
  const border = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  for (const [i, s] of r.sections.entries()) {
    children.push(
      ...chapter(i, s.title, mode(s)),
      p(s.summary, 24),
      p("RECOMMENDED CHECK", 19, true, orange),
      p(s.next, 21, false, grey),
    );
    if (!i && mix(r).length)
      children.push(
        p("SOURCE FILES BY LANGUAGE", 19, true, orange),
        p(
          mix(r)
            .map((b) => b.name + "  " + b.count)
            .join("       /       "),
          20,
          false,
          grey,
        ),
      );
    for (const f of s.findings)
      children.push(
        p(f.title, 27, true),
        p(f.detail),
        p("Action   " + f.action, 21, false, grey),
        ...(f.test ? [p("Acceptance test   " + f.test, 21, false, grey)] : []),
        anchor(f.source, f.line),
        p("", 10),
      );
    if (s.items.length) {
      const widths = i ? [2450, 2850, 3900] : [3100, 6100];
      children.push(
        new Table({
          width: { size: 9200, type: WidthType.DXA },
          columnWidths: widths,
          borders: {
            top: border,
            bottom: border,
            left: border,
            right: border,
            insideVertical: border,
            insideHorizontal: border,
          },
          margins: { top: 95, bottom: 95, left: 120, right: 120 },
          rows: [[...s.head, ...(i ? ["Source"] : [])], ...s.items].map(
            (row, j) =>
              new TableRow({
                tableHeader: !j,
                cantSplit: true,
                children: row.map(
                  (v, k) =>
                    new TableCell({
                      width: { size: widths[k], type: WidthType.DXA },
                      shading: {
                        fill: !j
                          ? ink.slice(1)
                          : j % 2
                            ? paper.slice(1)
                            : "FFFFFF",
                      },
                      children: [
                        j && k === 2
                          ? anchor(v)
                          : new Paragraph({
                              children: [run(v, 19, !j, j ? ink : "#FFFFFF")],
                            }),
                      ],
                    }),
                ),
              }),
          ),
        }),
      );
    } else children.push(p("No matching evidence in the reviewed text."));
    if (coverage(s)) children.push(p(coverage(s), 18, false, grey));
  }
  const plan = r.handoff ?? handoff(r);
  children.push(
    ...chapter(r.sections.length, "Engineering handoff", "Change planning"),
    p(plan.scope, 20, false, grey),
    p("INSTRUCTIONS FOR THE CODING ASSISTANT", 19, true, orange),
    p(plan.prompt),
  );
  for (const t of plan.tickets) {
    children.push(p(t.id + "    " + t.title, 28, true));
    if (t.observation)
      children.push(p("Check   " + t.observation, 21, true, orange));
    children.push(p(t.task), p("Acceptance   " + t.accept, 21, false, grey));
    if (t.test) children.push(p(t.test));
    if (t.source) children.push(anchor(t.source, t.line));
    children.push(p("", 9));
  }
  if (r.signals?.length) {
    children.push(
      p("Data, errors and telemetry", 28, true),
      p(
        "First matching location per signal in the reviewed source. Verify each in context.",
        20,
        false,
        grey,
      ),
    );
    for (const a of r.signals)
      children.push(p(a.label, 21, true), anchor(a.source, a.line));
  }

  children.push(
    ...chapter(r.sections.length + 1, "Source index", "Method"),
    p(scope(r)),
    p("Commit   " + r.commit, 19, false, grey),
    p(receipt(r), 20, false, grey),
    ...sourceRows(r).flatMap((row) =>
      row.details
        ? [
            anchor(row.path),
            ...row.details.split("\n").map((d) => p(d, 18, false, grey)),
          ]
        : [anchor(row.path)],
    ),
  );
  const doc = new Document({
    creator: "ADA",
    title: title + " — " + r.slug,
    sections: [
      {
        properties: {
          page: {
            margin: { left: 1250, right: 1250, top: 1300, bottom: 1250 },
          },
        },
        headers: {
          default: new Header({
            children: [p("ADA    /    " + r.slug, 18, false, grey)],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                children: [
                  run(
                    "DISCOVERY     /     " +
                      r.commit.slice(0, 12) +
                      "                                      ",
                    18,
                    false,
                    grey,
                  ),
                  new TextRun({
                    children: [
                      PageNumber.CURRENT,
                      "   /   ",
                      PageNumber.TOTAL_PAGES,
                    ],
                    size: 18,
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
  return Packer.toBlob(doc);
}
const formats = {
  PDF: "application/pdf",
  DOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  JSON: "application/json",
};
export type Format = keyof typeof formats;
export async function buildReport(r: Report, format: Format): Promise<File> {
  if (!Object.hasOwn(formats, format))
    throw Error("Choose a valid report format.");
  const blob =
    format === "PDF"
      ? await pdf(r)
      : format === "DOCX"
        ? await word(r)
        : new Blob([JSON.stringify(r, null, 2)]);
  const start = await blob.slice(0, 8).text(),
    end = await blob.slice(-1024).text();
  const ok =
    format === "PDF"
      ? start.startsWith("%PDF-") && end.includes("%%EOF")
      : format === "DOCX"
        ? start.startsWith("PK\x03\x04") && end.includes("PK\x05\x06")
        : start.startsWith("{") && end.trimEnd().endsWith("}");
  if (!ok)
    throw Error(
      "This file could not be validated. Retry or choose another format.",
    );
  const safe = r.slug.replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 100);
  return new File(
    [blob],
    "ADA-" + safe + "-" + r.commit.slice(0, 8) + "." + format.toLowerCase(),
    { type: formats[format] },
  );
}
