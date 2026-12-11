"use strict";
// CineVault booking page. Bookings are stored in PostgreSQL through server.js
const BOOKING_FEE = 1.5;
const ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const SEATS_PER_ROW = 10;
const byId = (id) => document.getElementById(id);
const isVip = (seatId) => seatId.startsWith('F') || seatId.startsWith('G');
const priceOf = (seatId) => (isVip(seatId) ? 18 : 12);
function escapeHtml(value) {
    return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
async function request(url, body) {
    const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    if (res.status === 401)
        location.replace('login.html');
    const data = await res.json();
    if (!res.ok)
        throw new Error(data.error);
    return data;
}
function showLabel(show) {
    const day = new Date(`${show.date}T00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    return `${day}, ${show.time}`;
}
function showModal(id, visible) {
    byId(id).classList.toggle('hidden', !visible);
    byId(id).classList.toggle('flex', visible);
}
class FilmHallBookingApp {
    constructor() {
        this.movies = [];
        this.booked = new Set();
        this.selected = new Set();
        this.bindEvents();
        this.loadMovies();
        this.updateBadge();
    }
    async loadMovies() {
        const all = await request('/api/movies');
        this.movies = all.filter((m) => m.shows.length > 0);
        this.renderTiles();
    }
    renderTiles() {
        const colours = ['from-amber-600', 'from-violet-700', 'from-sky-700', 'from-rose-700', 'from-emerald-700'];
        byId('film-tiles').innerHTML = this.movies.length
            ? this.movies
                .map((m, i) => `
            <button type="button" data-movie-id="${m.id}" class="text-left bg-charcoal border border-zinc-800 hover:border-amber-400 rounded-2xl overflow-hidden shadow-xl cursor-pointer transition hover:-translate-y-1">
              <div class="relative h-56 bg-gradient-to-br ${colours[i % colours.length]} to-zinc-900 flex items-end p-4">
                ${m.poster ? `<img src="${m.poster}" alt="" class="absolute inset-0 w-full h-full object-cover" />` : ''}
                <div class="absolute inset-0 bg-gradient-to-t from-black/90 to-transparent"></div>
                <span class="relative text-xl font-bold text-white">${escapeHtml(m.title)}</span>
              </div>
              <div class="p-4 space-y-1 text-xs text-zinc-400">
                <p>${escapeHtml([m.genre, m.duration, m.rating, m.format].filter(Boolean).join(' • '))}</p>
                <p>Next show: <span class="text-zinc-200">${showLabel(m.shows[0])}</span></p>
                <p class="text-amber-400 font-semibold">Standard $12 &bull; VIP $18</p>
              </div>
            </button>`)
                .join('')
            : '<p class="text-zinc-400 text-sm">No upcoming shows right now.</p>';
    }
    showView(booking) {
        byId('film-picker').classList.toggle('hidden', booking);
        byId('booking-view').classList.toggle('hidden', !booking);
        window.scrollTo(0, 0);
    }
    async selectMovie(movie) {
        this.movie = movie;
        this.show = movie.shows[0];
        byId('seat-grid').innerHTML = '';
        byId('form-error').classList.add('hidden');
        await this.loadHall();
        this.showView(true);
    }
    async loadHall() {
        this.selected.clear();
        const seats = this.show ? await request(`/api/seats?show=${this.show.id}`) : [];
        this.booked = new Set(seats);
        this.render();
    }
    async updateBadge() {
        const bookings = await request('/api/bookings');
        byId('ticket-count-badge').textContent = String(bookings.length);
    }
    render() {
        const m = this.movie;
        byId('selected-movie-title').textContent = m ? m.title : 'No upcoming shows';
        byId('selected-movie-meta').textContent = m ? [m.genre, m.duration, m.rating, m.format].filter(Boolean).join(' • ') : '';
        byId('showtime-container').innerHTML = (m?.shows ?? [])
            .map((show) => {
            const classes = show.id === this.show?.id
                ? 'bg-amber-500 text-black font-semibold border-amber-400'
                : 'bg-surface text-zinc-300 hover:text-white border-zinc-700';
            return `<button type="button" data-show-id="${show.id}" class="text-xs px-3.5 py-1.5 rounded-lg border cursor-pointer ${classes}">${showLabel(show)}</button>`;
        })
            .join('');
        byId('available-seats-counter').textContent = String(this.show ? ROWS.length * SEATS_PER_ROW - this.booked.size : 0);
        byId('seat-grid').innerHTML = this.show ? ROWS.map((row) => this.renderRow(row)).join('') : '';
        this.renderSummary();
    }
    renderRow(row) {
        const label = `<span class="w-5 text-xs font-mono font-bold text-center ${isVip(row) ? 'text-violet-400' : 'text-zinc-500'}">${row}</span>`;
        let seats = '';
        for (let num = 1; num <= SEATS_PER_ROW; num++) {
            const id = `${row}${num}`;
            const taken = this.booked.has(id);
            let classes = 'bg-zinc-800/90 border-zinc-700 text-zinc-300 hover:bg-zinc-700 cursor-pointer';
            if (taken)
                classes = 'bg-zinc-900/90 border-zinc-800 text-zinc-600 cursor-not-allowed opacity-50';
            else if (this.selected.has(id))
                classes = 'bg-amber-400 border-amber-300 text-black font-bold cursor-pointer';
            else if (isVip(id))
                classes = 'bg-violet-950/70 border-violet-500/60 text-violet-200 hover:bg-violet-900/90 cursor-pointer';
            if (num === 6)
                seats += '<div class="w-6"></div>'; // centre aisle
            seats += `<button type="button" data-seat-id="${id}" ${taken ? 'disabled' : ''} class="seat-btn w-9 h-8 text-[11px] font-mono font-semibold flex items-center justify-center border ${classes}">${taken ? '×' : num}</button>`;
        }
        const divider = row === 'F'
            ? '<div class="text-center text-[10px] uppercase tracking-widest text-violet-400 font-semibold my-1.5">VIP Recliner Section</div>'
            : '';
        return `${divider}<div class="flex items-center justify-center gap-2">${label}${seats}${label}</div>`;
    }
    renderSummary() {
        const seats = [...this.selected];
        const count = seats.length;
        const subtotal = seats.reduce((sum, id) => sum + priceOf(id), 0);
        const fees = count * BOOKING_FEE;
        byId('selected-count-pill').textContent = `${count} ${count === 1 ? 'Seat' : 'Seats'}`;
        byId('selected-seats-empty').classList.toggle('hidden', count > 0);
        byId('selected-seats-list').classList.toggle('hidden', count === 0);
        byId('selected-seats-list').classList.toggle('flex', count > 0);
        byId('selected-seats-list').innerHTML = seats
            .map((id) => `
        <div class="flex items-center justify-between bg-surface border border-zinc-800 rounded-lg px-3 py-2 text-xs">
          <span><strong class="font-mono text-amber-400 mr-2">${id}</strong>${isVip(id) ? 'VIP Recliner' : 'Standard Seat'}</span>
          <span class="font-mono">$${priceOf(id).toFixed(2)}
            <button type="button" data-seat-id="${id}" class="ml-3 text-zinc-500 hover:text-rose-400 font-bold" title="Remove seat">&times;</button>
          </span>
        </div>`)
            .join('');
        byId('subtotal-amount').textContent = `$${subtotal.toFixed(2)}`;
        byId('fee-amount').textContent = `$${fees.toFixed(2)}`;
        byId('total-amount').textContent = `$${(subtotal + fees).toFixed(2)}`;
        byId('btn-confirm-booking').disabled = count === 0;
    }
    ticketCard(b) {
        return `
      <div class="bg-surface border border-zinc-800 rounded-xl p-4 space-y-2 text-xs">
        <div class="flex justify-between">
          <span class="font-bold text-white text-sm">${escapeHtml(b.movieTitle)}</span>
          <span class="font-mono text-amber-400">${b.bookingId}</span>
        </div>
        <div class="flex justify-between text-zinc-400">
          <span>${b.showtime} &bull; Seats: <strong class="font-mono text-zinc-200">${b.seats}</strong></span>
          <span class="font-mono text-emerald-400">$${b.totalPaid.toFixed(2)}</span>
        </div>
        <div class="text-[11px] text-zinc-500 border-t border-zinc-800 pt-1">
          ${escapeHtml(b.customerName)} (${escapeHtml(b.customerEmail)}) &bull; ${b.bookedAt}
        </div>
      </div>`;
    }
    async submitBooking() {
        const error = byId('form-error');
        const button = byId('btn-confirm-booking');
        error.classList.add('hidden');
        button.disabled = true; // stops double clicks
        try {
            const booking = await request('/api/bookings', {
                showId: this.show?.id,
                seats: [...this.selected],
                customerName: byId('customer-name').value,
                customerEmail: byId('customer-email').value,
            });
            byId('booking-form').reset();
            byId('modal-ticket-body').innerHTML = this.ticketCard(booking);
            showModal('ticket-modal', true);
            await this.loadHall();
            await this.updateBadge();
        }
        catch (err) {
            error.textContent = err.message;
            error.classList.remove('hidden');
            button.disabled = false;
        }
    }
    async openHistory() {
        const bookings = await request('/api/bookings');
        byId('history-list').innerHTML = bookings.length
            ? bookings.map((b) => this.ticketCard(b)).join('')
            : '<p class="text-center py-10 text-zinc-400 text-sm">No tickets booked yet.</p>';
        showModal('history-modal', true);
    }
    bindEvents() {
        byId('film-tiles').addEventListener('click', (e) => {
            const tile = e.target.closest('[data-movie-id]');
            const movie = this.movies.find((m) => m.id === Number(tile?.dataset.movieId));
            if (movie)
                this.selectMovie(movie);
        });
        byId('btn-back').addEventListener('click', () => {
            this.showView(false);
            this.loadMovies(); // picks up any new films or times
        });
        byId('showtime-container').addEventListener('click', (e) => {
            const id = Number(e.target.dataset.showId);
            const show = this.movie?.shows.find((s) => s.id === id);
            if (!show)
                return;
            this.show = show;
            this.loadHall();
        });
        const toggleSeat = (e) => {
            const id = e.target.dataset.seatId;
            if (!id)
                return;
            if (!this.selected.delete(id))
                this.selected.add(id);
            this.render();
        };
        byId('seat-grid').addEventListener('click', toggleSeat);
        byId('selected-seats-list').addEventListener('click', toggleSeat);
        byId('booking-form').addEventListener('submit', (e) => {
            e.preventDefault();
            this.submitBooking();
        });
        byId('btn-close-modal').addEventListener('click', () => showModal('ticket-modal', false));
        byId('btn-done-modal').addEventListener('click', () => showModal('ticket-modal', false));
        byId('btn-my-tickets').addEventListener('click', () => this.openHistory());
        byId('btn-close-history').addEventListener('click', () => showModal('history-modal', false));
    }
}
window.addEventListener('DOMContentLoaded', () => {
    new FilmHallBookingApp();
});
