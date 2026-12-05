// Browser only. Reads spreadsheets and PDFs for import scripts, which can't
// load libraries themselves. This only gets the contents out; working out what
// they mean is up to the script. The libraries load when first needed.

export type ImportFile = { name: string; bytes: ArrayBuffer };

/** Date cells are text: "2026-01-31", or "2026-01-31 14:30:00" with a time. */
export type Sheet = { name: string; rows: (string | number)[][] };

/** Text that's close together, with its left and right edges in points. */
export type PdfCell = { text: string; x: number; right: number };
/** text is all the cells, separated by two spaces. */
export type PdfLine = { text: string; cells: PdfCell[] };
export type PdfPage = { lines: PdfLine[] };

/** The contents, or why there are none. The script only sees the error if it asks for them. */
type Result<T> = { value: T } | { error: string };

export type FileContents = {
  fileType: "spreadsheet" | "pdf" | "other";
  sheets: Result<Sheet[]>;
  pages: Result<PdfPage[]>;
};

async function attempt<T>(read: () => Promise<T>): Promise<Result<T>> {
  try {
    return { value: await read() };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export async function readFileContents({ name, bytes }: ImportFile): Promise<FileContents> {
  const start = new TextDecoder("latin1").decode(bytes.slice(0, 5));
  const fileType =
    start === "%PDF-" || /\.pdf$/i.test(name)
      ? "pdf"
      : /\.(xlsx|xlsm|xlsb|xls|ods)$/i.test(name)
        ? "spreadsheet"
        : "other";
  return {
    fileType,
    sheets:
      fileType === "spreadsheet"
        ? await attempt(() => readSheets(bytes))
        : { error: "readSheets() only works on spreadsheets (.xlsx, .xls or .ods)." },
    pages:
      fileType === "pdf"
        ? await attempt(() => readPdf(bytes))
        : { error: "readPdf() only works on PDFs." },
  };
}

// --- Spreadsheets ------------------------------------------------------------

async function readSheets(bytes: ArrayBuffer): Promise<Sheet[]> {
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(bytes, {
    // Only stores cells that exist, as some files claim a million empty rows.
    dense: true,
    // Number formats, which are what make a number a date.
    cellNF: true,
    // Some banks' .xls files are really HTML or CSV. Don't guess at their
    // values: 01/02/2026 would become January 2.
    raw: true,
  });
  const date1904 = workbook.Workbook?.WBProps?.date1904 ?? false;

  const readCell = (cell: import("xlsx").CellObject | undefined): string | number => {
    if (!cell || cell.v === undefined || cell.v === null) return "";
    if (cell.t === "e") return cell.w ?? "";
    if (typeof cell.v !== "number") return String(cell.v).trim();
    // Below 1 it's a time without a date.
    if (cell.v < 1 || !cell.z || !XLSX.SSF.is_date(String(cell.z))) return cell.v;
    // Straight from Excel's day number, so time zones can't shift the day.
    const d = XLSX.SSF.parse_date_code(cell.v, { date1904 });
    if (!d) return cell.v;
    const pad = (n: number, length = 2) => String(n).padStart(length, "0");
    const date = `${pad(d.y, 4)}-${pad(d.m)}-${pad(d.d)}`;
    return d.H || d.M || d.S ? `${date} ${pad(d.H)}:${pad(d.M)}:${pad(Math.floor(d.S))}` : date;
  };

  return workbook.SheetNames.map((name) => {
    const data = workbook.Sheets[name]["!data"] as import("xlsx").CellObject[][] | undefined;
    const rows: Sheet["rows"] = [];
    // forEach skips rows that don't exist; Array.from fills in missing cells.
    data?.forEach((cells) => {
      const row = Array.from(cells ?? [], readCell);
      if (row.some((value) => value !== "")) rows.push(row);
    });
    return { name, rows };
  });
}

// --- PDFs --------------------------------------------------------------------

type PdfText = { text: string; rtl: boolean; x: number; y: number; width: number; height: number };

async function readPdf(bytes: ArrayBuffer): Promise<PdfPage[]> {
  // The legacy build also runs in browsers that aren't brand new.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();

  // A copy, because PDF.js takes the data away from the page.
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) });
  try {
    const pdf = await task.promise;
    const pages: PdfPage[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const { transform } = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      const texts: PdfText[] = [];
      for (const item of items) {
        if (!("str" in item) || !item.str.trim()) continue;
        // To page coordinates: from the top left, and with rotation applied.
        const [, , c, d, x, y] = pdfjs.Util.transform(transform, item.transform);
        texts.push({
          text: item.str.trim(),
          rtl: item.dir === "rtl",
          x,
          y,
          width: item.width,
          height: Math.hypot(c, d) || item.height || 10,
        });
      }
      pages.push({ lines: toLines(texts) });
    }
    if (pages.every((page) => page.lines.length === 0)) {
      throw new Error("This PDF has no text in it. It's probably a scan, which can't be read.");
    }
    return pages;
  } catch (err) {
    if (err instanceof Error && err.name === "PasswordException") {
      throw new Error("This PDF is password-protected. Save a copy without the password and import that.");
    }
    throw err;
  } finally {
    await task.destroy();
  }
}

/** PDFs only store pieces of text and their positions, so lines are put back together from those. */
function toLines(texts: PdfText[]): PdfLine[] {
  const lines: PdfText[][] = [];
  for (const text of [...texts].sort((a, b) => a.y - b.y)) {
    const first = lines.at(-1)?.[0];
    if (first && text.y - first.y <= Math.max(2, first.height * 0.4)) lines.at(-1)!.push(text);
    else lines.push([text]);
  }

  return lines.map((line) => {
    // Numbers and symbols read the same in both directions, so they don't count.
    const letters = line.filter((t) => /\p{L}/u.test(t.text));
    const rtl = letters.filter((t) => t.rtl).length > letters.length / 2;
    line.sort((a, b) => (rtl ? b.x - a.x : a.x - b.x));

    const cells: PdfCell[] = [];
    for (const { text, x, width, height } of line) {
      const right = x + width;
      const last = cells.at(-1);
      const gap = !last ? Infinity : rtl ? last.x - right : x - last.right;
      if (last && gap < height * 0.8) {
        last.text += (gap > height * 0.1 ? " " : "") + text;
        last.x = Math.min(last.x, x);
        last.right = Math.max(last.right, right);
      } else {
        cells.push({ text, x, right });
      }
    }
    return {
      text: cells.map((cell) => cell.text).join("  "),
      cells: cells.map((cell) => ({ ...cell, x: Math.round(cell.x), right: Math.round(cell.right) })),
    };
  });
}
