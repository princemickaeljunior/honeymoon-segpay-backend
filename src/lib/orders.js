/* Modèle Firestore proposé (collection "orders") :
 *   {
 *     memberId: string,        // uid Firebase du membre qui paie
 *     creatorId: string|null,  // créatrice concernée (abonnement ou pack)
 *     kind: 'subscription' | 'pack',
 *     itemId: string,          // id du paid_content (kind 'pack'), ou = creatorId (kind 'subscription')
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
 * faire confiance à autre chose qu'à cet identifiant que NOUS avons généré.
 *
 * grantAccess/revokeAccess écrivent EN PLUS dans le vrai schéma déjà utilisé
 * par app.js (Sales Panel manuel + espace membre "Purchases" + bouton
 * Subscribe), pour que le déblocage soit invisible pour le front — un membre
 * qui vient de payer voit son contenu débloqué exactement comme s'il avait
 * été validé manuellement dans le Sales Panel. */
const { db, admin } = require('../firebaseAdmin');

const ORDERS = 'orders';
const TRANSACTIONS = 'segpay_transactions'; // journal brut, pour la compta/l'audit

// Même défaut que DEFAULT_SPLIT_CREATOR_PERCENT côté app.js (Sales Panel).
// Si tu changes cette valeur côté front, change-la ici aussi.
const DEFAULT_SPLIT_CREATOR_PERCENT = 60;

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

/* ---- grantAccess : débloque l'accès selon le type de commande --------- */
async function grantAccess(order) {
  if (order.kind === 'pack') {
    // order.itemId = docId du paid_content ; order.creatorId = profil créatrice.
    // On écrit un document "orders" DANS le vrai chemin que lit déjà
    // renderMemberPurchasesTab (via collectionGroup('orders').where('buyerUid'...))
    // et loadMonthlyStats/openSalesPanel côté créatrice — en réutilisant le
    // MÊME id que notre commande top-level pour garder une trace croisée facile.
    const itemRef = db.collection('profiles').doc(order.creatorId)
      .collection('paid_content').doc(order.itemId);
    const creatorShare = Math.round(order.amount * DEFAULT_SPLIT_CREATOR_PERCENT) / 100;
    const platformShare = Math.round((order.amount - creatorShare) * 100) / 100;

    await itemRef.collection('orders').doc(order.id).set({
      buyerUid: order.memberId,
      buyerName: 'Segpay', buyerContact: 'segpay',
      status: 'paid',
      splitPercent: DEFAULT_SPLIT_CREATOR_PERCENT,
      creatorShare, platformShare,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      paidAt: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    await itemRef.set({
      salesCount: admin.firestore.FieldValue.increment(1),
      revenue: admin.firestore.FieldValue.increment(order.amount)
    }, { merge: true });

    // Crédite le membre acheteur en UXD (1 UXD = 1€ dépensé), comme le fait
    // déjà le Sales Panel manuel.
    try {
      await db.collection('members').doc(order.memberId).set({
        uxd: admin.firestore.FieldValue.increment(order.amount)
      }, { merge: true });
    } catch (e) { console.error('grantAccess: crédit UXD échoué', e); }

  } else if (order.kind === 'subscription') {
    // Miroir profiles/{creatorId}/subscribers/{memberId} — même document que
    // celui écrit par le flux mock actuel (wireRoomSubscribeButton /
    // openSubscribePage), donc le bouton "Subscribe" du front verra l'état
    // "abonné" sans rien changer côté UI.
    let username = '', photoURL = '';
    try {
      const memberSnap = await db.collection('members').doc(order.memberId).get();
      if (memberSnap.exists) {
        username = memberSnap.data().username || '';
        photoURL = memberSnap.data().photoURL || '';
      }
    } catch (e) { console.error('grantAccess: lecture membre échouée', e); }

    await db.collection('profiles').doc(order.creatorId)
      .collection('subscribers').doc(order.memberId).set({
        username, photoURL,
        subscribedAt: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
  }
}

/* ---- revokeAccess : retire l'accès (remboursement / rétrofacturation / fin d'abo) */
async function revokeAccess(order) {
  if (order.kind === 'pack') {
    // On ne supprime pas la commande (utile pour l'audit) : on la marque
    // "refunded" — la page Purchases du membre ne filtre que status==='paid',
    // donc le contenu disparaît de son espace automatiquement.
    const itemRef = db.collection('profiles').doc(order.creatorId)
      .collection('paid_content').doc(order.itemId);
    await itemRef.collection('orders').doc(order.id).set({
      status: 'refunded',
      refundedAt: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

  } else if (order.kind === 'subscription') {
    await db.collection('profiles').doc(order.creatorId)
      .collection('subscribers').doc(order.memberId).delete();
  }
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
