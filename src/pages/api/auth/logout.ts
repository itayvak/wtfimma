import { apiRoute } from "@/lib/api";
import { destroySession } from "@/lib/session";

export default apiRoute({
  async POST(req, res) {
    await destroySession(req, res);
    res.status(200).json({ ok: true });
  },
});
