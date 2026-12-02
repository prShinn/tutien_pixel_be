const express = require('express');
const asyncRoute = require('./async-route');

function createInventoryRouter({ auth, inventory, onPlayerChanged = null, onItemRegen = null }) {
  const router = express.Router();
  router.post('/player/inventory/use', auth.authenticate, asyncRoute(async (req, res) => {
    const { requestId, itemCode } = req.body || {};
    const data = await inventory.use(req.auth.sub, requestId, itemCode);
    if (onItemRegen && data?.result?.regen) {
      try { await onItemRegen(req.auth.sub, data.result.regen); } catch { /* buff hồi dần best-effort */ }
    }
    if (onPlayerChanged) {
      try { await onPlayerChanged(req.auth.sub); } catch { /* socket sync best-effort */ }
    }
    return res.json(data);
  }));
  router.post('/player/inventory/sort', auth.authenticate, asyncRoute(async (req, res) => {
    const data = await inventory.sort(req.auth.sub);
    if (onPlayerChanged) {
      try { await onPlayerChanged(req.auth.sub); } catch { /* socket sync best-effort */ }
    }
    return res.json({ ok: true, ...data });
  }));
  return router;
}

module.exports = { createInventoryRouter };
