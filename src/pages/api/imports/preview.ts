import { getOwnedAccount } from "@/lib/accounts";
import { apiRoute, withUser } from "@/lib/api";
import { previewImport, readImportRequest } from "@/lib/imports";

// Each transaction includes its original row, so imports can be large. Next reads
// `config` from the source at build time, so the limit must be a literal here.
export const config = { api: { bodyParser: { sizeLimit: "20mb" } } };

export default apiRoute({
  /**
   * Check an import script's output without saving anything: an
   * ImportRequest → `{ preview }`, marking each row as new, duplicate or error.
   */
  POST: withUser(async (req, res, user) => {
    const request = readImportRequest(req.body);
    const account = await getOwnedAccount(user.id, request.accountId);
    res.status(200).json({ preview: await previewImport(account, request) });
  }),
});
