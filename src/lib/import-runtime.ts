// What import scripts can use. Browser-safe. See import-runner.ts for how
// scripts are run.

/** One transaction as returned by an import script. The server checks it again. */
export type ScriptTransaction = {
  /** "YYYY-MM-DD", or the original text if it couldn't be read. */
  date: string;
  /** Plain decimal like "-45.50", or the original text if it couldn't be read. */
  amount: string;
  description: string;
  /** null = the account's currency. */
  currency: string | null;
  /** The row it came from, saved with the transaction. */
  raw: Record<string, string> | null;
  /** Why this transaction can't be imported, if it can't. */
  error: string | null;
};

/**
 * What a new account's script starts as: a guide and an example. The guide is for
 * both users and the AI assistants they ask to write scripts, and is the only
 * documentation of what scripts can use. Keep it in sync with IMPORT_RUNTIME, file-contents.ts
 * and the checks in imports.ts.
 */
export const IMPORT_SCRIPT_TEMPLATE = String.raw`/*
IMPORT SCRIPT

Every bank lays out its files differently. This script reads the files for this
account and returns a list of transactions, which you review before saving.

New accounts start with an example below the SCRIPT line. Replace it with code
for this account's files. Or give all of this and a sample file to an AI
assistant, and paste its code there. You can change personal details in the
sample, but keep its layout.

HOW IT RUNS
The script is the body of an async function in a browser worker, so end with
"return". It has no network, page (DOM), imports or libraries, and must finish in
10 seconds. It can return up to 10,000 transactions. console.log() prints to the
browser's developer console.

READING THE FILE
fileType               "spreadsheet", "pdf" or "other" (CSV and everything else)
fileName, bytes, text  Its name, raw bytes (Uint8Array) and text
decode("windows-1252") Its text in another encoding, if text looks garbled

parseCsv(text, { delimiter: ",", skipLines: 0, headers, lowercaseHeaders: false })
  Returns rows like { "Column name": "value" }. skipLines counts every line above
  the header, even blank ones. Only pass headers (a list of column names) if the
  file has no header row. Blank rows are dropped.

readSheets()
  Returns [{ name, rows }]. Each row is a list of cells: text, numbers, or "" if
  empty. Real dates become "YYYY-MM-DD" text, with any time after it. Blank rows
  are dropped, so row numbers can differ from the file's.

readTable(rows, { skipRows: 0, headers, lowercaseHeaders: false })
  Turns a sheet's rows into rows like parseCsv's, but numbers stay numbers.

readPdf()
  Returns pages: [{ lines: [{ text, cells: [{ text, x, right }] }] }]. It can't
  read scans or password-protected PDFs. text joins the cells with two spaces.
  Cells are guessed from gaps, and empty columns have none, so tell columns apart
  by their left (x) and right edges, not by counting cells.

CREATING TRANSACTIONS
new Transaction({
  date,                // Text
  dateFormat,          // Default "YYYY-MM-DD". Uses YYYY YY MMM (Jan) MM M DD D
  amount,              // Number or text. Negative = money out
  moneyIn, moneyOut,   // Instead of amount: saved as moneyIn - moneyOut. If
                       // spending is positive, use only moneyOut
  decimal,             // Default ".". Use "," for text like "1.234,50"
  description,
  currency,            // Optional code like "EUR". Default: the account's
  raw,                 // Optional: the original row as an object, for reference
})
Text amounts can have currency symbols or codes, thousands separators, a minus
sign at either end, or parentheses for negatives. Remove other text, but apply
any sign it gives (like CR or DR). Invalid values don't throw: the review shows
them, and nothing can be imported until they're fixed.

Transaction.parseDate(text, dateFormat) and Transaction.parseAmount(text, decimal)
return a date as "YYYY-MM-DD" and a number, but throw if the value is invalid.

RULES FOR A GOOD SCRIPT
1. Include every completed transaction, including fees, refunds and card
   payments (money in on a card). Leave out pending ones, balances and totals.
2. Don't lose transactions silently. Choose rows by something simple, like having
   a date, then read them all. Never skip rows that can't be read or make up
   values. If the layout isn't as expected, throw an Error that explains why.
3. Repeat imports are matched by date, amount, currency and description, so these
   must be the same every time. Keep balances, page numbers and file names out of
   descriptions. Don't remove identical transactions: they can all be real.
4. Use the purchase date, and the amount and currency actually charged. For
   installments, that's this payment, not the full price.
5. Make it work for future files: find headers by their text, not their position,
   check every relevant sheet or page, and don't hard-code values from the sample.

FOR AI ASSISTANTS
- Work from a real sample. If it's missing, or a date format, amount sign or
  column is unclear, ask instead of guessing.
- For PDFs, also ask for the readPdf() output, as it can differ from what you see.
  The user can get it by importing the file with this script, which prints it and
  then shows an error that no transactions were found:
    console.log(JSON.stringify(readPdf().slice(0, 2))); return [];
- If the current code was written for these files, change only what's needed.
- Check the count, signs and totals against the sample. Don't say you ran the
  script unless you did.
- Reply with one code block containing all the code for below the SCRIPT line,
  without this guide. Then list your assumptions and what to check in the review.
*/

// ===== SCRIPT: replace everything below this line =====

// EXAMPLE: a CSV with the columns Date, Details, Paid out and Paid in, and
// totals that have no date. Replace it with code for this account's files.

const rows = parseCsv(text);

if (!rows.length || !("Paid out" in rows[0])) {
  throw new Error("It doesn't match this file's layout. Edit this account's import script to fit its files.");
}

return rows
  .filter((row) => row["Date"] !== "")
  .map((row) => new Transaction({
    date: row["Date"],
    dateFormat: "DD/MM/YYYY",
    description: row["Details"],
    moneyOut: row["Paid out"],
    moneyIn: row["Paid in"],
    raw: row,
  }));
`;

/**
 * The worker that runs a script. It's plain JavaScript in a string because it
 * has to be sent into the sandbox as text; it can't contain backticks or "${".
 * Everything at the top level is visible to scripts.
 */
export const IMPORT_RUNTIME = String.raw`
const toText = (value) => (value === null || value === undefined ? "" : String(value).trim());

// Fills in missing column names and makes repeated ones unique.
function nameColumns(header, lowercase) {
  const names = [];
  header.forEach((value, i) => {
    let name = toText(value) || "Column " + (i + 1);
    if (lowercase) name = name.toLowerCase();
    let unique = name;
    for (let n = 2; names.includes(unique); n++) unique = name + " (" + n + ")";
    names.push(unique);
  });
  return names;
}

// Turns rows that are lists of cells into objects, like parseCsv's.
function readTable(table, options = {}) {
  const { skipRows = 0, headers, lowercaseHeaders = false } = options;
  if (!Array.isArray(table) || !table.every(Array.isArray)) {
    throw new Error("readTable needs a sheet's rows, like readTable(readSheets()[0].rows).");
  }
  const rows = table.slice(skipRows);
  const names = nameColumns(headers || rows.shift() || [], lowercaseHeaders);
  return rows.map((cells) =>
    Object.fromEntries(names.map((name, i) => [name, cells[i] === undefined ? "" : cells[i]])),
  );
}

// Reads CSV text: fields may be in double quotes, with "" for a literal quote.
function parseCsv(text, options = {}) {
  const { delimiter = ",", skipLines = 0, headers, lowercaseHeaders = false } = options;
  if (typeof text !== "string") throw new Error("parseCsv needs the file's text, like parseCsv(text).");
  if (typeof delimiter !== "string" || delimiter.length !== 1) {
    throw new Error("parseCsv: delimiter must be a single character.");
  }
  let start = text.charCodeAt(0) === 0xfeff ? 1 : 0; // byte order mark
  let line = 1;
  const isLineEnd = (i) => text[i] === "\n" || text[i] === "\r";
  for (let skipped = 0; skipped < skipLines && start < text.length; skipped++) {
    while (start < text.length && !isLineEnd(start)) start++;
    start += text[start] === "\r" && text[start + 1] === "\n" ? 2 : 1;
    line++;
  }

  const records = [];
  let cells = [];
  let cell = "";
  let quoted = false;
  let recordLine = line;
  const endRecord = () => {
    cells.push(cell.trim());
    if (cells.some((value) => value !== "")) records.push({ line: recordLine, cells });
    cells = [];
    cell = "";
  };
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        if (c === "\n") line++;
        cell += c;
      }
    } else if (c === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (c === delimiter) {
      cells.push(cell.trim());
      cell = "";
    } else if (isLineEnd(i)) {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRecord();
      line++;
      recordLine = line;
    } else {
      cell += c;
    }
  }
  if (quoted) throw new Error("Line " + recordLine + ": a quoted field is never closed.");
  endRecord();

  const names = nameColumns(headers || (records.length ? records.shift().cells : []), lowercaseHeaders);

  return records.map((record) => {
    // Usually an unquoted delimiter in a value, which would shift the columns.
    if (record.cells.slice(names.length).some((value) => value !== "")) {
      throw new Error(
        "Line " + record.line + " has more values than the " + names.length + " columns. " +
          "Check the delimiter and skipLines options.",
      );
    }
    return Object.fromEntries(names.map((name, i) => [name, record.cells[i] || ""]));
  });
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DATE_PARTS = {
  YYYY: "(\\d{4})",
  YY: "(\\d{2})",
  MMM: "([A-Za-z]{3})[A-Za-z]*",
  MM: "(\\d{1,2})",
  M: "(\\d{1,2})",
  DD: "(\\d{1,2})",
  D: "(\\d{1,2})",
};

// Whole numbers with thousands separators, by decimal separator. Groups are
// checked so that "45,50" is an error rather than 4550 when decimal is ".".
const GROUPED = {
  ".": /^\d{1,3}(?:[,\s'’]\d{2,3})*[,\s'’]\d{3}$/,
  ",": /^\d{1,3}(?:[.\s'’]\d{2,3})*[.\s'’]\d{3}$/,
};

class Transaction {
  // Problems don't throw: they're kept in "error" and shown for this row in
  // the review, so one bad row doesn't hide the others.
  constructor(fields) {
    const {
      date, dateFormat, amount, moneyIn, moneyOut, decimal, description, currency, raw, error,
    } = fields || {};
    this.error = toText(error) || null;
    const attempt = (read, original) => {
      try {
        return read();
      } catch (err) {
        if (!this.error) this.error = err.message;
        return original;
      }
    };

    this.date = attempt(() => Transaction.parseDate(date, dateFormat), toText(date));

    const separate = amount === undefined && (moneyIn !== undefined || moneyOut !== undefined);
    const original = separate
      ? [toText(moneyIn), toText(moneyOut)].filter(Boolean).join(" / ")
      : toText(amount);
    this.amount = attempt(() => {
      if (!separate) return Transaction.parseAmount(amount, decimal);
      if (!original) throw new Error("The amount is empty.");
      const read = (value) => (toText(value) ? Transaction.parseAmount(value, decimal) : 0);
      return read(moneyIn) - read(moneyOut);
    }, original);

    this.description = toText(description).replace(/\s+/g, " ");
    if (!this.description && !this.error) this.error = "The description is empty.";
    this.currency = toText(currency).toUpperCase() || null;
    this.raw = raw || null;
  }

  // "31/12/2026" with "DD/MM/YYYY" -> "2026-12-31". A time after it is ignored.
  static parseDate(value, format = "YYYY-MM-DD") {
    if (value instanceof Date) throw new Error("Give the date as text, with a dateFormat.");
    const text = toText(value);
    if (!text) throw new Error("The date is empty.");
    const parts = [];
    const pattern = format.replace(/YYYY|YY|MMM|MM|M|DD|D|[^A-Za-z0-9\s]/g, (token) => {
      if (!DATE_PARTS[token]) return "\\" + token;
      parts.push(token);
      return DATE_PARTS[token];
    });
    if (parts.map((part) => part[0]).sort().join("") !== "DMY") {
      throw new Error('The date format "' + format + '" needs one day, one month and one year.');
    }
    const match = new RegExp("^" + pattern + "(?=$|[\\sT])").exec(text);
    if (!match) throw new Error('"' + text + '" is not a date like ' + format + ".");
    const found = {};
    parts.forEach((part, i) => {
      const part_text = match[i + 1];
      if (part === "MMM") found.M = MONTHS.indexOf(part_text.toLowerCase()) + 1;
      else found[part[0]] = Number(part_text) + (part === "YY" ? 2000 : 0);
    });
    const pad = (n, length) => String(n).padStart(length, "0");
    const iso = pad(found.Y, 4) + "-" + pad(found.M, 2) + "-" + pad(found.D, 2);
    // Dates that don't exist, like February 30, roll over to another day.
    if (new Date(Date.UTC(found.Y, found.M - 1, found.D)).toISOString().slice(0, 10) !== iso) {
      throw new Error('"' + text + '" is not a real date.');
    }
    return iso;
  }

  // "(1,234.50)" -> -1234.5. Numbers are returned as they are.
  static parseAmount(value, decimal = ".") {
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new Error("The amount is not a number.");
      return value;
    }
    if (!GROUPED[decimal]) throw new Error('decimal must be "." or ",".');
    const text = toText(value);
    if (!text) throw new Error("The amount is empty.");
    const fail = () => new Error('"' + text + '" is not an amount.');

    let rest = text
      .replace(/[\p{Sc}\p{Cf}]/gu, "") // currency signs and invisible marks
      .replace(/−/g, "-")
      .trim()
      .replace(/^[A-Z]{3}(?=[^A-Z])/, "") // currency codes
      .replace(/([^A-Z])[A-Z]{3}$/, "$1")
      .trim();
    let negative = false;
    const wrapped = /^\((.*)\)$/.exec(rest);
    if (wrapped) {
      negative = true;
      rest = wrapped[1].trim();
    }
    const [, before, digits, after] = /^([+-]?)\s*(.*?)\s*([+-]?)$/.exec(rest) || [];
    if (digits === undefined || (before && after) || (wrapped && (before || after))) throw fail();
    if (before === "-" || after === "-") negative = true;

    const [whole, fraction = "0", extra] = digits.split(decimal);
    const wholeOk = /^\d+$/.test(whole) || GROUPED[decimal].test(whole) || (whole === "" && digits !== "");
    if (extra !== undefined || !wholeOk || !/^\d+$/.test(fraction)) throw fail();
    const number = Number((whole.replace(/\D/g, "") || "0") + "." + fraction);
    return negative ? -number : number;
  }

  toJSON() {
    return {
      date: toText(this.date),
      // Four decimals cover every currency, and drop floating-point noise
      // such as 0.1 + 0.2 = 0.30000000000000004.
      amount:
        typeof this.amount === "number"
          ? this.amount.toFixed(4).replace(/\.?0+$/, "")
          : toText(this.amount),
      description: toText(this.description),
      currency: toText(this.currency) || null,
      raw: this.raw
        ? Object.fromEntries(Object.entries(this.raw).map(([key, value]) => [key, toText(value)]))
        : null,
      error: toText(this.error) || null,
    };
  }
}

let fileBytes;
let contents;

function decode(encoding) {
  return new TextDecoder(encoding).decode(fileBytes);
}

// Both were read before the script started (see file-contents.ts).
function getContents(result) {
  if (result.error !== undefined) throw new Error(result.error);
  return result.value;
}
const readSheets = () => getContents(contents.sheets);
const readPdf = () => getContents(contents.pages);

self.onmessage = async ({ data }) => {
  try {
    fileBytes = new Uint8Array(data.bytes);
    contents = data.contents;
    const [first, second] = fileBytes;
    const utf16 = first === 0xff && second === 0xfe ? "utf-16le" : first === 0xfe && second === 0xff ? "utf-16be" : null;
    // Globals rather than parameters, so that scripts can declare their own
    // variables with these names.
    self.text = decode(utf16 || "utf-8");
    self.csv = self.text; // its name when only CSVs were supported
    self.bytes = fileBytes;
    self.fileType = contents.fileType;
    self.fileName = data.fileName;

    const AsyncFunction = (async () => {}).constructor;
    let result = await new AsyncFunction(data.script)();
    if (typeof result === "string") result = JSON.parse(result);
    if (!Array.isArray(result)) {
      throw new Error('It must return a list of transactions. Is a "return" missing?');
    }
    // Plain objects get the same treatment as Transactions.
    const transactions = result.map((item) => (item instanceof Transaction ? item : new Transaction(item)));
    self.postMessage({ json: JSON.stringify(transactions) });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const name = err instanceof Error && err.name !== "Error" ? err.name + ": " : "";
    self.postMessage({ error: name + message });
  }
};
`;
