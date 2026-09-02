# Honeymoon — backend Segpay (squelette)

Ce dossier est le "Phase 3" backend/webhook prévu dans ton plan. Il tourne sur
le VPS — **jamais** dans le navigateur, jamais sur Vercel/GitHub Pages.
C'est lui, et lui seul, qui a le droit de dire "ce paiement est confirmé,
débloque le contenu".

## Pourquoi ça existe

Aujourd'hui, sans ce backend, débloquer un abonnement/pack repose sur du
JavaScript côté navigateur (mock). N'importe qui peut modifier ce
JavaScript. Une fois Segpay branché, c'est CE serveur qui reçoit la
confirmation de paiement directement de Segpay (jamais du navigateur du
visiteur) et qui écrit dans Firestore — c'est la seule façon fiable de faire
ça.

## Ce qui est réellement fait ici

- Les 6 endpoints que Segpay appelle (documentés officiellement : Inquiry,
  Enable, Disable, Cancellation, Reactivation, Transaction), avec les vrais
  noms de paramètres de leur documentation technique.
- Protection HTTP Basic Auth sur `/postbacks/*` (c'est la SEULE protection
  que Segpay propose nativement pour ses postbacks — ils ne signent rien
  comme le fait Stripe).
- Un modèle de commande Firestore (`orders`) avec journal d'audit
  (ta checklist, point 9).
- Un endpoint `/orders` que ton `app.js` doit appeler AVANT de rediriger vers
  la page de paiement Segpay, pour créer une commande "pending" liée au vrai
  membre connecté (vérifié via son token Firebase — impossible de créer une
  commande au nom de quelqu'un d'autre).

## Ce qui N'EST PAS fait (à faire ensemble, plus tard)

- **`grantAccess` / `revokeAccess`** (dans `src/lib/orders.js`) sont des
  TODO volontaires — je n'ai pas deviné la structure exacte de tes documents
  membres/créatrices pour ne pas te donner une fausse impression que l'accès
  est réellement débloqué. On les branche ensemble sur le vrai schéma.
- **Le bouton "Subscribe"/"Buy pack" dans `app.js`** doit être modifié pour
  appeler `POST /orders` puis rediriger vers l'URL de paypage Segpay avec
  `ref1=<orderId retourné>`. Pas encore fait.
- **Le nom de domaine + HTTPS** du VPS (obligatoire — Segpay n'enverra rien
  en HTTP).

## Installation sur le VPS

```bash
npm install
cp .env.example .env
# remplis .env (voir les commentaires dedans)
