/* Seul endpoint de ce backend appelé DEPUIS le navigateur (app.js), quand un
 * membre clique "Subscribe" / "Buy pack". Il vérifie le token Firebase du
 * membre (donc impossible de créer une commande au nom de quelqu'un
 * d'autre), crée une commande "pending" dans Firestore, et renvoie son id —
 * app.js l'ajoute ensuite comme paramètre ref1 sur le lien vers la page de
 * paiement Segpay. Quand Segpay confirme (postback "Enable"), on retrouve
 * cette même commande grâce à ref1 et on peut débloquer l'accès en toute
 * confiance, sans jamais faire confiance à un simple appel du navigateur. */
const express = require('express');
const router = express.Router();
const { admin } = require('../firebaseAdmin');
const orders = require('../lib/orders');

async function requireMember(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'missing_token' });
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.memberId = decoded.uid;
    next();
  } catch (e) {
    res.status(401).json({ error: 'invalid_token' });
  }
}

router.post('/', requireMember, async (req, res) => {
  const { creatorId, kind, itemId, amount, currency } = req.body || {};
  if (!kind || !itemId || !amount) {
    return res.status(400).json({ error: 'missing_fields' });
  }
  if (kind !== 'subscription' && kind !== 'pack') {
    return res.status(400).json({ error: 'invalid_kind' });
  }
  try {
    const orderId = await orders.createPendingOrder({
      memberId: req.memberId, creatorId, kind, itemId, amount, currency
    });
    res.status(200).json({ orderId });
  } catch (e) {
    console.error('createOrder error', e);
    res.status(500).json({ error: 'server_error' });
  }
});

module.exports = router;
