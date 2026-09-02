/* Script à lancer UNE SEULE FOIS, depuis un ordinateur (pas depuis le
 * téléphone), pour activer le TOTP comme second facteur au niveau du
 * projet Firebase. Aucune interface web n'existe pour ça (confirmé dans la
 * doc officielle Firebase/Identity Platform) — c'est le seul moyen.
 *
 * Prérequis :
 *   1. Avoir Node.js installé sur l'ordinateur utilisé.
 *   2. Être dans le dossier segpay-backend (ou copier ce fichier + avoir
 *      firebase-admin installé : `npm install firebase-admin`).
 *   3. Avoir le fichier service-account.json (même que pour le backend
 *      Segpay) au même endroit, ou ajuster le chemin ci-dessous.
 *
 * Utilisation :
 *   node enable-totp.js
 *
 * Résultat attendu : "TOTP MFA activé pour ce projet." Ensuite, le bouton
 * "Set up 2FA" dans app.js fonctionnera pour de vrai.
 */
const admin = require('firebase-admin');
const path = require('path');
const fs = require('fs');

const SERVICE_ACCOUNT_PATH = path.join(__dirname, 'service-account.json');

if (!fs.existsSync(SERVICE_ACCOUNT_PATH)) {
  console.error(
    `Fichier introuvable : ${SERVICE_ACCOUNT_PATH}\n` +
    'Télécharge-le depuis Firebase Console -> Paramètres du projet -> ' +
    'Comptes de service -> Générer une nouvelle clé privée, et dépose-le ' +
    'à côté de ce script (jamais sur GitHub).'
  );
  process.exit(1);
}

admin.initializeApp({
  credential: admin.credential.cert(require(SERVICE_ACCOUNT_PATH))
});

async function main() {
  await admin.auth().projectConfigManager().updateProjectConfig({
    multiFactorConfig: {
      providerConfigs: [{
        state: 'ENABLED',
        totpProviderConfig: {
          adjacentIntervals: 5 // valeur par défaut recommandée par Google
        }
      }]
    }
  });
  console.log('TOTP MFA activé pour ce projet. Tu peux maintenant tester "Set up 2FA" sur le site.');
}

main().catch((e) => {
  console.error('Échec de l\'activation du TOTP :', e);
  process.exit(1);
});
