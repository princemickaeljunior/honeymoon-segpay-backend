/* Les 5 postbacks "Member Management" (Inquiry/Enable/Disable/Cancellation/
 * Reactivation) sont SYNCHRONES : Segpay attend une réponse texte précise
 * (ex. "GOOD") dans un délai court, sinon ça compte comme un échec et Segpay
 * réessaie. Le postback "Transaction" est ASYNCHRONE : Segpay ne lit que le
 * code HTTP (200 = ok), pas le corps de la réponse.
 * Segpay envoie ces appels en GET, avec les données dans la query string —
 * PAS en POST JSON (confirmé par leur doc officielle). */
const express = require('express');
const router = express.Router();
const orders = require('../lib/orders');

const OK = () => process.env.SEGPAY_EXPECTED_RESPONSE || 'GOOD';
const FAIL = () => process.env.SEGPAY_ERROR_RESPONSE || 'BAD';

// L'orderId qu'on a nous-mêmes généré est renvoyé par Segpay tel quel dans
// le champ personnalisé "ref1" (configuré comme <extra ref1> côté Segpay).
function extractOrderId(q) {
  return q.ref1 || q.orderid || null;
}

/* ---- Inquiry : Segpay vérifie si un identifiant existe déjà ------------ */
router.get('/inquiry', (req, res) => {
  // On n'utilise pas de comptes "username" Segpay séparés ici (les membres
  // sont déjà des comptes Firebase) — on renvoie juste OK pour ne jamais
  // bloquer un paiement sur cette étape.
  res.status(200).send(OK());
});

/* ---- Enable : achat/abonnement approuvé -> débloquer l'accès ----------- */
router.get('/enable', async (req, res) => {
  try {
    const orderId = extractOrderId(req.query);
    if (!orderId) { console.error('Enable postback sans ref1/orderId', req.query); return res.status(200).send(FAIL()); }
    const order = await orders.applyEnable(orderId, req.query);
    if (!order) { console.error('Enable postback: commande introuvable', orderId); return res.status(200).send(FAIL()); }
    res.status(200).send(OK());
  } catch (e) {
    console.error('Enable postback error', e);
    res.status(200).send(FAIL());
  }
});

/* ---- Disable : abonnement expiré / remboursé / rétrofacturé -> retirer l'accès */
router.get('/disable', async (req, res) => {
  try {
    const orderId = extractOrderId(req.query);
    if (!orderId) { console.error('Disable postback sans ref1/orderId', req.query); return res.status(200).send(FAIL()); }
    const order = await orders.applyDisable(orderId, req.query);
    if (!order) { console.error('Disable postback: commande introuvable', orderId); return res.status(200).send(FAIL()); }
    res.status(200).send(OK());
  } catch (e) {
    console.error('Disable postback error', e);
    res.status(200).send(FAIL());
  }
});

/* ---- Cancellation : le membre a demandé l'annulation -------------------- */
router.get('/cancellation', async (req, res) => {
  try {
    const orderId = extractOrderId(req.query);
    if (!orderId) return res.status(200).send(FAIL());
    await orders.applyCancellation(orderId, req.query);
    res.status(200).send(OK());
  } catch (e) {
    console.error('Cancellation postback error', e);
    res.status(200).send(FAIL());
  }
});

/* ---- Reactivation : un abonnement annulé/expiré reprend ----------------- */
router.get('/reactivation', async (req, res) => {
  try {
    const orderId = extractOrderId(req.query);
    if (!orderId) return res.status(200).send(FAIL());
    await orders.applyReactivation(orderId, req.query);
    res.status(200).send(OK());
  } catch (e) {
    console.error('Reactivation postback error', e);
    res.status(200).send(FAIL());
  }
});

/* ---- Transaction : journal de TOUTE transaction (vente/remboursement/CB) */
router.get('/transaction', async (req, res) => {
  try {
    await orders.logTransaction(req.query);
    res.sendStatus(200); // asynchrone : seul le code HTTP compte pour Segpay
  } catch (e) {
    console.error('Transaction postback error', e);
    res.sendStatus(500);
  }
});

module.exports = router;
