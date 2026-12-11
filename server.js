// CineVault server: serves the pages and stores accounts in PostgreSQL
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');

const PORT = 3000;
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const sessions = new Map(); // token -> user id (cleared when the server restarts)

// Only these files can be downloaded by the browser
const FILES = {
  '/index.html': 'text/html',
  '/login.html': 'text/html',
  '/manage.html': 'text/html',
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

async function readBody(req, limit = 10000) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new Error('Request too large');
  }
  return JSON.parse(body || '{}');
}

function startSession(res, user) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, user.id);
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
       RETURNING id`,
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

// Read the user from the database each time, so role changes apply at once
async function currentUser(req) {
  const id = sessions.get(getToken(req));
  if (!id) return null;
  const result = await db.query('SELECT id, username, full_name, role FROM users WHERE id = $1', [String(id)]);
  const u = result.rows[0];
  return u ? { id: u.id, username: u.username, fullName: u.full_name, role: u.role } : null;
}

async function listBookings(userId) {
  const result = await db.query(
    `SELECT t.id, t.code, m.title, to_char(s.show_date, 'YYYY-MM-DD') AS date, to_char(s.show_time, 'HH24:MI') AS time,
            t.customer_name, t.customer_email, t.total, t.created_at, u.username,
            (SELECT string_agg(seat_id, ', ' ORDER BY seat_id) FROM ticket_seats x WHERE x.ticket_id = t.id) AS seats
     FROM tickets t
     JOIN users u ON u.id = t.user_id
     JOIN shows s ON s.id = t.show_id
     JOIN movies m ON m.id = s.movie_id
     ${userId ? 'WHERE t.user_id = $1' : ''}
     ORDER BY t.id DESC`,
    userId ? [String(userId)] : []
  );
  return result.rows.map((b) => ({
    id: b.id,
    bookingId: b.code,
    movieTitle: b.title,
    showtime: `${b.date} ${b.time}`,
    seats: b.seats,
    customerName: b.customer_name,
    customerEmail: b.customer_email,
    totalPaid: Number(b.total),
    bookedAt: new Date(b.created_at).toLocaleString(),
    username: b.username,
  }));
}

const UPCOMING = 'show_date + show_time > LOCALTIMESTAMP';

// Customers see only upcoming shows; staff see every show
async function listMovies(includePast) {
  const movies = await db.query('SELECT id, title, genre, duration, rating, format, poster FROM movies ORDER BY id');
  const shows = await db.query(
    `SELECT id, movie_id, to_char(show_date, 'YYYY-MM-DD') AS date, to_char(show_time, 'HH24:MI') AS time
     FROM shows ${includePast ? '' : `WHERE ${UPCOMING}`}
     ORDER BY show_date, show_time`
  );
  return movies.rows.map((m) => ({ ...m, shows: shows.rows.filter((s) => s.movie_id === m.id) }));
}

function toId(value) {
  return String(Number.parseInt(value, 10) || 0);
}

function validDateTime(date, time) {
  const day = new Date(`${date}T00:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(day.getTime()) &&
    day.toISOString().startsWith(date) &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
  );
}

// Add, update and delete films and showtimes (manager and admin)
async function manageFilms(res, route, body) {
  const id = toId(body.id);
  const text = (value) => String(value || '').trim().slice(0, 100);
  const date = String(body.date || '');
  const time = String(body.time || '');

  const poster = String(body.poster || '');
  if (poster && !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(poster)) {
    return sendJson(res, 400, { error: 'That picture could not be used.' });
  }

  try {
    if (route === 'POST /api/manage/movie/add') {
      const values = [body.title, body.genre, body.duration, body.rating, body.format].map(text);
      if (!values[0]) return sendJson(res, 400, { error: 'Please enter the film title.' });
      await db.query('INSERT INTO movies (title, genre, duration, rating, format, poster) VALUES ($1, $2, $3, $4, $5, $6)', [
        ...values,
        poster,
      ]);
    } else if (route === 'POST /api/manage/movie/poster') {
      await db.query('UPDATE movies SET poster = $1 WHERE id = $2', [poster, id]);
    } else if (route === 'POST /api/manage/movie/delete') {
      await db.query('DELETE FROM movies WHERE id = $1', [id]);
    } else if (route === 'POST /api/manage/show/add') {
      if (!validDateTime(date, time)) return sendJson(res, 400, { error: 'Please choose a date and time.' });
      await db.query('INSERT INTO shows (movie_id, show_date, show_time) VALUES ($1, $2, $3)', [toId(body.movieId), date, time]);
    } else if (route === 'POST /api/manage/show/update') {
      if (!validDateTime(date, time)) return sendJson(res, 400, { error: 'Please choose a date and time.' });
      await db.query('UPDATE shows SET show_date = $1, show_time = $2 WHERE id = $3', [date, time, id]);
    } else if (route === 'POST /api/manage/show/delete') {
      await db.query('DELETE FROM shows WHERE id = $1', [id]);
    } else {
      return sendJson(res, 404, { error: 'Not found' });
    }
  } catch (err) {
    // The hall is shared, so no two shows can start at the same moment
    if (err.code === '23505') return sendJson(res, 409, { error: 'The hall already has a show at that date and time.' });
    if (err.code === '23503') return sendJson(res, 409, { error: 'There are bookings for this. Cancel them first.' });
    throw err;
  }
  sendJson(res, 200, { ok: true });
}

async function createBooking(res, user, body) {
  const showId = toId(body.showId);
  const name = String(body.customerName || '').trim();
  const email = String(body.customerEmail || '').trim();
  const seats = Array.isArray(body.seats) ? [...new Set(body.seats.map(String))] : [];

  const show = await db.query(`SELECT id FROM shows WHERE id = $1 AND ${UPCOMING}`, [showId]);
  if (!show.rows.length) return sendJson(res, 400, { error: 'That show is no longer available.' });
  if (!seats.length || !seats.every((s) => /^[A-G]([1-9]|10)$/.test(s))) return sendJson(res, 400, { error: 'Please choose your seats.' });
  if (name.length < 2) return sendJson(res, 400, { error: 'Please enter your full name.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, 400, { error: 'Please enter a valid email address.' });

  // The server works out the price, so it cannot be changed in the browser
  const total = seats.reduce((sum, s) => sum + (/^[FG]/.test(s) ? 18 : 12) + 1.5, 0);
  const code = 'CV-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  try {
    // One statement: the booking and its seats are saved together or not at all
    await db.query(
      `WITH t AS (
         INSERT INTO tickets (code, user_id, show_id, customer_name, customer_email, total)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id
       )
       INSERT INTO ticket_seats (ticket_id, show_id, seat_id)
       SELECT t.id, $3, unnest(string_to_array($7, ',')) FROM t`,
      [code, String(user.id), showId, name, email, String(total), seats.join(',')]
    );
  } catch (err) {
    if (err.code === '23505') return sendJson(res, 409, { error: 'A seat was just taken. Please choose another.' });
    throw err;
  }
  const mine = await listBookings(user.id);
  sendJson(res, 200, mine.find((b) => b.bookingId === code));
}

// Every action below needs a login, and some need a role
async function api(req, res, url, user) {
  if (!user) return sendJson(res, 401, { error: 'Not logged in' });
  // Only staff may send larger requests (for film pictures)
  const bigUpload = user.role !== 'user' && url.pathname.startsWith('/api/manage/movie/');
  const body = req.method === 'POST' ? await readBody(req, bigUpload ? 1500000 : 10000) : {};
  const route = `${req.method} ${url.pathname}`;
  const isStaff = user.role === 'manager' || user.role === 'admin';
  const id = String(Number.parseInt(body.id, 10) || 0);

  if (route === 'GET /api/me') return sendJson(res, 200, user);
  if (route === 'GET /api/seats') {
    const result = await db.query('SELECT seat_id FROM ticket_seats WHERE show_id = $1', [
      toId(url.searchParams.get('show')),
    ]);
    return sendJson(res, 200, result.rows.map((r) => r.seat_id));
  }
  if (route === 'GET /api/movies') return sendJson(res, 200, await listMovies(false));
  if (route === 'GET /api/bookings') return sendJson(res, 200, await listBookings(user.id));
  if (route === 'POST /api/bookings') return createBooking(res, user, body);

  // Manager and admin
  if (url.pathname.startsWith('/api/manage/')) {
    if (!isStaff) return sendJson(res, 403, { error: 'Managers and admins only.' });
    if (route === 'GET /api/manage/bookings') return sendJson(res, 200, await listBookings());
    if (route === 'POST /api/manage/cancel') {
      await db.query('DELETE FROM tickets WHERE id = $1', [id]);
      return sendJson(res, 200, { ok: true });
    }
    if (route === 'GET /api/manage/movies') return sendJson(res, 200, await listMovies(true));
    return manageFilms(res, route, body);
  }

  // Admin only
  if (url.pathname.startsWith('/api/admin/')) {
    if (user.role !== 'admin') return sendJson(res, 403, { error: 'Admins only.' });
    if (route === 'GET /api/admin/users') {
      const result = await db.query('SELECT id, username, full_name, email, role FROM users ORDER BY id');
      return sendJson(res, 200, result.rows);
    }
    if (id === String(user.id)) return sendJson(res, 400, { error: 'You cannot change your own account.' });
    if (route === 'POST /api/admin/role') {
      if (!['user', 'manager', 'admin'].includes(body.role)) return sendJson(res, 400, { error: 'Unknown role.' });
      await db.query('UPDATE users SET role = $1 WHERE id = $2', [body.role, id]);
      return sendJson(res, 200, { ok: true });
    }
    if (route === 'POST /api/admin/delete') {
      await db.query('DELETE FROM users WHERE id = $1', [id]);
      return sendJson(res, 200, { ok: true });
    }
  }

  sendJson(res, 404, { error: 'Not found' });
}

async function handle(req, res) {
  const fullUrl = new URL(req.url, 'http://localhost');
  const url = fullUrl.pathname;

  if (req.method === 'POST') {
    if (req.headers['content-type'] !== 'application/json') return sendJson(res, 415, { error: 'JSON only' });
    if (url === '/api/register') return register(req, res);
    if (url === '/api/login') return login(req, res);
    if (url === '/api/logout') {
      sessions.delete(getToken(req));
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'session=; Max-Age=0; Path=/' });
    }
  }

  const user = await currentUser(req);
  if (url.startsWith('/api/')) return api(req, res, fullUrl, user);

  // The first visit goes to the login page; the booking page needs a login
  if (url === '/' || (url === '/index.html' && !user)) {
    res.writeHead(302, { Location: user ? '/index.html' : '/login.html' });
    return res.end();
  }

  if (url === '/manage.html' && (!user || user.role === 'user')) {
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

// Sample films, added only when there are none
async function seedFilms() {
  const existing = await db.query('SELECT id FROM movies LIMIT 1');
  if (existing.rows.length) return;
  await db.query(`
    INSERT INTO movies (title, genre, duration, rating, format) VALUES
      ('Dune: Part Two', 'Sci-Fi / Adventure', '2h 46m', 'PG-13', 'IMAX Laser'),
      ('Interstellar', 'Sci-Fi / Drama', '2h 49m', 'PG-13', '70mm Film'),
      ('Oppenheimer', 'Biography / Thriller', '3h 00m', 'R', 'Dolby Atmos')
  `);
  await db.query(`
    INSERT INTO shows (movie_id, show_date, show_time)
    SELECT m.id, CURRENT_DATE + d, v.t::time
    FROM (VALUES ('Dune: Part Two', '10:00'), ('Interstellar', '14:00'), ('Oppenheimer', '18:30')) AS v(title, t)
    JOIN movies m ON m.title = v.title
    CROSS JOIN generate_series(1, 3) AS d
  `);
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
  await db.query(`
    CREATE TABLE IF NOT EXISTS movies (
      id       SERIAL PRIMARY KEY,
      title    TEXT NOT NULL,
      genre    TEXT NOT NULL DEFAULT '',
      duration TEXT NOT NULL DEFAULT '',
      rating   TEXT NOT NULL DEFAULT '',
      format   TEXT NOT NULL DEFAULT ''
    )
  `);
  await db.query("ALTER TABLE movies ADD COLUMN IF NOT EXISTS poster TEXT NOT NULL DEFAULT ''");
  await db.query(`
    CREATE TABLE IF NOT EXISTS shows (
      id        SERIAL PRIMARY KEY,
      movie_id  INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
      show_date DATE NOT NULL,
      show_time TIME NOT NULL,
      UNIQUE (show_date, show_time)
    )
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS tickets (
      id             SERIAL PRIMARY KEY,
      code           TEXT UNIQUE NOT NULL,
      user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      show_id        INTEGER NOT NULL REFERENCES shows(id),
      customer_name  TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      total          NUMERIC(10,2) NOT NULL,
      created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS ticket_seats (
      ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
      show_id   INTEGER NOT NULL,
      seat_id   TEXT NOT NULL,
      PRIMARY KEY (show_id, seat_id)
    )
  `);
  await seedFilms();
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
