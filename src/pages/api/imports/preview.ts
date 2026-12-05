import { getOwnedAccount } from "@/lib/accounts";
import { apiRoute, withUser } from "@/lib/api";
import { IMPORT_BODY_LIMIT, previewImport, readImportRequest } from "@/lib/imports";

export const config = { api: { bodyParser: { sizeLimit: IMPORT_BODY_LIMIT } } };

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
