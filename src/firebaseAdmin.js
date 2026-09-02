/* Initialise le SDK Admin Firebase — le SEUL endroit du système qui a le
 * droit d'écrire un statut de paiement "confirmé". Le front-end (app.js) ne
 * doit jamais avoir ce niveau d'accès : c'est justement le problème que ce
 * backend corrige (aujourd'hui, sans lui, tout accès payant reposerait sur
 * une simple variable JavaScript côté navigateur). */
const admin = require('firebase-admin');
const fs = require('fs');
const path = require('path');

function loadServiceAccount() {
  const p = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (!p) {
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT_PATH manquant dans .env — voir .env.example'
    );
  }
  const resolved = path.isAbsolute(p) ? p : path.join(process.cwd(), p);
  if (!fs.existsSync(resolved)) {
    throw new Error(
      `Fichier de compte de service introuvable : ${resolved}\n` +
      'Télécharge-le depuis Firebase Console -> Paramètres du projet -> ' +
      'Comptes de service -> Générer une nouvelle clé privée.'
    );
  }
  return JSON.parse(fs.readFileSync(resolved, 'utf8'));
}

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(loadServiceAccount())
  });
}

const db = admin.firestore();

module.exports = { admin, db };
