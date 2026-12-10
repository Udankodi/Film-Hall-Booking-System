"use strict";
// ==========================================
// 1. TypeScript Enums & Domain Interfaces
// ==========================================
var SeatTier;
(function (SeatTier) {
    SeatTier["STANDARD"] = "STANDARD";
    SeatTier["VIP"] = "VIP";
})(SeatTier || (SeatTier = {}));
var SeatStatus;
(function (SeatStatus) {
    SeatStatus["AVAILABLE"] = "AVAILABLE";
    SeatStatus["SELECTED"] = "SELECTED";
    SeatStatus["BOOKED"] = "BOOKED";
})(SeatStatus || (SeatStatus = {}));
// ==========================================
// 2. Constants & Initial Seed Data
// ==========================================
const BOOKING_FEE_PER_TICKET = 1.5;
const STANDARD_PRICE = 12;
const VIP_PRICE = 18;
const ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const SEATS_PER_ROW = 10;
const STORAGE_KEY_BOOKINGS = 'cinevault_bookings_v1';
const STORAGE_KEY_OCCUPIED = 'cinevault_occupied_v1';
const MOVIES = [
    {
        id: 'dune-2',
        title: 'Dune: Part Two',
        genre: 'Sci-Fi / Adventure',
        duration: '2h 46m',
        rating: 'PG-13',
        format: 'IMAX Laser',
        showtimes: ['02:30 PM', '06:15 PM', '09:45 PM'],
    },
    {
        id: 'interstellar',
        title: 'Interstellar (10th Anniversary)',
        genre: 'Sci-Fi / Drama',
        duration: '2h 49m',
        rating: 'PG-13',
        format: '70mm Film',
        showtimes: ['01:45 PM', '05:30 PM', '09:00 PM'],
    },
    {
        id: 'oppenheimer',
        title: 'Oppenheimer',
        genre: 'Biography / Thriller',
        duration: '3h 00m',
        rating: 'R',
        format: 'Dolby Atmos',
        showtimes: ['03:00 PM', '07:15 PM'],
    },
];
// ==========================================
// 3. Film Hall Booking Controller Class
// ==========================================
class FilmHallBookingApp {
    constructor() {
        this.selectedMovie = MOVIES[0];
        this.selectedShowtime = MOVIES[0].showtimes[1];
        this.seats = [];
        this.occupiedMap = {};
        this.bookings = [];
        // DOM References
        this.movieSelectEl = document.getElementById('movie-select');
        this.movieTitleEl = document.getElementById('selected-movie-title');
        this.movieMetaEl = document.getElementById('selected-movie-meta');
        this.showtimeContainerEl = document.getElementById('showtime-container');
        this.availableCounterEl = document.getElementById('available-seats-counter');
        this.seatGridEl = document.getElementById('seat-grid');
        this.selectedCountPillEl = document.getElementById('selected-count-pill');
        this.emptyStateEl = document.getElementById('selected-seats-empty');
        this.selectedListEl = document.getElementById('selected-seats-list');
        this.subtotalEl = document.getElementById('subtotal-amount');
        this.feeEl = document.getElementById('fee-amount');
        this.totalEl = document.getElementById('total-amount');
        this.bookingFormEl = document.getElementById('booking-form');
        this.customerNameInput = document.getElementById('customer-name');
        this.customerEmailInput = document.getElementById('customer-email');
        this.formErrorEl = document.getElementById('form-error');
        this.confirmBtnEl = document.getElementById('btn-confirm-booking');
        this.ticketModalEl = document.getElementById('ticket-modal');
        this.modalBodyEl = document.getElementById('modal-ticket-body');
        this.historyModalEl = document.getElementById('history-modal');
        this.historyListEl = document.getElementById('history-list');
        this.ticketBadgeEl = document.getElementById('ticket-count-badge');
        this.loadPersistedState();
        this.populateMovieDropdown();
        this.bindGlobalEvents();
        this.loadHallForCurrentShow();
    }
    getShowKey() {
        return `${this.selectedMovie.id}__${this.selectedShowtime}`;
    }
    loadPersistedState() {
        try {
            const savedOccupied = localStorage.getItem(STORAGE_KEY_OCCUPIED);
            const savedBookings = localStorage.getItem(STORAGE_KEY_BOOKINGS);
            if (savedOccupied) {
                this.occupiedMap = JSON.parse(savedOccupied);
            }
            else {
                // Seed realistic pre-booked seats for demo
                this.occupiedMap = {
                    'dune-2__06:15 PM': ['C4', 'C5', 'D5', 'D6', 'F4', 'F5'],
                    'dune-2__02:30 PM': ['B3', 'B4', 'E7'],
                    'interstellar__05:30 PM': ['D4', 'D5', 'D6', 'G5', 'G6'],
                };
                this.saveOccupiedMap();
            }
            if (savedBookings) {
                this.bookings = JSON.parse(savedBookings);
            }
        }
        catch {
            this.occupiedMap = {};
            this.bookings = [];
        }
        this.updateTicketBadge();
    }
    saveOccupiedMap() {
        localStorage.setItem(STORAGE_KEY_OCCUPIED, JSON.stringify(this.occupiedMap));
    }
    saveBookings() {
        localStorage.setItem(STORAGE_KEY_BOOKINGS, JSON.stringify(this.bookings));
        this.updateTicketBadge();
    }
    populateMovieDropdown() {
        this.movieSelectEl.innerHTML = MOVIES.map((m) => `<option value="${m.id}">${m.title}</option>`).join('');
        this.movieSelectEl.value = this.selectedMovie.id;
    }
    loadHallForCurrentShow() {
        const showKey = this.getShowKey();
        const bookedIds = new Set(this.occupiedMap[showKey] || []);
        this.seats = [];
        for (const row of ROWS) {
            const isVip = row === 'F' || row === 'G';
            for (let num = 1; num <= SEATS_PER_ROW; num++) {
                const id = `${row}${num}`;
                this.seats.push({
                    id,
                    row,
                    number: num,
                    tier: isVip ? SeatTier.VIP : SeatTier.STANDARD,
                    price: isVip ? VIP_PRICE : STANDARD_PRICE,
                    status: bookedIds.has(id) ? SeatStatus.BOOKED : SeatStatus.AVAILABLE,
                });
            }
        }
        this.renderMovieHeader();
        this.renderSeatGrid();
        this.renderSummary();
    }
    renderMovieHeader() {
        this.movieTitleEl.textContent = this.selectedMovie.title;
        this.movieMetaEl.textContent = `${this.selectedMovie.genre} • ${this.selectedMovie.duration} • ${this.selectedMovie.rating} • ${this.selectedMovie.format}`;
        this.showtimeContainerEl.innerHTML = this.selectedMovie.showtimes
            .map((time) => {
            const active = time === this.selectedShowtime;
            const classes = active
                ? 'bg-amber-500 text-black font-semibold border-amber-400 shadow-md shadow-amber-500/20'
                : 'bg-surface text-zinc-300 hover:text-white border-zinc-700 hover:border-zinc-500';
            return `<button type="button" data-showtime="${time}" class="showtime-btn text-xs px-3.5 py-1.5 rounded-lg border transition cursor-pointer">${time}</button>`;
        })
            .join('');
    }
    renderSeatGrid() {
        const availableCount = this.seats.filter((s) => s.status !== SeatStatus.BOOKED).length;
        this.availableCounterEl.textContent = String(availableCount);
        let html = '';
        for (const row of ROWS) {
            const rowSeats = this.seats.filter((s) => s.row === row);
            const isVipRow = row === 'F' || row === 'G';
            if (row === 'F') {
                html += `
          <div class="flex items-center gap-3 my-1.5">
            <div class="h-px flex-1 bg-violet-500/25"></div>
            <span class="text-[10px] uppercase tracking-widest text-violet-400 font-semibold">VIP Recliner Section</span>
            <div class="h-px flex-1 bg-violet-500/25"></div>
          </div>
        `;
            }
            html += `<div class="flex items-center justify-center gap-2">`;
            html += `<span class="w-5 text-xs font-mono font-bold ${isVipRow ? 'text-violet-400' : 'text-zinc-500'} text-right mr-1">${row}</span>`;
            rowSeats.forEach((seat, idx) => {
                // Center aisle after seat 5
                if (idx === 5) {
                    html += `<div class="w-6"></div>`;
                }
                const btnClasses = this.getSeatClasses(seat);
                const disabledAttr = seat.status === SeatStatus.BOOKED ? 'disabled' : '';
                html += `
          <button
            type="button"
            data-seat-id="${seat.id}"
            ${disabledAttr}
            title="Seat ${seat.id} (${seat.tier}) - $${seat.price}"
            class="seat-btn w-9 h-8 text-[11px] font-mono font-semibold flex items-center justify-center border ${btnClasses}"
          >
            ${seat.status === SeatStatus.BOOKED ? '×' : seat.number}
          </button>
        `;
            });
            html += `<span class="w-5 text-xs font-mono font-bold ${isVipRow ? 'text-violet-400' : 'text-zinc-500'} text-left ml-1">${row}</span>`;
            html += `</div>`;
        }
        this.seatGridEl.innerHTML = html;
    }
    getSeatClasses(seat) {
        if (seat.status === SeatStatus.BOOKED) {
            return 'bg-zinc-900/90 border-zinc-800 text-zinc-600 cursor-not-allowed opacity-50';
        }
        if (seat.status === SeatStatus.SELECTED) {
            return 'bg-amber-400 border-amber-300 text-black font-bold shadow-md shadow-amber-400/40 cursor-pointer';
        }
        if (seat.tier === SeatTier.VIP) {
            return 'bg-violet-950/70 border-violet-500/60 text-violet-200 hover:bg-violet-900/90 cursor-pointer';
        }
        return 'bg-zinc-800/90 border-zinc-700 text-zinc-300 hover:bg-zinc-700 cursor-pointer';
    }
    toggleSeatSelection(seatId) {
        const seat = this.seats.find((s) => s.id === seatId);
        if (!seat || seat.status === SeatStatus.BOOKED)
            return;
        seat.status =
            seat.status === SeatStatus.SELECTED ? SeatStatus.AVAILABLE : SeatStatus.SELECTED;
        this.renderSeatGrid();
        this.renderSummary();
    }
    renderSummary() {
        const selectedSeats = this.seats.filter((s) => s.status === SeatStatus.SELECTED);
        const count = selectedSeats.length;
        this.selectedCountPillEl.textContent = `${count} ${count === 1 ? 'Seat' : 'Seats'}`;
        if (count === 0) {
            this.emptyStateEl.classList.remove('hidden');
            this.selectedListEl.classList.add('hidden');
            this.selectedListEl.innerHTML = '';
            this.confirmBtnEl.disabled = true;
        }
        else {
            this.emptyStateEl.classList.add('hidden');
            this.selectedListEl.classList.remove('hidden');
            this.selectedListEl.classList.add('flex');
            this.confirmBtnEl.disabled = false;
            this.selectedListEl.innerHTML = selectedSeats
                .map((seat) => `
          <div class="flex items-center justify-between bg-surface border border-zinc-800 rounded-lg px-3 py-2 text-xs">
            <div class="flex items-center gap-2.5">
              <span class="font-mono font-bold px-2 py-0.5 rounded ${seat.tier === SeatTier.VIP
                ? 'bg-violet-500/20 text-violet-300 border border-violet-500/40'
                : 'bg-zinc-800 text-amber-400'}">${seat.id}</span>
              <span class="text-zinc-300">${seat.tier === SeatTier.VIP ? 'VIP Recliner' : 'Standard Seat'}</span>
            </div>
            <div class="flex items-center gap-3">
              <span class="font-mono font-semibold text-white">$${seat.price.toFixed(2)}</span>
              <button type="button" data-remove-seat="${seat.id}" class="text-zinc-500 hover:text-rose-400 font-bold text-sm leading-none cursor-pointer" title="Remove seat">&times;</button>
            </div>
          </div>
        `)
                .join('');
        }
        const subtotal = selectedSeats.reduce((sum, s) => sum + s.price, 0);
        const fees = count * BOOKING_FEE_PER_TICKET;
        const total = subtotal + fees;
        this.subtotalEl.textContent = `$${subtotal.toFixed(2)}`;
        this.feeEl.textContent = `$${fees.toFixed(2)}`;
        this.totalEl.textContent = `$${total.toFixed(2)}`;
    }
    handleBookingSubmit(e) {
        e.preventDefault();
        this.formErrorEl.classList.add('hidden');
        const selectedSeats = this.seats.filter((s) => s.status === SeatStatus.SELECTED);
        if (selectedSeats.length === 0) {
            this.showFormError('Please select at least one seat.');
            return;
        }
        const name = this.customerNameInput.value.trim();
        const email = this.customerEmailInput.value.trim();
        if (name.length < 2) {
            this.showFormError('Please enter your full name.');
            return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            this.showFormError('Please enter a valid email address.');
            return;
        }
        const subtotal = selectedSeats.reduce((sum, s) => sum + s.price, 0);
        const totalPaid = subtotal + selectedSeats.length * BOOKING_FEE_PER_TICKET;
        const record = {
            bookingId: 'CV-' + Math.random().toString(36).substring(2, 8).toUpperCase(),
            movieTitle: this.selectedMovie.title,
            showtime: this.selectedShowtime,
            seats: selectedSeats.map((s) => ({ id: s.id, tier: s.tier, price: s.price })),
            customerName: name,
            customerEmail: email,
            totalPaid,
            bookedAt: new Date().toLocaleString(),
        };
        // Persist occupied seats
        const showKey = this.getShowKey();
        const existing = new Set(this.occupiedMap[showKey] || []);
        selectedSeats.forEach((s) => {
            existing.add(s.id);
            s.status = SeatStatus.BOOKED;
        });
        this.occupiedMap[showKey] = Array.from(existing);
        this.saveOccupiedMap();
        // Persist booking record
        this.bookings.unshift(record);
        this.saveBookings();
        // Reset form and refresh UI
        this.bookingFormEl.reset();
        this.renderSeatGrid();
        this.renderSummary();
        this.openReceiptModal(record);
    }
    showFormError(msg) {
        this.formErrorEl.textContent = msg;
        this.formErrorEl.classList.remove('hidden');
    }
    openReceiptModal(record) {
        const seatListStr = record.seats.map((s) => s.id).join(', ');
        this.modalBodyEl.innerHTML = `
      <div class="bg-surface border border-zinc-800 rounded-xl p-4 space-y-3">
        <div class="flex justify-between items-start">
          <div>
            <span class="text-[11px] uppercase tracking-wider text-zinc-400">Feature Film</span>
            <h4 class="text-base font-bold text-white">${record.movieTitle}</h4>
          </div>
          <span class="font-mono text-xs bg-amber-500/15 text-amber-400 border border-amber-500/30 px-2.5 py-1 rounded-md">${record.bookingId}</span>
        </div>

        <div class="grid grid-cols-2 gap-3 pt-2 border-t border-zinc-800 text-xs">
          <div>
            <span class="text-zinc-500 block">Showtime</span>
            <span class="text-zinc-200 font-semibold">${record.showtime}</span>
          </div>
          <div>
            <span class="text-zinc-500 block">Seats (${record.seats.length})</span>
            <span class="text-amber-400 font-mono font-bold">${seatListStr}</span>
          </div>
          <div>
            <span class="text-zinc-500 block">Guest</span>
            <span class="text-zinc-200 font-medium">${record.customerName}</span>
          </div>
          <div>
            <span class="text-zinc-500 block">Total Paid</span>
            <span class="text-emerald-400 font-mono font-bold">$${record.totalPaid.toFixed(2)}</span>
          </div>
        </div>
      </div>

      <div class="flex items-center justify-between bg-zinc-900/80 border border-dashed border-zinc-700 rounded-xl p-3.5">
        <div class="text-xs text-zinc-400">
          <p class="text-zinc-200 font-medium">Scan at Auditorium 01</p>
          <p class="mt-0.5">Sent to ${record.customerEmail}</p>
        </div>
        <!-- Decorative SVG Barcode/QR -->
        <svg class="w-12 h-12 text-white shrink-0" viewBox="0 0 36 36" fill="currentColor">
          <path d="M2 2h10v10H2V2zm2 2v6h6V4H4zm2 2h2v2H6V6zm18-4h10v10H24V2zm2 2v6h6V4h-6zm2 2h2v2h-2V6zM2 24h10v10H2V24zm2 2v6h6v-6H4zm2 2h2v2H6v-2zm10-24h2v6h-2V4zm4 2h2v4h-2V6zm-6 8h4v2h-4v-2zm6 0h4v4h-4v-4zm6 2h6v2h-6v-2zM14 20h2v6h-2v-6zm4 2h4v2h-4v-2zm6 0h2v6h-2v-6zm4 2h6v2h-6v-2zm-10 4h4v6h-4v-6zm6 2h4v4h-4v-4z"/>
        </svg>
      </div>
    `;
        this.ticketModalEl.classList.remove('hidden');
        this.ticketModalEl.classList.add('flex');
    }
    openHistoryModal() {
        if (this.bookings.length === 0) {
            this.historyListEl.innerHTML = `
        <div class="text-center py-10 text-zinc-400 text-sm">
          No tickets booked yet. Select seats to create your first booking!
        </div>
      `;
        }
        else {
            this.historyListEl.innerHTML = this.bookings
                .map((b) => `
          <div class="bg-surface border border-zinc-800 rounded-xl p-4 space-y-2">
            <div class="flex items-center justify-between">
              <span class="font-bold text-white text-sm">${b.movieTitle}</span>
              <span class="font-mono text-xs text-amber-400">${b.bookingId}</span>
            </div>
            <div class="flex flex-wrap justify-between text-xs text-zinc-400 gap-2">
              <span>${b.showtime} &bull; Seats: <strong class="text-zinc-200 font-mono">${b.seats.map((s) => s.id).join(', ')}</strong></span>
              <span class="font-mono text-emerald-400 font-semibold">$${b.totalPaid.toFixed(2)}</span>
            </div>
            <div class="text-[11px] text-zinc-500 pt-1 border-t border-zinc-800/80 flex justify-between">
              <span>${b.customerName} (${b.customerEmail})</span>
              <span>${b.bookedAt}</span>
            </div>
          </div>
        `)
                .join('');
        }
        this.historyModalEl.classList.remove('hidden');
        this.historyModalEl.classList.add('flex');
    }
    updateTicketBadge() {
        this.ticketBadgeEl.textContent = String(this.bookings.length);
    }
    bindGlobalEvents() {
        // Movie Switcher
        this.movieSelectEl.addEventListener('change', () => {
            const found = MOVIES.find((m) => m.id === this.movieSelectEl.value);
            if (found) {
                this.selectedMovie = found;
                this.selectedShowtime = found.showtimes[0];
                this.loadHallForCurrentShow();
            }
        });
        // Showtime Buttons (Event Delegation)
        this.showtimeContainerEl.addEventListener('click', (e) => {
            const target = e.target.closest('.showtime-btn');
            if (!target)
                return;
            const time = target.dataset.showtime;
            if (time && time !== this.selectedShowtime) {
                this.selectedShowtime = time;
                this.loadHallForCurrentShow();
            }
        });
        // Seat Grid Clicks (Event Delegation)
        this.seatGridEl.addEventListener('click', (e) => {
            const target = e.target.closest('.seat-btn');
            if (!target || !target.dataset.seatId)
                return;
            this.toggleSeatSelection(target.dataset.seatId);
        });
        // Remove Seat from Summary List
        this.selectedListEl.addEventListener('click', (e) => {
            const target = e.target.closest('[data-remove-seat]');
            if (!target || !target.dataset.removeSeat)
                return;
            this.toggleSeatSelection(target.dataset.removeSeat);
        });
        // Form Submit
        this.bookingFormEl.addEventListener('submit', (e) => this.handleBookingSubmit(e));
        // Close Receipt Modal
        const closeReceipt = () => {
            this.ticketModalEl.classList.add('hidden');
            this.ticketModalEl.classList.remove('flex');
        };
        document.getElementById('btn-close-modal')?.addEventListener('click', closeReceipt);
        document.getElementById('btn-done-modal')?.addEventListener('click', closeReceipt);
        // My Tickets Modal
        document.getElementById('btn-my-tickets')?.addEventListener('click', () => this.openHistoryModal());
        document.getElementById('btn-close-history')?.addEventListener('click', () => {
            this.historyModalEl.classList.add('hidden');
            this.historyModalEl.classList.remove('flex');
        });
        // Reset Demo Data
        document.getElementById('btn-reset-hall')?.addEventListener('click', () => {
            localStorage.removeItem(STORAGE_KEY_OCCUPIED);
            localStorage.removeItem(STORAGE_KEY_BOOKINGS);
            this.occupiedMap = {};
            this.bookings = [];
            this.loadPersistedState();
            this.loadHallForCurrentShow();
        });
    }
}
// Initialize Application on DOM Ready
window.addEventListener('DOMContentLoaded', () => {
    new FilmHallBookingApp();
});
