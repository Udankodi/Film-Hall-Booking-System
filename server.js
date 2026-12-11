// CineVault server: serves the pages and stores accounts in PostgreSQL
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');

const PORT = 3000;
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const sessions = new Map(); // token -> user (cleared when the server restarts)

// Only these files can be downloaded by the browser
const FILES = {
  '/index.html': 'text/html',
  '/login.html': 'text/html',
  '/styles.css': 'text/css',
  '/dist/app.js': 'text/javascript',
};

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function sendJson(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(data));
}

function getToken(req) {
  const match = /(?:^|;\s*)session=([a-f0-9]+)/.exec(req.headers.cookie || '');
  return match ? match[1] : '';
}

async function readBody(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 10000) throw new Error('Request too large');
  }
  return JSON.parse(body || '{}');
}

function startSession(res, user) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { username: user.username, fullName: user.full_name, role: user.role });
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': `session=${token}; HttpOnly; SameSite=Strict; Path=/` });
}

async function register(req, res) {
  const body = await readBody(req);
  const fullName = String(body.fullName || '').trim();
  const username = String(body.username || '').trim().toLowerCase();
  const email = String(body.email || '').trim();
  const password = String(body.password || '');

  let error = '';
  if (fullName.length < 2) error = 'Please enter your full name.';
  else if (!/^[a-z0-9_]{3,20}$/.test(username)) error = 'Username: 3-20 letters, numbers or _ (no spaces).';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) error = 'Please enter a valid email address.';
  else if (password.length < 6) error = 'Password must be at least 6 characters.';
  if (error) return sendJson(res, 400, { error });

  const salt = crypto.randomBytes(16).toString('hex');
  try {
    const result = await db.query(
      `INSERT INTO users (username, full_name, email, salt, password_hash)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING username, full_name, role`,
      [username, fullName, email, salt, hashPassword(password, salt)]
    );
    startSession(res, result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return sendJson(res, 409, { error: 'That username is already taken.' });
    throw err;
  }
}

async function login(req, res) {
  const body = await readBody(req);
  const result = await db.query('SELECT * FROM users WHERE username = $1', [
    String(body.username || '').trim().toLowerCase(),
  ]);
  const user = result.rows[0];
  const valid = user && hashPassword(String(body.password || ''), user.salt) === user.password_hash;
  if (!valid) return sendJson(res, 401, { error: 'Wrong username or password.' });
  startSession(res, user);
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost').pathname;
  const user = sessions.get(getToken(req));

  if (req.method === 'POST') {
    if (req.headers['content-type'] !== 'application/json') return sendJson(res, 415, { error: 'JSON only' });
    if (url === '/api/register') return register(req, res);
    if (url === '/api/login') return login(req, res);
    if (url === '/api/logout') {
      sessions.delete(getToken(req));
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'session=; Max-Age=0; Path=/' });
    }
  }

  if (url === '/api/me') {
    return user ? sendJson(res, 200, user) : sendJson(res, 401, { error: 'Not logged in' });
  }

  // The first visit goes to the login page; the booking page needs a login
  if (url === '/' || (url === '/index.html' && !user)) {
    res.writeHead(302, { Location: user ? '/index.html' : '/login.html' });
    return res.end();
  }

  if (!Object.hasOwn(FILES, url)) {
    res.writeHead(404);
    return res.end('Not found');
  }
  fs.readFile(path.join(__dirname, url), (err, data) => {
    res.writeHead(err ? 404 : 200, { 'Content-Type': FILES[url], 'Cache-Control': 'no-store' });
    res.end(err ? 'Not found' : data);
  });
}

async function start() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS users (
      id            SERIAL PRIMARY KEY,
      username      TEXT UNIQUE NOT NULL,
      full_name     TEXT NOT NULL,
      email         TEXT NOT NULL,
      salt          TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'manager', 'admin')),
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  http
    .createServer((req, res) => {
      handle(req, res).catch((err) => {
        console.error(err);
        sendJson(res, 500, { error: 'Server error. Check the terminal.' });
      });
    })
    .listen(PORT, 'localhost', () => console.log(`CineVault running at http://localhost:${PORT}`));
}

start().catch((err) => {
  console.error('Could not connect to the database:', err.message || err.code);
  process.exit(1);
});
