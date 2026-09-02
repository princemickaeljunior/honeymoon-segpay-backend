/* Segpay ne signe pas ses postbacks (pas de HMAC comme Stripe/PayPal) —
 * la seule protection qu'ils proposent nativement est un identifiant/mot de
 * passe HTTP Basic Auth, configurable dans leur Espace Marchand pour chaque
 * postback ("Password Protected Scripts": Domain/Username/Password). Cette
 * fonction vérifie que la requête entrante fournit bien ce couple —
 * n'importe quelle requête sans ces identifiants exacts est rejetée avant
 * même de toucher Firestore. */
const basicAuth = require('basic-auth');

function requireSegpayAuth(req, res, next) {
  const creds = basicAuth(req);
  const expectedUser = process.env.SEGPAY_POSTBACK_USER;
  const expectedPass = process.env.SEGPAY_POSTBACK_PASS;

  if (
    !creds ||
    creds.name !== expectedUser ||
    creds.pass !== expectedPass
  ) {
    res.set('WWW-Authenticate', 'Basic realm="segpay-postback"');
    return res.status(401).send(process.env.SEGPAY_ERROR_RESPONSE || 'BAD');
  }
  next();
}

module.exports = { requireSegpayAuth };
