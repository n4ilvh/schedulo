import { hosting } from './hosting.js';
import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';
import multer from 'multer';
import { InputError } from './public/schedule.js';
import { buildEvents, calendarFile } from './calendar.js';
import { googleClient, scanTimetable, addEvents } from './integrations.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024, files: 1, fields: 0 },
});

function imageType(buffer) {
  if (buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (buffer.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
}

export function createApp({ scan = scanTimetable, oauth = googleClient, insert = addEvents } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set('Content-Security-Policy', "default-src 'self'; img-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'");
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });
  const local = path => fileURLToPath(new URL(path, import.meta.url));
  const host = hosting();
  if (process.env.VERCEL === '1') app.set('trust proxy', 1);
  app.use(express.static(local('./public/')));
  app.get('/', (_req, res) => res.redirect('/index.html'));
  const authRoutes = ['/api/auth/google', '/api/session', '/api/logout', '/api/create-events', '/oauth2callback'];
  if (host.live && (!host.ready || !process.env.GOOGLE_REDIRECT_URI?.startsWith('https://'))) {
    app.get('/api/session', (_req, res) => res.json({ connected: false }));
    app.use(authRoutes, (_req, res) => res.status(503).json({ error: 'Google sign-in is not configured. Download your calendar file instead.' }));
  } else app.use(authRoutes, session({
    store: host.store,
    name: 'schedulo.sid',
    secret: process.env.SESSION_SECRET || randomBytes(32).toString('hex'),
    resave: false, saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: host.live || 'auto', maxAge: 60 * 60 * 1000 },
  }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Same-origin JS can set this header. Cross-site HTML forms cannot.
    if (req.method === 'POST' && req.get('X-Schedulo') !== '1') return res.sendStatus(403);
    next();
  });
  app.use(express.json({ limit: '128kb' }));

  app.post('/api/extract-schedule', upload.single('timetable'), (req, res, next) => {
    if (!req.file || imageType(req.file.buffer) !== req.file.mimetype) {
      throw new InputError('Choose a PNG, JPG or WebP image.');
    }
    if (scan === scanTimetable && !process.env.GEMINI_API_KEY) {
      return res.status(503).json({ error: 'Scanning needs a Gemini API key. Add GEMINI_API_KEY to .env and restart, or enter your classes manually.' });
    }
    next();
  }, host.limit, async (req, res) => {
    try {
      res.json({ schedule: await scan(req.file) });
    } catch (error) {
      if (error instanceof InputError) throw error;
      const status = Number(error.status);
      if (!status || status >= 500 || status === 429) await res.locals.refundScan?.();
      const keyError = /API_KEY_INVALID|API key (not valid|expired|was reported as leaked)/i.test(error.message);
      const messages = {
        400: 'Gemini rejected the image or scan settings. Try a fresh PNG screenshot and check GEMINI_MODEL.',
        401: 'Gemini rejected the API key. Check GEMINI_API_KEY in .env and restart the server.',
        403: 'Gemini denied access. Check your API key restrictions and project permissions in Google AI Studio.',
        404: 'Gemini could not find the model. Check GEMINI_MODEL in .env and restart the server.',
        429: 'Gemini scan quota reached. Check your quota in Google AI Studio or try later.',
      };
      const reason = keyError ? 401 : status;
      const fallback = status >= 500 ? 'Gemini is busy. Your image is still selected. Try again later or enter classes manually.'
        : 'The server could not complete the Gemini request. Check the terminal for the error code.';
      // Never log raw SDK errors, which can contain credentials or image data.
      console.error('Scan failed', error.name, status || error.cause?.code || 'unknown');
      res.status(status === 429 ? 429 : 502).json({ error: messages[reason] || fallback });
    }
  });

  app.get('/api/session', (req, res) => {
    res.json({ connected: Boolean(req.session.tokens) });
  });
  app.post('/api/auth/google', (req, res) => {
    if (oauth === googleClient && !(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)) {
      return res.status(503).json({ error: 'Google sign-in needs a client ID and secret in .env. You can still download a calendar file.' });
    }
    req.session.state = randomUUID();
    res.json({ url: oauth().generateAuthUrl({
      scope: ['https://www.googleapis.com/auth/calendar.events'],
      state: req.session.state, access_type: 'online',
    }) });
  });
  app.get('/oauth2callback', async (req, res) => {
    const { code, state } = req.query;
    if (!req.session.state || state !== req.session.state || typeof code !== 'string') {
      return res.redirect('/index.html?auth=error');
    }
    delete req.session.state;
    try {
      const { tokens } = await oauth().getToken(code);
      req.session.regenerate(error => {
        if (error) return res.redirect('/index.html?auth=error');
        req.session.tokens = tokens;
        res.redirect('/index.html?auth=success');
      });
    } catch {
      res.redirect('/index.html?auth=error');
    }
  });
  app.post('/api/logout', (req, res, next) => {
    req.session.destroy(error => error ? next(error) : res.clearCookie('schedulo.sid').sendStatus(204));
  });

  app.post('/api/calendar.ics', (req, res) => {
    res.attachment('schedulo.ics').type('text/calendar').send(calendarFile(buildEvents(req.body)));
  });
  app.post('/api/create-events', async (req, res) => {
    if (!req.session.tokens) return res.status(401).json({ error: 'Connect Google before exporting.' });
    const events = buildEvents(req.body);
    if (typeof req.body.batch !== 'string' || !/^[a-f0-9-]{36}$/.test(req.body.batch)) {
      throw new InputError('Missing export ID. Reload and try again.');
    }
    try {
      await insert(req.session.tokens, req.body.batch, events);
      res.json({ count: events.length });
    } catch (error) {
      if (error.response?.status === 401) {
        delete req.session.tokens;
        return res.status(401).json({ error: 'Your Google session expired. Reconnect and retry.' });
      }
      res.status(502).json({ error: 'Export interrupted. Some classes may have been added. Retry without changing the schedule to finish.' });
    }
  });

  app.use((error, _req, res, _next) => {
    if (error instanceof InputError) return res.status(400).json({ error: error.message });
    if (error instanceof multer.MulterError) return res.status(400).json({ error: 'Choose one image up to 4 MB.' });
    if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
      return res.status(400).json({ error: 'Invalid request body.' });
    }
    console.error('Request failed', error.name, error.status);
    res.status(500).json({ error: 'Request failed. Check your connection and server configuration, then try again.' });
  });
  return app;
}

export default createApp();

if (!process.env.VERCEL && process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, '0.0.0.0', () => console.log(`Schedulo at http://localhost:${port}`));
}
