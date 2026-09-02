/* Modèle Firestore proposé (collection "orders") :
 *   {
 *     memberId: string,        // uid Firebase du membre qui paie
 *     creatorId: string|null,  // créatrice concernée (abonnement ou pack)
 *     kind: 'subscription' | 'pack',
 *     itemId: string,          // id de l'offre d'abonnement ou du pack
 *     amount: number,
 *     currency: string,
 *     status: 'pending' | 'active' | 'cancel_requested' | 'disabled' | 'refunded',
 *     segpay: { purchaseId, tranId, username } | null,
 *     createdAt, updatedAt: Firestore Timestamp,
 *     history: [{ event, at, raw }]   // journal — cf. ta checklist point 9
 *   }
 *
 * L'id du document = l'orderId qu'on envoie à Segpay comme "ref1" au moment
 * du paiement, et qu'il nous renvoie tel quel dans chaque postback — c'est
 * ce qui permet de relier un postback Segpay à LA bonne commande, sans jamais
 * faire confiance à autre chose qu'à cet identifiant que NOUS avons généré. */
const { db, admin } = require('../firebaseAdmin');

const ORDERS = 'orders';
const TRANSACTIONS = 'segpay_transactions'; // journal brut, pour la compta/l'audit

function newOrderId() {
  return db.collection(ORDERS).doc().id;
}

async function createPendingOrder({ memberId, creatorId, kind, itemId, amount, currency }) {
  const orderId = newOrderId();
  await db.collection(ORDERS).doc(orderId).set({
    memberId, creatorId: creatorId || null, kind, itemId,
    amount, currency: currency || 'EUR',
    status: 'pending',
    segpay: null,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    history: [{ event: 'created', at: new Date().toISOString() }]
  });
  return orderId;
}

async function getOrder(orderId) {
  if (!orderId) return null;
  const doc = await db.collection(ORDERS).doc(orderId).get();
  return doc.exists ? { id: doc.id, ...doc.data() } : null;
}

async function appendHistory(orderId, event, raw) {
  await db.collection(ORDERS).doc(orderId).update({
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    history: admin.firestore.FieldValue.arrayUnion({
      event, at: new Date().toISOString(), raw: raw || null
    })
  });
}

/* ---- TODO (à brancher une fois prêt) --------------------------------
 * grantAccess / revokeAccess doivent écrire dans la structure réelle du
 * document membre (ex. m.paidContent, ou un champ subscriptions[creatorId]).
 * Je n'ai pas branché ça en dur ici pour ne pas deviner une structure et te
 * donner une fausse impression que "c'est fait" — à faire ensemble une fois
 * qu'on regarde le vrai schéma Firestore des membres. */
async function grantAccess(order) {
  // Exemple à adapter :
  // await db.collection('profiles').doc(order.creatorId)
  //   .collection('members').doc(order.memberId)
  //   .set({ subscribed: true, since: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
  console.log(`[TODO grantAccess] order=${order.id} member=${order.memberId} item=${order.itemId}`);
}
async function revokeAccess(order) {
  console.log(`[TODO revokeAccess] order=${order.id} member=${order.memberId} item=${order.itemId}`);
}
/* ----------------------------------------------------------------------- */

async function applyEnable(orderId, payload) {
  const order = await getOrder(orderId);
  if (!order) return null;
  await db.collection(ORDERS).doc(orderId).update({
    status: 'active',
    segpay: { purchaseId: payload.purchaseid || null, tranId: payload.tranid || null, username: payload.username || null },
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  });
  await appendHistory(orderId, 'enable', payload);
  await grantAccess(order);
  return order;
}

async function applyDisable(orderId, payload) {
  const order = await getOrder(orderId);
  if (!order) return null;
  await db.collection(ORDERS).doc(orderId).update({
    status: 'disabled',
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  });
  await appendHistory(orderId, 'disable', payload);
  await revokeAccess(order);
  return order;
}

async function applyCancellation(orderId, payload) {
  const order = await getOrder(orderId);
  if (!order) return null;
  // "Cancellation" = le membre a DEMANDÉ l'annulation — l'accès reste actif
  // jusqu'à la fin de la période payée. La suppression réelle de l'accès
  // arrive plus tard via un postback "Disable" séparé (cf. doc Segpay).
  await db.collection(ORDERS).doc(orderId).update({
    status: 'cancel_requested',
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  });
  await appendHistory(orderId, 'cancellation', payload);
  return order;
}

async function applyReactivation(orderId, payload) {
  const order = await getOrder(orderId);
  if (!order) return null;
  await db.collection(ORDERS).doc(orderId).update({
    status: 'active',
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  });
  await appendHistory(orderId, 'reactivation', payload);
  await grantAccess(order);
  return order;
}

async function logTransaction(payload) {
  // Journal brut de TOUT événement de transaction (vente, remboursement,
  // rétrofacturation) — utile pour la compta et pour prouver, en cas de
  // litige, ce que Segpay a réellement envoyé.
  await db.collection(TRANSACTIONS).add({
    ...payload,
    receivedAt: admin.firestore.FieldValue.serverTimestamp()
  });
}

module.exports = {
  createPendingOrder, getOrder, applyEnable, applyDisable,
  applyCancellation, applyReactivation, logTransaction
};
