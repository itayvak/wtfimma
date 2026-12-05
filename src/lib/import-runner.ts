import { readFileContents, type FileContents, type ImportFile } from "./file-contents";
import { IMPORT_RUNTIME, type ScriptTransaction } from "./import-runtime";

// Browser only. Runs an account's import script on a file.
//
// Scripts may be copied from anywhere, so they're treated as untrusted:
//   - The iframe's sandbox gives them an origin of their own, so they can't
//     use the user's session or touch the page.
//   - Its content security policy, which the worker inherits, blocks all
//     network access, so they can't send the file's contents anywhere.
//   - They run in a worker, so an endless loop can't freeze the page. Removing
//     the iframe stops the worker.

const TIMEOUT_MS = 10_000;

const SANDBOX_HTML = `<!doctype html>
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; worker-src blob:">
<script>
  addEventListener("message", (event) => {
    if (event.source !== parent) return;
    // Only the parent page can receive this; its origin isn't known here.
    const reply = (message) => parent.postMessage(message, "*");
    try {
      const { runtime, ...input } = event.data;
      const url = URL.createObjectURL(new Blob([runtime], { type: "text/javascript" }));
      const worker = new Worker(url);
      worker.onmessage = (e) => reply(e.data);
      worker.onerror = (e) => reply({ error: e.message || "It couldn't be started." });
      worker.postMessage(input);
    } catch (err) {
      reply({ error: String(err) });
    }
  });
</script>`;

function runInSandbox(script: string, file: ImportFile, contents: FileContents): Promise<string> {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.style.display = "none";
    iframe.srcdoc = SANDBOX_HTML;

    const cleanUp = () => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      iframe.remove();
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) return;
      cleanUp();
      if (typeof event.data?.json === "string") resolve(event.data.json);
      else reject(new Error(String(event.data?.error ?? "It didn't return anything.")));
    };
    const timer = setTimeout(() => {
      cleanUp();
      reject(new Error(`It took longer than ${TIMEOUT_MS / 1000} seconds, so it was stopped.`));
    }, TIMEOUT_MS);

    window.addEventListener("message", onMessage);
    iframe.addEventListener(
      "load",
      () =>
        // "*" because a sandboxed iframe has no origin to name.
        iframe.contentWindow?.postMessage(
          { runtime: IMPORT_RUNTIME, script, fileName: file.name, bytes: file.bytes, contents },
          "*",
        ),
      { once: true },
    );
    document.body.append(iframe);
  });
}

/** Runs the script on the file. Rejects with a message for the user if it fails. */
export async function runImportScript(script: string, file: ImportFile): Promise<ScriptTransaction[]> {
  // Not part of the script's time limit. Problems are passed on to the script,
  // which may not need these contents.
  const contents = await readFileContents(file);
  try {
    const transactions: unknown = JSON.parse(await runInSandbox(script, file, contents));
    if (!Array.isArray(transactions)) throw new Error("It must return a list of transactions.");
    return transactions;
  } catch (err) {
    throw new Error(`This account's import script failed. ${(err as Error).message}`);
  }
}

/**
 * A short hash (cyrb53's mixing) for noticing that the same file is imported
 * again. Not for security: crypto.subtle isn't available over plain HTTP,
 * which LAN installs use.
 */
export function hashFile(bytes: ArrayBuffer): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (const byte of new Uint8Array(bytes)) {
    h1 = Math.imul(h1 ^ byte, 2654435761);
    h2 = Math.imul(h2 ^ byte, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return [h2, h1].map((h) => (h >>> 0).toString(16).padStart(8, "0")).join("");
}
