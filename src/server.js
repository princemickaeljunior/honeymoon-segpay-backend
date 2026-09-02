require('dotenv').config();
const express = require('express');
const rateLimit = require('express-rate-limit');

const { requireSegpayAuth } = require('./middleware/basicAuth');
const postbacksRouter = require('./routes/postbacks');
const createOrderRouter = require('./routes/createOrder');

const app = express();
app.set('trust proxy', 1); // nécessaire derrière un reverse proxy (nginx) sur le VPS

app.use(express.json());

/* CORS minimal, restreint à ton vrai domaine — seule la route /orders en a
 * besoin (appelée depuis app.js). Les routes /postbacks/* sont appelées
 * serveur-à-serveur par Segpay, jamais par un navigateur. */
app.use((req, res, next) => {
  const origin = process.env.ALLOWED_ORIGIN;
  if (origin && req.headers.origin === origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

/* Anti-abus basique sur les deux surfaces publiques. Une vraie protection
 * anti-DDoS/anti-bot se fait en amont (Cloudflare, déjà utilisé pour R2) —
 * ceci protège juste ce process Node contre un flot de requêtes bêtes. */
app.use('/orders', rateLimit({ windowMs: 60_000, max: 20 }));
app.use('/postbacks', rateLimit({ windowMs: 60_000, max: 120 }));

app.get('/health', (req, res) => res.json({ ok: true }));

app.use('/orders', createOrderRouter);
app.use('/postbacks', requireSegpayAuth, postbacksRouter);

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Honeymoon Segpay backend listening on :${port}`);
});
