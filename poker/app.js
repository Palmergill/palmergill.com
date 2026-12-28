// Poker Game Frontend - Oval Table Design
// API_BASE is the API origin, shared across all static apps. See
// /shared/api-base.js for the source of truth and how to override it.
const API_BASE = (typeof window !== 'undefined' && typeof window.API_ORIGIN === 'string')
    ? window.API_ORIGIN
    : '';

const APIRequest = {
    REQUEST_TIMEOUT_MS: 12000,

    getHeaders(contentType = 'application/json') {
        return { 'Content-Type': contentType };
    },

    async fetch(url, options = {}) {
        const method = (options.method || 'GET').toUpperCase();
        const stateChangingMethods = ['POST', 'PUT', 'PATCH', 'DELETE'];
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.REQUEST_TIMEOUT_MS);

        if (stateChangingMethods.includes(method)) {
            options.headers = {
                ...this.getHeaders(),
                ...(options.headers || {})
            };
        }

        try {
            return await fetch(url, {
                ...options,
                signal: options.signal || controller.signal
            });
        } finally {
            clearTimeout(timeoutId);
        }
    }
};

// Touch gestures on the table: swipe left to fold, right to check, double tap
// to check or call. Only touches that start on the table count: the dock holds
// the buttons and the raise slider, where a quick drag or two quick taps mean
// something else entirely.
const GestureManager = {
    touchStartX: 0,
    touchStartY: 0,
    touchStartTime: 0,
    lastTapTime: 0,
    minSwipeDistance: 50,
    maxSwipeTime: 300,
    doubleTapDelay: 300,

    init() {
        const table = document.querySelector('.table-stage');
        if (!table) return;
        table.addEventListener('touchstart', (e) => this.handleTouchStart(e), { passive: true });
        table.addEventListener('touchend', (e) => this.handleTouchEnd(e), { passive: true });
    },

    handleTouchStart(e) {
        // A second finger or a touch on a HUD button is not a gesture.
        this.touchStartTime = e.touches.length > 1 || e.target.closest('button') ? 0 : Date.now();
        this.touchStartX = e.changedTouches[0].screenX;
        this.touchStartY = e.changedTouches[0].screenY;
    },

    handleTouchEnd(e) {
        if (!this.touchStartTime || !canAct() || isRaiseOpen()) return;

        const now = Date.now();
        const deltaX = e.changedTouches[0].screenX - this.touchStartX;
        const deltaY = e.changedTouches[0].screenY - this.touchStartY;
        const quick = now - this.touchStartTime < this.maxSwipeTime;

        if (Math.abs(deltaX) < 10 && Math.abs(deltaY) < 10) {
            if (now - this.lastTapTime < this.doubleTapDelay) {
                this.lastTapTime = 0;
                this.act(amountToCall() > 0 ? 'call' : 'check');
            } else {
                this.lastTapTime = now;
            }
            return;
        }
        this.lastTapTime = 0;

        if (!quick || Math.abs(deltaX) < this.minSwipeDistance || Math.abs(deltaX) < Math.abs(deltaY)) return;
        if (deltaX < 0) {
            this.act('fold');
        } else if (amountToCall() === 0) {
            this.act('check');
        } else {
            this.showGestureFeedback('Check not available', true);
        }
    },

    act(action) {
        this.showGestureFeedback(action.charAt(0).toUpperCase() + action.slice(1));
        playerAction(action);
    },

    showGestureFeedback(text, isWarning = false) {
        const feedback = document.createElement('div');
        feedback.className = `gesture-feedback ${isWarning ? 'warning' : ''}`;
        feedback.textContent = text;
        document.body.appendChild(feedback);

        requestAnimationFrame(() => {
            feedback.classList.add('show');
        });
        setTimeout(() => {
            feedback.classList.remove('show');
            setTimeout(() => feedback.remove(), 300);
        }, 1000);
    }
};

// Player Statistics Manager
const StatsManager = {
    stats: {
        handsPlayed: 0,
        handsWon: 0,
        biggestPotWon: 0,
        totalProfit: 0,
        totalLoss: 0,
        bestHand: null,
        sessionStart: null
    },
    HAND_HISTORY_KEY: 'poker-hand-history',
    HAND_HISTORY_MAX: 20,
    history: [],

    loadHistory() {
        try {
            const raw = localStorage.getItem(this.HAND_HISTORY_KEY);
            if (!raw) { this.history = []; return; }
            const parsed = JSON.parse(raw);
            this.history = Array.isArray(parsed) ? parsed.slice(0, this.HAND_HISTORY_MAX) : [];
        } catch { this.history = []; }
    },

    saveHistory() {
        try {
            localStorage.setItem(
                this.HAND_HISTORY_KEY,
                JSON.stringify(this.history.slice(0, this.HAND_HISTORY_MAX))
            );
        } catch {}
    },

    recordHand({ result, amount, handName, holeCards, board }) {
        const entry = {
            ts: Date.now(),
            result, // 'win' | 'loss' | 'chop'
            amount: Number(amount) || 0,
            handName: handName || null,
            holeCards: Array.isArray(holeCards) ? holeCards.slice(0, 2) : null,
            board: Array.isArray(board) ? board.slice(0, 5) : null
        };
        this.history.unshift(entry);
        if (this.history.length > this.HAND_HISTORY_MAX) {
            this.history.length = this.HAND_HISTORY_MAX;
        }
        this.saveHistory();
    },

    clearHistory() {
        this.history = [];
        this.saveHistory();
    },

    init() {
        // Load saved stats from localStorage
        const saved = localStorage.getItem('poker-stats');
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                this.stats = { ...this.stats, ...parsed };
            } catch {
                console.log('[Stats] Failed to load saved stats');
            }
        }
        this.stats.sessionStart = new Date().toISOString();
        this.loadHistory();
    },

    save() {
        localStorage.setItem('poker-stats', JSON.stringify(this.stats));
    },

    recordHandPlayed() {
        this.stats.handsPlayed++;
        this.save();
    },

    // `net` is what the hand was worth after the player's own chips, `pot` what
    // they pulled in.
    recordHandWin(pot, net, handName) {
        this.stats.handsWon++;
        this.stats.totalProfit += net;
        if (pot > this.stats.biggestPotWon) {
            this.stats.biggestPotWon = pot;
        }
        // Track best hand (simple hierarchy)
        const handRankings = [
            'High Card', 'Pair', 'Two Pair', 'Three of a Kind', 'Straight',
            'Flush', 'Full House', 'Four of a Kind', 'Straight Flush', 'Royal Flush'
        ];
        if (handName) {
            for (let i = handRankings.length - 1; i >= 0; i--) {
                if (handName.includes(handRankings[i]) || 
                    (handRankings[i] === 'Pair' && handName.includes('Pair')) ||
                    (handRankings[i] === 'High Card' && handName.includes('High'))) {
                    if (!this.stats.bestHand || i > handRankings.indexOf(this.stats.bestHand)) {
                        this.stats.bestHand = handRankings[i];
                    }
                    break;
                }
            }
        }
        this.save();
    },

    recordHandLoss(amount) {
        this.stats.totalLoss += amount;
        this.save();
    },

    getWinRate() {
        if (this.stats.handsPlayed === 0) return 0;
        return ((this.stats.handsWon / this.stats.handsPlayed) * 100).toFixed(1);
    },

    getNetProfit() {
        return this.stats.totalProfit - this.stats.totalLoss;
    },

    reset() {
        this.stats = {
            handsPlayed: 0,
            handsWon: 0,
            biggestPotWon: 0,
            totalProfit: 0,
            totalLoss: 0,
            bestHand: null,
            sessionStart: new Date().toISOString()
        };
        this.save();
    },

    getFormattedStats() {
        // Coerce all numeric fields. Stats round-trip through localStorage, and a
        // tampered store could otherwise inject HTML strings into the templates
        // below (which write via innerHTML).
        const toInt = (v) => {
            const n = Number(v);
            return Number.isFinite(n) ? Math.trunc(n) : 0;
        };
        return {
            handsPlayed: toInt(this.stats.handsPlayed),
            handsWon: toInt(this.stats.handsWon),
            winRate: this.getWinRate(),
            biggestPotWon: toInt(this.stats.biggestPotWon),
            netProfit: toInt(this.getNetProfit()),
            bestHand: this.stats.bestHand || 'None yet'
        };
    }
};

// Sound Manager - Web Audio API for game sounds
const SoundManager = {
    audioContext: null,
    enabled: true,
    STORAGE_KEY: 'poker-sound',

    init() {
        try {
            this.enabled = localStorage.getItem(this.STORAGE_KEY) !== 'off';
        } catch { /* storage blocked: sound stays on */ }

        // Initialize on first user interaction to comply with browser autoplay policies
        const initAudio = () => {
            if (!this.audioContext) {
                this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
            }
            if (this.audioContext.state === 'suspended') {
                this.audioContext.resume();
            }
        };
        document.addEventListener('click', initAudio, { once: true });
        document.addEventListener('touchstart', initAudio, { once: true });
    },

    // Play card deal sound - quick noise burst with filter
    playCardDeal() {
        if (!this.enabled || !this.audioContext) return;
        try {
            const osc = this.audioContext.createOscillator();
            const gainNode = this.audioContext.createGain();
            const filter = this.audioContext.createBiquadFilter();

            osc.type = 'sine';
            osc.frequency.setValueAtTime(800, this.audioContext.currentTime);
            osc.frequency.exponentialRampToValueAtTime(400, this.audioContext.currentTime + 0.05);

            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(2000, this.audioContext.currentTime);

            gainNode.gain.setValueAtTime(0.1, this.audioContext.currentTime);
            gainNode.gain.exponentialRampToValueAtTime(0.01, this.audioContext.currentTime + 0.05);

            osc.connect(filter);
            filter.connect(gainNode);
            gainNode.connect(this.audioContext.destination);

            osc.start(this.audioContext.currentTime);
            osc.stop(this.audioContext.currentTime + 0.05);
        } catch (e) {
            console.log('[Sound] Card deal sound failed:', e.message);
        }
    },

    // Play chip sound - short high tick
    playChip() {
        if (!this.enabled || !this.audioContext) return;
        try {
            const osc = this.audioContext.createOscillator();
            const gainNode = this.audioContext.createGain();

            osc.type = 'triangle';
            osc.frequency.setValueAtTime(1200, this.audioContext.currentTime);
            osc.frequency.exponentialRampToValueAtTime(600, this.audioContext.currentTime + 0.08);

            gainNode.gain.setValueAtTime(0.08, this.audioContext.currentTime);
            gainNode.gain.exponentialRampToValueAtTime(0.01, this.audioContext.currentTime + 0.08);

            osc.connect(gainNode);
            gainNode.connect(this.audioContext.destination);

            osc.start(this.audioContext.currentTime);
            osc.stop(this.audioContext.currentTime + 0.08);
        } catch (e) {
            console.log('[Sound] Chip sound failed:', e.message);
        }
    },

    // Play win sound - ascending arpeggio
    playWin() {
        if (!this.enabled || !this.audioContext) return;
        try {
            const notes = [523.25, 659.25, 783.99, 1046.50]; // C major arpeggio
            notes.forEach((freq, i) => {
                const osc = this.audioContext.createOscillator();
                const gainNode = this.audioContext.createGain();

                osc.type = 'sine';
                osc.frequency.setValueAtTime(freq, this.audioContext.currentTime + i * 0.08);

                gainNode.gain.setValueAtTime(0, this.audioContext.currentTime + i * 0.08);
                gainNode.gain.linearRampToValueAtTime(0.15, this.audioContext.currentTime + i * 0.08 + 0.02);
                gainNode.gain.exponentialRampToValueAtTime(0.01, this.audioContext.currentTime + i * 0.08 + 0.25);

                osc.connect(gainNode);
                gainNode.connect(this.audioContext.destination);

                osc.start(this.audioContext.currentTime + i * 0.08);
                osc.stop(this.audioContext.currentTime + i * 0.08 + 0.25);
            });
        } catch (e) {
            console.log('[Sound] Win sound failed:', e.message);
        }
    },

    // Play loss sound - descending tone
    playLoss() {
        if (!this.enabled || !this.audioContext) return;
        try {
            const osc = this.audioContext.createOscillator();
            const gainNode = this.audioContext.createGain();

            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(300, this.audioContext.currentTime);
            osc.frequency.exponentialRampToValueAtTime(150, this.audioContext.currentTime + 0.3);

            gainNode.gain.setValueAtTime(0.1, this.audioContext.currentTime);
            gainNode.gain.exponentialRampToValueAtTime(0.01, this.audioContext.currentTime + 0.3);

            osc.connect(gainNode);
            gainNode.connect(this.audioContext.destination);

            osc.start(this.audioContext.currentTime);
            osc.stop(this.audioContext.currentTime + 0.3);
        } catch (e) {
            console.log('[Sound] Loss sound failed:', e.message);
        }
    },

    toggle() {
        this.enabled = !this.enabled;
        try {
            localStorage.setItem(this.STORAGE_KEY, this.enabled ? 'on' : 'off');
        } catch { /* storage blocked: the choice lasts until reload */ }
        return this.enabled;
    }
};

// Error Boundary - Global error handling
const ErrorBoundary = {
    container: null,

    init() {
        // Create error container
        this.container = document.createElement('div');
        this.container.id = 'error-boundary';
        this.container.style.cssText = `
            position: fixed;
            top: 20px;
            left: 50%;
            transform: translateX(-50%);
            max-width: 90%;
            z-index: 10000;
            display: flex;
            flex-direction: column;
            gap: 8px;
            pointer-events: none;
        `;
        document.body.appendChild(this.container);

        // Global error handler
        window.addEventListener('error', (e) => {
            console.error('Global error:', e.error);
            this.show('An unexpected error occurred. Please refresh the page if the game is not working.', 'error');
        });

        // Unhandled promise rejection handler
        window.addEventListener('unhandledrejection', (e) => {
            console.error('Unhandled promise rejection:', e.reason);
            this.show('Network or server error. Please check your connection and try again.', 'error');
        });
    },

    show(message, type = 'error') {
        const toast = document.createElement('div');
        toast.setAttribute('role', 'alert');
        const colors = {
            error: '#ef4444',
            warning: '#f59e0b',
            info: '#3b82f6'
        };

        toast.style.cssText = `
            background: ${colors[type] || colors.error};
            color: white;
            padding: 12px 20px;
            border-radius: 8px;
            font-size: 14px;
            font-weight: 500;
            box-shadow: 0 4px 12px rgba(0,0,0,0.3);
            animation: slideInDown 0.3s ease-out;
            pointer-events: auto;
            max-width: 400px;
            text-align: center;
        `;
        toast.textContent = message;

        // Add close button
        const closeBtn = document.createElement('button');
        closeBtn.textContent = '×';
        closeBtn.setAttribute('aria-label', 'Dismiss');
        closeBtn.style.cssText = `
            background: none;
            border: none;
            color: white;
            font-size: 20px;
            cursor: pointer;
            margin-left: 12px;
            padding: 0 4px;
            float: right;
        `;
        closeBtn.onclick = () => toast.remove();
        toast.appendChild(closeBtn);

        this.container.appendChild(toast);

        // Auto-remove after 8 seconds
        setTimeout(() => {
            toast.style.animation = 'fadeOutUp 0.3s ease-out';
            setTimeout(() => toast.remove(), 300);
        }, 8000);
    },

    // Wrap async functions with error handling
    async wrap(asyncFn, errorMessage = 'Something went wrong') {
        try {
            return await asyncFn();
        } catch (error) {
            console.error(errorMessage, error);
            this.show(`${errorMessage}: ${error.message || 'Unknown error'}`, 'error');
            throw error;
        }
    }
};

// Add animation styles for error boundary
const errorStyles = document.createElement('style');
errorStyles.textContent = `
    @keyframes slideInDown {
        from { opacity: 0; transform: translateY(-20px); }
        to { opacity: 1; transform: translateY(0); }
    }
    @keyframes fadeOutUp {
        from { opacity: 1; transform: translateY(0); }
        to { opacity: 0; transform: translateY(-20px); }
    }
`;
document.head.appendChild(errorStyles);

let gameState = null;
let playerId = null;
let playerToken = null;
let gameId = null;
let isMyTurn = false;
let raiseAmount = 0;
let pollIntervalId = null;
let pollInFlight = false;
let isRequestPending = false; // Lock to prevent race conditions
const AI_POLL_INTERVAL_MS = 1800;
const PHASES = {
    waiting: { label: 'Waiting' },
    preflop: { label: 'Preflop' },
    flop: { label: 'Flop' },
    turn: { label: 'Turn' },
    river: { label: 'River' },
    showdown: { label: 'Showdown' }
};

const CLOCKWISE_OPPONENT_SEATS = {
    1: ['seat-1'],
    2: ['seat-2', 'seat-3'],
    3: ['seat-2', 'seat-1', 'seat-3'],
    4: ['seat-4', 'seat-2', 'seat-3', 'seat-5'],
    5: ['seat-4', 'seat-2', 'seat-1', 'seat-3', 'seat-5']
};

// Reads and actions overlap, so a slow poll can land after the action that made
// it out of date. Every request takes a ticket before it is sent, and a
// response older than the one on screen is dropped.
let lastTicket = 0;
let appliedTicket = 0;
function takeTicket() {
    lastTicket += 1;
    return lastTicket;
}

// Single way in for a server state: update the table and, once the hand is
// over, the result.
function applyGameState(newState, ticket) {
    if (ticket < appliedTicket) return false;
    appliedTicket = ticket;
    gameState = newState;
    updateGameDisplay();
    if (gameState.phase === 'showdown') {
        showHandResult();
        // Someone else can deal the next hand at a multiplayer table, so keep
        // listening there.
        if (gameState.game_type !== 'multiplayer') stopPolling();
    }
    return true;
}

function getMyPlayer() {
    return gameState?.players?.find(p => p.id === playerId) || null;
}

function amountToCall() {
    return Math.max(0, (gameState?.current_bet || 0) - (getMyPlayer()?.bet || 0));
}

function canAct() {
    return Boolean(gameState) && isMyTurn && !isRequestPending;
}

function isRaiseOpen() {
    return !elements.raiseContainer.classList.contains('hidden');
}

// ── The seat, kept for this tab so a reload comes back to the same table ──
const SEAT_KEY = 'poker-seat';

function takeSeat(data, name) {
    gameId = data.game_id;
    playerId = data.player_id;
    playerToken = data.player_token;
    elements.yourName.textContent = name;
    try {
        sessionStorage.setItem(SEAT_KEY, JSON.stringify({ gameId, playerId, playerToken, name }));
    } catch { /* storage blocked: the seat lasts until reload */ }
}

function forgetSeat() {
    gameId = null;
    playerId = null;
    playerToken = null;
    gameState = null;
    isMyTurn = false;
    appliedTicket = takeTicket(); // Anything still in flight belongs to the old table.
    try {
        sessionStorage.removeItem(SEAT_KEY);
    } catch { /* nothing stored */ }
}

async function resumeSeat() {
    let seat = null;
    try {
        seat = JSON.parse(sessionStorage.getItem(SEAT_KEY));
    } catch { /* unreadable: start fresh */ }
    if (!seat?.gameId || !seat.playerId || !seat.playerToken) return;

    gameId = seat.gameId;
    playerId = seat.playerId;
    playerToken = seat.playerToken;
    elements.yourName.textContent = seat.name || '';
    showLoading('Loading…');
    try {
        const ticket = takeTicket();
        const response = await APIRequest.fetch(gameRequestUrl(`/games/${gameId}`, { process_ai: 'false' }), { headers: playerAuthHeaders() });
        if (!response.ok) {
            forgetSeat(); // The table has closed.
            return;
        }
        const state = await response.json();
        // A finished hand was recorded before the reload.
        if (state.phase === 'showdown') resultShownFor = `${gameId}:${state.hand_number}`;
        enterTable(state, ticket);
    } catch (error) {
        // Offline or timed out: the seat is still ours, so another reload can try.
        console.log('[Seat] Could not return to the table:', error.message);
    } finally {
        hideLoading();
    }
}

// Lobby or table, whichever the game is at.
function enterTable(state, ticket) {
    if (state.phase === 'waiting') {
        showLobby(state);
        return;
    }
    switchScreen('game');
    startPolling(state.game_type);
    applyGameState(state, ticket);
}

function leaveTable() {
    stopPolling();
    stopLobbyPolling();
    stopTurnTimer();
    hideRaiseControls();
    hideHandResult();
    forgetSeat();
    window.pokerCasinoHeader?.setChips(0);
    switchScreen('start');
}

let turnStartTime = null;
let turnTimerId = null;
const TURN_TIME_LIMIT = 30000; // 30 seconds per turn
let hasVibratedThisTurn = false; // Track if we've vibrated for current turn
let seenCards = new Set(); // Track cards we've already animated
let renderedHand = null; // Hand on screen, to spot a fresh deal
let staleAIAction = null; // Bot action left over from the hand before
let resultShownFor = null; // Hand whose result has been recorded and announced
let dismissedShowdownHand = null;

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function gameRequestUrl(path, params = {}) {
    const query = new URLSearchParams({
        ...params,
        player_id: playerId
    });
    return `${API_BASE}/api/poker${path}?${query.toString()}`;
}

function playerAuthHeaders(headers = {}) {
    return playerToken
        ? { 'X-Player-Token': playerToken, ...headers }
        : { ...headers };
}

function calculateRaiseSizeForRequest(totalCommitment, currentBet, playerBet) {
    const toCall = Math.max(0, (Number(currentBet) || 0) - (Number(playerBet) || 0));
    return Math.max(0, (Number(totalCommitment) || 0) - toCall);
}

if (typeof window !== 'undefined') {
    window.PokerRaiseMath = { calculateRaiseSizeForRequest };
}

// DOM Elements
const screens = {
    start: document.getElementById('start-screen'),
    game: document.getElementById('game-screen'),
    join: document.getElementById('join-screen'),
    lobby: document.getElementById('lobby-screen')
};

const elements = {
    playerName: document.getElementById('player-name'),
    startBtn: document.getElementById('start-btn'),
    handNumber: document.getElementById('hand-number'),
    phase: document.getElementById('phase'),
    hudBlinds: document.getElementById('hud-blinds'),
    potAmount: document.getElementById('pot-amount'),
    opponentsRow: document.getElementById('opponents-row'),
    communityCards: document.getElementById('community-cards'),
    yourCards: document.getElementById('your-cards'),
    handStrength: document.getElementById('hand-strength'),
    aiActionIndicator: document.getElementById('ai-action-indicator'),
    yourName: document.getElementById('your-name'),
    yourPositionChip: document.getElementById('your-position-chip'),
    yourChips: document.getElementById('your-chips'),
    yourBet: document.getElementById('your-bet'),
    actionButtons: document.getElementById('action-buttons'),
    btnFold: document.getElementById('btn-fold'),
    btnCall: document.getElementById('btn-call'),
    btnRaise: document.getElementById('btn-raise'),
    raiseContainer: document.getElementById('raise-container'),
    raiseSlider: document.getElementById('raise-slider'),
    raiseDisplay: document.getElementById('raise-display'),
    sliderMin: document.getElementById('slider-min'),
    sliderMax: document.getElementById('slider-max'),
    btnMin: document.getElementById('btn-min'),
    btnPot: document.getElementById('btn-pot'),
    btnAllIn: document.getElementById('btn-allin'),
    btnCancel: document.getElementById('btn-cancel'),
    btnConfirmRaise: document.getElementById('btn-confirm-raise'),
    showdownPanel: document.getElementById('showdown-panel'),
    showdownTitle: document.getElementById('showdown-title'),
    showdownDetails: document.getElementById('showdown-details'),
    btnDismissShowdown: document.getElementById('btn-dismiss-showdown'),
    btnNextHand: document.getElementById('btn-next-hand'),
    decisionTimer: document.getElementById('decision-timer'),
    timerText: document.getElementById('timer-text'),
    timerFill: document.getElementById('timer-fill'),
    loadingOverlay: document.getElementById('loading-overlay'),
    gameScreen: document.getElementById('game-screen'),
    statsBtn: document.getElementById('stats-btn'),
    statsModal: document.getElementById('stats-modal'),
    statsContent: document.getElementById('stats-content'),
    btnCloseStats: document.getElementById('btn-close-stats'),
    btnResetStats: document.getElementById('btn-reset-stats')
};

// Chip amounts read as numbers, not as stacks of decorative discs: at a glance
// a player wants the count, and the thousands separator is what makes it
// scannable.
function formatChips(amount) {
    const n = Number(amount) || 0;
    return n.toLocaleString('en-US');
}

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    // Initialize error boundary, sound manager, and stats
    ErrorBoundary.init();
    SoundManager.init();
    StatsManager.init();

    GestureManager.init();

    // Cleanup on page unload
    window.addEventListener('beforeunload', stopPolling);
    window.addEventListener('pagehide', stopPolling);
    
    // Pause polling when tab is hidden
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            stopPolling();
        } else if (screens.game.classList.contains('active') && gameState &&
            (gameState.phase !== 'showdown' || gameState.game_type === 'multiplayer')) {
            startPolling();
        }
    });
    
    elements.startBtn.addEventListener('click', () => startGame('single'));
    const tournamentBtn = document.getElementById('start-tournament-btn');
    if (tournamentBtn) {
        tournamentBtn.addEventListener('click', () => startGame('tournament'));
    }
    
    // Multiplayer buttons
    const createMultiplayerBtn = document.getElementById('create-multiplayer-btn');
    const joinMultiplayerBtn = document.getElementById('join-multiplayer-btn');
    const joinBtn = document.getElementById('join-btn');
    const backToStartBtn = document.getElementById('back-to-start');
    const startMultiplayerBtn = document.getElementById('start-multiplayer-btn');
    const leaveLobbyBtn = document.getElementById('leave-lobby-btn');
    
    if (createMultiplayerBtn) {
        createMultiplayerBtn.addEventListener('click', () => createMultiplayerGame());
    }
    if (joinMultiplayerBtn) {
        joinMultiplayerBtn.addEventListener('click', () => switchScreen('join'));
    }
    if (joinBtn) {
        joinBtn.addEventListener('click', () => joinMultiplayerGame());
    }
    if (backToStartBtn) {
        backToStartBtn.addEventListener('click', () => switchScreen('start'));
    }
    if (startMultiplayerBtn) {
        startMultiplayerBtn.addEventListener('click', () => startMultiplayerGame());
    }
    if (leaveLobbyBtn) {
        leaveLobbyBtn.addEventListener('click', leaveTable);
    }

    // Enter submits, as it would in a form.
    elements.playerName.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') startGame('single');
    });
    document.getElementById('join-game-id')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') joinMultiplayerGame();
    });

    document.getElementById('leave-table-btn')?.addEventListener('click', () => {
        const midHand = gameState && gameState.phase !== 'showdown' && !getMyPlayer()?.folded;
        if (!midHand || confirm('Leave the table?')) leaveTable();
    });

    const soundBtn = document.getElementById('sound-btn');
    soundBtn?.setAttribute('aria-pressed', String(SoundManager.enabled));
    soundBtn?.addEventListener('click', () => {
        soundBtn.setAttribute('aria-pressed', String(SoundManager.toggle()));
    });

    elements.btnFold.addEventListener('click', () => playerAction('fold'));
    elements.btnCall.addEventListener('click', () => playerAction('call'));
    elements.btnRaise.addEventListener('click', showRaiseControls);
    elements.btnCancel.addEventListener('click', hideRaiseControls);
    elements.btnConfirmRaise.addEventListener('click', confirmRaise);
    elements.btnDismissShowdown?.addEventListener('click', dismissShowdownPopup);
    elements.btnNextHand.addEventListener('click', handleShowdownPrimaryAction);
    
    elements.raiseSlider.addEventListener('input', (e) => {
        const value = Number(e.target.value);
        const { max } = raiseLimits();
        // The track moves in small-blind steps, so its last stop can fall just
        // short of the stack: read that end as all in.
        setRaiseAmount(value + Number(e.target.step) > max ? max : value, false);
    });

    elements.btnMin.addEventListener('click', () => setRaiseAmount(raiseLimits().min));
    elements.btnPot.addEventListener('click', () => {
        // A pot-sized raise is the size of the pot after calling.
        const toCall = amountToCall();
        setRaiseAmount(toCall + (gameState?.pot || 0) + toCall);
    });
    elements.btnAllIn.addEventListener('click', () => setRaiseAmount(raiseLimits().max));

    // Stats button listeners
    if (elements.statsBtn) {
        elements.statsBtn.addEventListener('click', showStats);
    }
    if (elements.btnCloseStats) {
        elements.btnCloseStats.addEventListener('click', hideStats);
    }
    if (elements.btnResetStats) {
        elements.btnResetStats.addEventListener('click', () => {
            if (confirm('Reset all statistics? This cannot be undone.')) {
                StatsManager.reset();
                showStats();
            }
        });
    }
    elements.statsModal?.addEventListener('click', (e) => {
        if (e.target === elements.statsModal) hideStats();
    });

    resumeSeat();
});

// Smallest and largest number of chips the player can put in to raise. A stack
// that covers the call but not a full raise can still go in whole.
function raiseLimits() {
    const max = getMyPlayer()?.chips || 0;
    return { min: Math.min(amountToCall() + (gameState?.min_raise || 20), max), max };
}

// `raiseAmount` is the chips going in now; the labels count what the player
// already has out as well, which is how a raise is called at a table.
function setRaiseAmount(amount, moveSlider = true) {
    const me = getMyPlayer();
    if (!me) return;

    const { min, max } = raiseLimits();
    raiseAmount = Math.max(min, Math.min(amount, max));
    if (moveSlider) elements.raiseSlider.value = raiseAmount;

    const total = formatChips(me.bet + raiseAmount);
    let label = `${gameState.current_bet > 0 ? 'Raise to' : 'Bet'} ${total}`;
    if (raiseAmount === max) label = `All in ${total}`;
    elements.raiseDisplay.textContent = total;
    elements.raiseSlider.setAttribute('aria-valuetext', label);
    elements.raiseSlider.style.setProperty('--fill', `${max > min ? ((raiseAmount - min) / (max - min)) * 100 : 100}%`);
    elements.btnConfirmRaise.textContent = label;
}

function showLoading(text = 'Loading...') {
    if (elements.loadingOverlay) {
        elements.loadingOverlay.querySelector('.loading-text').textContent = text;
        elements.loadingOverlay.classList.remove('hidden');
    }
}

function hideLoading() {
    if (elements.loadingOverlay) {
        elements.loadingOverlay.classList.add('hidden');
    }
}

async function getErrorMessage(response, fallback) {
    const contentType = response.headers.get('content-type') || '';
    let payload = null;

    if (contentType.includes('application/json')) {
        payload = await response.json().catch(() => null);
    } else {
        payload = await response.text().catch(() => null);
    }

    let detail = typeof payload === 'string'
        ? payload
        : payload?.detail || payload?.message || payload?.error;

    // Non-JSON failures (proxy/static-server error pages) come back as HTML —
    // surface a readable message instead of dumping markup into the toast.
    if (typeof detail === 'string' && /<[a-z][\s\S]*>/i.test(detail)) {
        detail = `Server error (${response.status})`;
    }

    if (response.status === 404 && /Application not found/i.test(detail || '')) {
        return 'Poker API is unavailable. The production API backend is not responding.';
    }

    return detail || fallback;
}

async function startGame(gameType = 'single') {
    const name = elements.playerName.value.trim() || 'Palmer';
    window.CasinoProfile?.setDisplayName(name);

    if (elements.startBtn.disabled) return;

    try {
        elements.startBtn.disabled = true;
        showLoading('Starting game...');

        const ticket = takeTicket();
        const response = await APIRequest.fetch(`${API_BASE}/api/poker/games`, {
            method: 'POST',
            body: JSON.stringify({ 
                player_name: name,
                game_type: gameType
            })
        });

        if (!response.ok) {
            throw new Error(await getErrorMessage(response, 'Failed to start game'));
        }

        const data = await response.json();
        window.pgAnalytics?.track?.('poker_game_started', { game_type: gameType });
        takeSeat(data, name);
        enterTable(data.state, ticket);
    } catch (error) {
        console.error('Error starting game:', error);
        const message = error.name === 'AbortError'
            ? 'Poker API timed out. Please try again in a moment.'
            : error.message || 'Failed to start game. Please try again.';
        ErrorBoundary.show(message, 'error');
    } finally {
        hideLoading();
        elements.startBtn.disabled = false;
    }
}

// Multiplayer functions
async function createMultiplayerGame() {
    await startGame('multiplayer');
}

function showLobby(state) {
    switchScreen('lobby');
    document.getElementById('lobby-game-id').textContent = `Game ID: ${gameId}`;
    updateLobbyPlayers(state.players);
    startLobbyPolling();
}

function updateLobbyPlayers(players) {
    const container = document.getElementById('lobby-players');
    if (!container) return;

    container.replaceChildren(...players.map((p, i) => {
        const row = document.createElement('div');
        row.className = 'lobby-player';
        const tags = [i === 0 && 'Host', p.id === playerId && 'You'].filter(Boolean).join(' · ');
        row.append(p.name);
        if (tags) {
            const tag = document.createElement('span');
            tag.textContent = tags;
            row.append(tag);
        }
        return row;
    }));
    
    // Only the host can deal, and only once someone has joined.
    const dealBtn = document.getElementById('start-multiplayer-btn');
    dealBtn?.classList.toggle('hidden', players[0]?.id !== playerId);
    if (dealBtn) dealBtn.disabled = players.length < 2;

    const statusEl = document.getElementById('lobby-status');
    if (statusEl) {
        if (players.length < 2) {
            statusEl.textContent = 'Waiting for more players...';
        } else {
            statusEl.textContent = `${players.length} players ready!`;
        }
    }
}

let lobbyPollInterval = null;

function stopLobbyPolling() {
    clearInterval(lobbyPollInterval);
    lobbyPollInterval = null;
}

function startLobbyPolling() {
    stopLobbyPolling();

    lobbyPollInterval = setInterval(async () => {
        const ticket = takeTicket();
        const lobbyGame = gameId;
        try {
            const response = await APIRequest.fetch(
                gameRequestUrl(`/games/${gameId}`, { process_ai: 'false' }),
                { headers: playerAuthHeaders() }
            );
            if (!response.ok) return;
            const state = await response.json();
            // Left, or already dealt in, while this was in flight.
            if (!lobbyPollInterval || gameId !== lobbyGame) return;
            updateLobbyPlayers(state.players);
            if (state.phase !== 'waiting') {
                stopLobbyPolling();
                enterTable(state, ticket);
            }
        } catch (e) {
            console.error('Lobby poll error:', e);
        }
    }, 2000);
}

async function joinMultiplayerGame() {
    const gameIdInput = document.getElementById('join-game-id');
    const name = elements.playerName.value.trim() || 'Palmer';
    window.CasinoProfile?.setDisplayName(name);
    const joinGameId = gameIdInput?.value?.trim().toLowerCase();
    const joinBtn = document.getElementById('join-btn');
    if (joinBtn.disabled) return;
    
    if (!joinGameId) {
        ErrorBoundary.show('Please enter a Game ID', 'error');
        return;
    }

    try {
        joinBtn.disabled = true; // A second press would take a second seat.
        const ticket = takeTicket();
        const response = await APIRequest.fetch(`${API_BASE}/api/poker/games/join`, {
            method: 'POST',
            body: JSON.stringify({ 
                game_id: joinGameId,
                player_name: name
            })
        });
        
        if (!response.ok) {
            throw new Error(await getErrorMessage(response, 'Failed to join game'));
        }
        
        const data = await response.json();
        window.pgAnalytics?.track?.('poker_multiplayer_joined');
        takeSeat(data, name);
        enterTable(data.state, ticket);
    } catch (error) {
        console.error('Error joining game:', error);
        ErrorBoundary.show(error.message || 'Failed to join game', 'error');
    } finally {
        joinBtn.disabled = false;
    }
}

async function startMultiplayerGame() {
    if (!gameId) return;

    try {
        const ticket = takeTicket();
        const response = await APIRequest.fetch(`${API_BASE}/api/poker/games/${gameId}/start`, {
            method: 'POST',
            body: JSON.stringify({ player_id: playerId, player_token: playerToken })
        });
        
        if (!response.ok) {
            throw new Error(await getErrorMessage(response, 'Failed to start game'));
        }
        
        const state = await response.json();
        stopLobbyPolling();
        enterTable(state, ticket);
    } catch (error) {
        console.error('Error starting game:', error);
        ErrorBoundary.show(error.message || 'Failed to start game', 'error');
    }
}

function startPolling(gameType = gameState?.game_type) {
    // Clear any existing polling
    stopPolling();

    // Open the WS push channel alongside polling. Polling stays as a fallback
    // (and primary cadence) so a missed WS frame still resolves within ~3s.
    if (gameId) connectGameWs(gameId);

    // Don't process AI for multiplayer games
    const processAI = gameType !== 'multiplayer';
    
    pollIntervalId = setInterval(async () => {
        if (pollInFlight || isRequestPending) return;

        if (!gameId || !playerId) {
            stopPolling();
            return;
        }

        pollInFlight = true;
        const ticket = takeTicket();

        try {
            const response = processAI
                ? await APIRequest.fetch(`${API_BASE}/api/poker/games/${gameId}/process-ai`, {
                    method: 'POST',
                    body: JSON.stringify({ player_id: playerId, player_token: playerToken })
                })
                : await APIRequest.fetch(
                    gameRequestUrl(`/games/${gameId}`, { process_ai: 'false' }),
                    { headers: playerAuthHeaders() }
                );
            if (!response.ok) {
                if (response.status === 404) {
                    stopPolling();
                }
                return;
            }
            
            applyGameState(await response.json(), ticket);
        } catch (error) {
            console.error('Polling error:', error);
        } finally {
            pollInFlight = false;
        }
    }, AI_POLL_INTERVAL_MS);
}

function stopPolling() {
    if (pollIntervalId) {
        clearInterval(pollIntervalId);
        pollIntervalId = null;
    }
    pollInFlight = false;
    disconnectGameWs();
}

// ── Realtime WebSocket push channel ──────────────────────────────────────
// When the server pings us with `{type:"state_changed"}`, we trigger an
// immediate fetch instead of waiting for the next poll cycle. Polling stays
// in place as a fallback (and as the primary mechanism if the WS connection
// can't be established or drops repeatedly).
let gameWs = null;
let gameWsReconnectTimer = null;
let gameWsReconnectAttempts = 0;
let gameWsBackoffUntil = 0;

function buildGameWsUrl(gid) {
    const origin = window.API_ORIGIN || window.location.origin;
    const url = new URL(origin, window.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.pathname = `/api/poker/games/${gid}/ws`;
    return url.toString();
}

function connectGameWs(gid) {
    if (!gid || !('WebSocket' in window)) return;
    if (gameWs) { try { gameWs.close(); } catch {} gameWs = null; }
    if (Date.now() < gameWsBackoffUntil) return;
    try {
        const ws = new WebSocket(buildGameWsUrl(gid));
        gameWs = ws;
        ws.onopen = () => {
            gameWsReconnectAttempts = 0;
            ws.send(JSON.stringify({ player_id: playerId, player_token: playerToken }));
        };
        ws.onmessage = (event) => {
            try {
                const msg = JSON.parse(event.data);
                if (!msg) return;
                if (msg.type === 'state_changed' || msg.type === 'hello') {
                    pollOnceNow();
                }
            } catch { /* ignore malformed frames */ }
        };
        ws.onerror = () => { /* will surface in onclose */ };
        ws.onclose = () => {
            gameWs = null;
            if (gameId !== gid) return; // moved on, don't reconnect
            gameWsReconnectAttempts += 1;
            // Cap reconnect attempts and back off; polling keeps state fresh.
            if (gameWsReconnectAttempts > 5) {
                gameWsBackoffUntil = Date.now() + 60_000;
                return;
            }
            const delayMs = Math.min(30_000, 1000 * Math.pow(2, gameWsReconnectAttempts));
            gameWsReconnectTimer = setTimeout(() => connectGameWs(gid), delayMs);
        };
    } catch {
        // Backoff briefly so we don't tight-loop on misconfig
        gameWsBackoffUntil = Date.now() + 30_000;
    }
}

function disconnectGameWs() {
    if (gameWsReconnectTimer) { clearTimeout(gameWsReconnectTimer); gameWsReconnectTimer = null; }
    if (gameWs) { try { gameWs.close(); } catch {} gameWs = null; }
    gameWsReconnectAttempts = 0;
    gameWsBackoffUntil = 0;
}

// Triggered by WS ping. Runs one off-cycle fetch immediately. Polling continues
// in parallel so a missed ping never leaves state stale for long.
let pollOnceInFlight = false;
async function pollOnceNow() {
    if (pollOnceInFlight || isRequestPending) return;
    if (!gameId || !playerId) return;
    pollOnceInFlight = true;
    const ticket = takeTicket();
    try {
        const url = gameRequestUrl(`/games/${gameId}`, { process_ai: gameState?.game_type === 'multiplayer' ? 'false' : 'true' });
        const response = await APIRequest.fetch(url, { headers: playerAuthHeaders() });
        if (!response.ok) return;
        applyGameState(await response.json(), ticket);
    } catch { /* polling cycle will catch the next update */ }
    finally { pollOnceInFlight = false; }
}

async function playerAction(action) {
    if (!canAct()) return;

    const amount = action === 'raise' ? getRaiseSizeForRequest(raiseAmount) : null;
    stopTurnTimer();
    isRequestPending = true;
    setActionsIdle(true);

    try {
        const body = { player_id: playerId, player_token: playerToken, action };
        if (amount !== null) body.amount = amount;

        const ticket = takeTicket();
        const response = await APIRequest.fetch(`${API_BASE}/api/poker/games/${gameId}/action`, {
            method: 'POST',
            body: JSON.stringify(body)
        });
        if (!response.ok) throw new Error(await getErrorMessage(response, 'Action failed'));

        const state = await response.json();
        hideRaiseControls();
        if (action === 'raise' || action === 'call') {
            SoundManager.playChip();
        }
        startPolling();
        applyGameState(state, ticket);
    } catch (error) {
        console.error('Error performing action:', error);
        ErrorBoundary.show(error.name === 'AbortError' ? 'Action timed out. Please try again.' : error.message, 'error');
        updateGameDisplay();
    } finally {
        isRequestPending = false;
        updateActionButtons();
    }
}

function getRaiseSizeForRequest(totalCommitment) {
    return calculateRaiseSizeForRequest(totalCommitment, gameState?.current_bet, getMyPlayer()?.bet);
}

function showRaiseControls() {
    const me = getMyPlayer();
    if (!me || !canAct() || elements.btnRaise.disabled) return;

    const { min, max } = raiseLimits();
    elements.raiseSlider.min = min;
    elements.raiseSlider.max = max;
    elements.raiseSlider.step = gameState.small_blind || 10;
    elements.sliderMin.textContent = `Min ${formatChips(me.bet + min)}`;
    elements.sliderMax.textContent = `Max ${formatChips(me.bet + max)}`;
    setRaiseAmount(min);

    elements.raiseContainer.classList.remove('hidden');
    elements.actionButtons.classList.add('hidden');
    const yourSection = document.querySelector('.your-section');
    yourSection?.classList.add('raise-open');
    requestAnimationFrame(() => {
        if (yourSection) {
            yourSection.scrollTop = yourSection.scrollHeight;
        }
    });
}

function hideRaiseControls() {
    elements.raiseContainer.classList.add('hidden');
    elements.actionButtons.classList.remove('hidden');
    document.querySelector('.your-section')?.classList.remove('raise-open');
}

function confirmRaise() {
    playerAction('raise');
}

// What the button under a finished hand does. A sit & go has no buy-back, and a
// player who has cleaned out every bot has nobody left to be dealt against.
function getNextStep() {
    const others = (gameState?.players || []).filter(p => p.id !== playerId && p.chips > 0);
    const busted = (getMyPlayer()?.chips || 0) <= 0;
    if (gameState?.game_type === 'tournament' && (busted || others.length === 0)) return 'new-game';
    if (busted) return 'buy-back';
    if (gameState?.game_type === 'single' && others.length === 0) return 'new-game';
    return 'next-hand';
}

const NEXT_STEP_LABELS = { 'next-hand': 'Next hand', 'buy-back': 'Buy back in', 'new-game': 'New game' };

function handleShowdownPrimaryAction() {
    const step = getNextStep();
    if (step === 'new-game') leaveTable();
    else if (step === 'buy-back') buyBackIn();
    else nextHand();
}

function getShowdownHandKey() {
    return `${gameId || 'local'}:${gameState?.hand_number || 'unknown'}`;
}

function dismissShowdownPopup() {
    if (!elements.showdownPanel || elements.showdownPanel.classList.contains('hidden')) return;

    dismissedShowdownHand = getShowdownHandKey();
    elements.showdownPanel.classList.add('showdown-dismissed');
    elements.showdownPanel.classList.remove('showdown-animate');
    elements.btnNextHand?.focus({ preventScroll: true });
}

async function nextHand() {
    // Prevent race condition
    if (isRequestPending) {
        console.log('Next hand ignored - request already in progress');
        return;
    }

    isRequestPending = true;

    try {
        elements.btnNextHand.disabled = true;
        showLoading('Dealing…');

        const ticket = takeTicket();
        const response = await APIRequest.fetch(`${API_BASE}/api/poker/games/${gameId}/next-hand`, {
            method: 'POST',
            body: JSON.stringify({ player_id: playerId, player_token: playerToken })
        });

        if (!response.ok) {
            // Another player may have dealt it first; the next read shows it.
            if (response.status === 400 && gameState?.game_type === 'multiplayer') return;
            throw new Error(await getErrorMessage(response, 'Failed to start next hand'));
        }

        const state = await response.json();
        hideHandResult();
        startPolling();
        applyGameState(state, ticket);

    } catch (error) {
        console.error('Error starting next hand:', error);
        const message = typeof error === 'string' ? error : (error.message || 'Failed to start next hand');
        ErrorBoundary.show(message, 'error');
    } finally {
        hideLoading();
        isRequestPending = false;
        elements.btnNextHand.disabled = false;
        updateActionButtons();
    }
}

function renderTournamentBanner(state) {
    const banner = document.getElementById('tournament-banner');
    if (!banner) return;
    const t = state && state.tournament;
    if (!t || state.game_type !== 'tournament') {
        banner.hidden = true;
        return;
    }
    banner.hidden = false;
    const levelEl = document.getElementById('tb-level');
    const blindsEl = document.getElementById('tb-blinds');
    const nextEl = document.getElementById('tb-next');
    const aliveEl = document.getElementById('tb-alive');
    if (levelEl) levelEl.textContent = t.level;
    if (blindsEl) blindsEl.textContent = `${state.small_blind} / ${state.big_blind}`;
    if (nextEl) nextEl.textContent = t.next_level_in;
    // Counted from the eliminations: a player who is all in has no chips either.
    const alive = (state.players || []).length - (t.eliminated || []).length;
    if (aliveEl) aliveEl.textContent = alive;
}

function updateGameDisplay() {
    if (!gameState) return;
    const isShowdown = gameState.phase === 'showdown';

    // New hand: let the cards deal in again, and drop the last bot action, which
    // the server carries over from the hand before.
    const handKey = getShowdownHandKey();
    if (renderedHand !== handKey) {
        renderedHand = handKey;
        seenCards.clear();
        staleAIAction = gameState.last_ai_action?.timestamp ?? null;
    }
    const lastAIAction = getLastAIAction();

    // Update the table HUD
    elements.handNumber.textContent = gameState.hand_number;
    const phase = PHASES[gameState.phase] || { label: gameState.phase };
    elements.phase.textContent = phase.label;
    elements.potAmount.textContent = formatChips(gameState.pot);
    if (elements.hudBlinds && gameState.small_blind) {
        elements.hudBlinds.textContent = `${formatChips(gameState.small_blind)} / ${formatChips(gameState.big_blind)}`;
    }
    renderTournamentBanner(gameState);
    elements.gameScreen?.classList.toggle('showdown-active', isShowdown);
    if (!isShowdown) {
        hideHandResult();
    }
    
    // Check if it's your turn
    const isYourTurn = gameState.current_player === playerId && !isShowdown;
    
    // Update your info
    const myPlayer = getMyPlayer();
    const bestFive = getWinningCards();
    if (myPlayer) {
        elements.yourBet.textContent = formatChips(myPlayer.bet);
        elements.yourBet.classList.toggle('hidden', !(myPlayer.bet > 0));
        elements.yourChips.textContent = formatChips(myPlayer.chips);
        window.pokerCasinoHeader?.setChips(myPlayer.chips);
        if (elements.yourPositionChip) {
            elements.yourPositionChip.innerHTML = renderPositionChip(myPlayer);
        }

        // Your cards with staggered animation (deal player cards first)
        const cardsHTML = myPlayer.hand.map((card, index) => renderCard(card, index, bestFive)).join('');
        elements.yourCards.innerHTML = cardsHTML;
        
        // Show hand strength (only update if changed to prevent re-animation)
        const handStrength = evaluateHandStrength(myPlayer.hand, gameState.community_cards);
        const currentStrength = elements.handStrength.textContent;
        if (handStrength && handStrength !== currentStrength) {
            const strengthText = document.createElement('span');
            strengthText.className = 'hand-strength-text';
            strengthText.textContent = handStrength;
            elements.handStrength.replaceChildren(strengthText);
        } else if (!handStrength) {
            elements.handStrength.replaceChildren();
        }
        
        // Show AI action indicator
        if (lastAIAction) {
            const action = lastAIAction;
            const actionText = `${action.player_name}: ${formatActionLabel(action)}`;
            const aiActionText = document.createElement('span');
            aiActionText.className = 'ai-action-text';
            aiActionText.textContent = actionText;
            elements.aiActionIndicator.replaceChildren(aiActionText);
        } else {
            elements.aiActionIndicator.replaceChildren();
        }
        
        // Add/remove active-turn class
        if (isYourTurn) {
            elements.yourCards.classList.add('active-turn');
        } else {
            elements.yourCards.classList.remove('active-turn');
        }
        elements.yourCards.classList.toggle('is-folded', myPlayer.folded);
        const isHumanWinner = getRealWinners().some(w => w.id === playerId);
        elements.yourCards.classList.toggle('winner-hand', Boolean(isShowdown && isHumanWinner));
    }
    
    // Update opponents in the same clockwise order the game engine uses.
    const opponents = getClockwiseOpponents(gameState.players, playerId);
    elements.opponentsRow.innerHTML = opponents.map(({ player, seatClass }) => renderOpponent(player, seatClass)).join('');
    
    // Update community cards with staggered animation (offset by 2 for player cards)
    const community = gameState.community_cards;
    elements.communityCards.innerHTML = `
        <div class="card-slot" id="flop-1">${community[0] ? renderCard(community[0], 2, bestFive) : ''}</div>
        <div class="card-slot" id="flop-2">${community[1] ? renderCard(community[1], 3, bestFive) : ''}</div>
        <div class="card-slot" id="flop-3">${community[2] ? renderCard(community[2], 4, bestFive) : ''}</div>
        <div class="card-slot" id="turn">${community[3] ? renderCard(community[3], 2, bestFive) : ''}</div>
        <div class="card-slot" id="river">${community[4] ? renderCard(community[4], 2, bestFive) : ''}</div>
    `;
    
    // Update action buttons
    updateActionButtons();
    
    // Handle turn timer
    if (isYourTurn && gameState.phase !== 'showdown') {
        if (!turnTimerId) {
            startTurnTimer();
        }
        // Trigger haptic feedback when it's player's turn (once per turn)
        if (!hasVibratedThisTurn) {
            triggerHapticFeedback();
            hasVibratedThisTurn = true;
        }
    } else {
        stopTurnTimer();
        hasVibratedThisTurn = false; // Reset when turn ends
    }
}

function getClockwiseOpponents(players, heroId) {
    if (!Array.isArray(players) || players.length <= 1) return [];

    const heroIndex = players.findIndex(p => p.id === heroId);
    const startIndex = heroIndex >= 0 ? heroIndex : 0;
    const orderedPlayers = [];

    for (let offset = 1; offset < players.length; offset++) {
        orderedPlayers.push(players[(startIndex + offset) % players.length]);
    }

    const seatClasses = CLOCKWISE_OPPONENT_SEATS[orderedPlayers.length] || CLOCKWISE_OPPONENT_SEATS[5];
    return orderedPlayers.map((player, index) => ({
        player,
        seatClass: seatClasses[index] || `seat-${index + 1}`
    }));
}

// Build the dealer button / blind chip for a seat. The dealer button is the
// primary indicator of turn order; in heads-up the dealer also posts the small
// blind, so dealer takes priority over the blind chips.
function renderPositionChip(player) {
    if (player.is_dealer) {
        return `<span class="position-chip dealer" aria-label="Dealer">D</span>`;
    }
    if (player.is_small_blind) {
        return `<span class="position-chip small-blind" aria-label="Small blind">SB</span>`;
    }
    if (player.is_big_blind) {
        return `<span class="position-chip big-blind" aria-label="Big blind">BB</span>`;
    }
    return '';
}

function renderOpponent(player, seatClass = 'seat-1') {
    const isCurrent = gameState.phase !== 'showdown' && gameState.current_player === player.id;
    const isShowdown = gameState.phase === 'showdown';
    const showCards = isShowdown && !player.folded;
    const isWinner = getRealWinners().some(w => w.id === player.id);
    // The amount is already on the table, in the seat's bet.
    const lastAIAction = getLastAIAction();
    const actionLabel = lastAIAction?.player_name === player.name
        ? formatActionLabel({ action: lastAIAction.action })
        : '';
    const classes = [
        'seat',
        seatClass,
        player.folded ? 'is-folded' : '',
        isCurrent ? 'is-active' : '',
        isWinner ? 'is-winner' : ''
    ].filter(Boolean).join(' ');

    // A folded hand is in the muck; one that won unseen stays face down.
    const bestFive = getWinningCards();
    let cards = '';
    if (showCards && player.hand.length) {
        cards = player.hand.map(c => renderCard(c, null, bestFive)).join('');
    } else if (!player.folded) {
        cards = '<div class="card-back"></div><div class="card-back"></div>';
    }

    return `
        <div class="${classes}">
            <div class="seat-cards">${cards}</div>
            <div class="seat-plate">
                ${renderPositionChip(player)}
                <span class="seat-name"><span class="seat-nick">${escapeHtml(player.name)}</span></span>
                <span class="seat-stack">${formatChips(player.chips)}</span>
                ${player.bet > 0 ? `<span class="seat-bet">${formatChips(player.bet)}</span>` : ''}
                ${actionLabel ? `<span class="seat-action">${escapeHtml(actionLabel)}</span>` : ''}
            </div>
        </div>
    `;
}

function getLastAIAction() {
    const action = gameState?.last_ai_action;
    return action && action.timestamp !== staleAIAction ? action : null;
}

function formatActionLabel(action) {
    if (!action) return '';
    const label = String(action.action || '').replace('-', ' ');
    const pretty = label.charAt(0).toUpperCase() + label.slice(1);
    return action.amount ? `${pretty} ${formatChips(action.amount)}` : pretty;
}

function renderCard(card, dealIndex = null, bestFive = null) {
    // Handle null/undefined cards
    if (!card || typeof card !== 'object') return '';
    
    // Handle missing suit or rank
    if (!card.suit || card.rank === undefined || card.rank === null) return '';
    
    const isRed = card.suit === 'HEARTS' || card.suit === 'DIAMONDS';
    const suitSymbol = { 'HEARTS': '♥', 'DIAMONDS': '♦', 'CLUBS': '♣', 'SPADES': '♠' }[card.suit] || '';
    const rank = { 14: 'A', 13: 'K', 12: 'Q', 11: 'J' }[card.rank] ?? String(Number(card.rank));
    
    // Create unique card ID to track if we've seen it before
    const cardId = `${card.suit}-${card.rank}`;
    const isNewCard = !seenCards.has(cardId);
    
    // Only animate if this is a new card we haven't seen before
    if (isNewCard) {
        seenCards.add(cardId);
    }
    
    // Use staggered animation class if deal index provided and card is new
    let animationClass = '';
    if (isNewCard && dealIndex !== null) {
        const staggerIndex = Math.min(dealIndex + 1, 5); // cap at 5
        animationClass = `card-deal-${staggerIndex}`;
    } else if (isNewCard) {
        animationClass = 'new-card';
    }
    
    // Once a hand is won, the five cards that won it stand out from the rest.
    const played = bestFive ? (bestFive.has(cardId) ? 'is-played' : 'is-unplayed') : '';

    return `<div class="card ${animationClass} ${isRed ? 'red' : 'black'} ${played}" role="img" aria-label="${rank} of ${card.suit.toLowerCase()}">
        <span class="card-rank">${rank}</span>
        <span class="card-suit">${suitSymbol}</span>
    </div>`;
}

const RANK_NAMES = { 14: 'Ace', 13: 'King', 12: 'Queen', 11: 'Jack' };
const rankName = (rank) => RANK_NAMES[rank] || String(rank);
// Numeric ranks stay numeric — "6s", not "Sixes" and certainly not "6es".
const rankPlural = (rank) => `${rankName(rank)}s`;

// Scores exactly five cards, in the order the backend ranks them:
// [category, ...tiebreakers], compared left to right.
function scoreFive(cards) {
    const counts = new Map();
    cards.forEach((c) => counts.set(c.rank, (counts.get(c.rank) || 0) + 1));
    // Biggest group first, then highest rank: the tiebreak order for every hand.
    const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const ranks = groups.map(([rank]) => rank);
    const shape = groups.map(([, count]) => count).join('');

    const isFlush = cards.every((c) => c.suit === cards[0].suit);
    let straightHigh = 0;
    if (ranks.length === 5) {
        if (ranks[0] - ranks[4] === 4) straightHigh = ranks[0];
        else if (ranks.join() === '14,5,4,3,2') straightHigh = 5;
    }

    if (isFlush && straightHigh) return [8, straightHigh];
    if (shape === '41') return [7, ...ranks];
    if (shape === '32') return [6, ...ranks];
    if (isFlush) return [5, ...ranks];
    if (straightHigh) return [4, straightHigh];
    if (shape === '311') return [3, ...ranks];
    if (shape === '221') return [2, ...ranks];
    if (shape === '2111') return [1, ...ranks];
    return [0, ...ranks];
}

function compareScores(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const diff = (a[i] || 0) - (b[i] || 0);
        if (diff) return diff;
    }
    return 0;
}

function bestScore(cards) {
    if (cards.length === 5) return scoreFive(cards);
    // Drop one card at a time until five are left: 21 hands from seven.
    return cards
        .map((_, i) => bestScore(cards.filter((__, j) => j !== i)))
        .reduce((best, score) => (compareScores(score, best) > 0 ? score : best));
}

function nameScore([category, first, second]) {
    switch (category) {
        case 8: return first === 14 ? 'Royal Flush' : `Straight Flush - ${rankName(first)} high`;
        case 7: return `Four of a Kind - ${rankPlural(first)}`;
        case 6: return `Full House - ${rankPlural(first)} full of ${rankPlural(second)}`;
        case 5: return 'Flush';
        case 4: return `Straight - ${rankName(first)} high`;
        case 3: return `Three of a Kind - ${rankPlural(first)}`;
        case 2: return `Two Pair - ${rankPlural(first)} and ${rankPlural(second)}`;
        case 1: return `Pair of ${rankPlural(first)}`;
        default: return `${rankName(first)} High`;
    }
}

function evaluateHandStrength(playerCards, communityCards) {
    const cards = [...(playerCards || []), ...(communityCards || [])];
    if (!playerCards || playerCards.length < 2 || cards.length < 5) return null;
    return nameScore(bestScore(cards));
}

// Who won the hand. The server lists everyone who was handed chips, including a
// player who only got back the part of a bet nobody could call, so that part
// comes off first. `amount` is what was really won; best hand first.
function getRealWinners() {
    const players = gameState?.players || [];
    return (gameState?.winners || [])
        .filter((w) => w.id && w.amount > 0)
        .map((w) => {
            const committed = players.find((p) => p.id === w.id)?.total_bet || 0;
            const called = Math.max(0, ...players.filter((p) => p.id !== w.id).map((p) => p.total_bet || 0));
            return {
                ...w,
                amount: w.amount - Math.max(0, committed - called),
                score: w.hand?.length === 5 ? scoreFive(w.hand) : [0]
            };
        })
        .filter((w) => w.amount > 0)
        .sort((a, b) => compareScores(b.score, a.score));
}

// The winning five as card ids, or null while the hand is live or was won
// without being shown.
function getWinningCards() {
    if (gameState?.phase !== 'showdown') return null;
    const winners = getRealWinners();
    const best = winners.filter((w) => w.hand?.length === 5 && compareScores(w.score, winners[0].score) === 0);
    if (!best.length) return null;
    return new Set(best.flatMap((w) => w.hand.map((c) => `${c.suit}-${c.rank}`)));
}

// The action row stays on screen the whole hand and simply goes inert when
// it is someone else's turn — an empty dock reads as a broken UI, and a
// row that appears and disappears makes the layout jump.
function setActionsIdle(idle, waitingOn = '') {
    elements.actionButtons.classList.toggle('is-idle', idle);
    [elements.btnFold, elements.btnCall, elements.btnRaise].forEach((btn) => {
        if (btn) btn.disabled = idle;
    });
    if (idle) {
        elements.actionButtons.dataset.tip = waitingOn ? `Waiting on ${waitingOn}` : 'Not your turn';
    } else {
        delete elements.actionButtons.dataset.tip;
    }
}

function updateActionButtons() {
    const myPlayer = getMyPlayer();
    isMyTurn = Boolean(myPlayer) && gameState.phase !== 'showdown' && gameState.current_player === playerId;

    if (!isMyTurn) {
        hideRaiseControls();
        const waitingOn = gameState?.phase === 'showdown'
            ? ''
            : gameState?.players.find(p => p.id === gameState.current_player)?.name;
        setActionsIdle(true, waitingOn);
        return;
    }

    // The action is on its way; the buttons come back with the answer.
    if (isRequestPending) return;

    setActionsIdle(false);

    const toCall = gameState.current_bet - myPlayer.bet;

    if (toCall === 0) {
        elements.btnCall.textContent = 'Check';
        elements.btnCall.setAttribute('aria-label', 'Check (C)');
    } else {
        const callAmount = Math.min(toCall, myPlayer.chips);
        const label = myPlayer.chips <= toCall ? 'All in' : `Call ${formatChips(callAmount)}`;
        elements.btnCall.textContent = label;
        elements.btnCall.setAttribute('aria-label', `${label} (C)`);
    }
    elements.btnFold.setAttribute('aria-label', 'Fold (F)');

    // Raising is off when calling already takes the whole stack, or when a short
    // all-in has not reopened the betting to a player who already acted.
    elements.btnRaise.textContent = gameState.current_bet > 0 ? 'Raise' : 'Bet';
    elements.btnRaise.setAttribute('aria-label', `${elements.btnRaise.textContent} (R)`);
    elements.btnRaise.disabled = myPlayer.chips <= toCall || gameState.raise_allowed === false;
}

function ordinal(n) {
    const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th';
    return `${n}${suffix}`;
}

// Everything that happens once per hand: stats, history and the sound.
function recordHandResult({ myWin, isSplit, handName }) {
    const me = getMyPlayer();
    window.pgAnalytics?.track?.('game_played', { game: 'poker' });
    if (!me) return;

    const returned = gameState.winners.find((w) => w.id === playerId)?.amount || 0;
    const net = returned - (me.total_bet || 0);
    StatsManager.recordHandPlayed();
    if (myWin) {
        StatsManager.recordHandWin(myWin.amount, net, handName);
    } else {
        StatsManager.recordHandLoss(-net);
    }
    StatsManager.recordHand({
        result: myWin ? (isSplit ? 'chop' : 'win') : 'loss',
        amount: net,
        handName,
        holeCards: me.hand,
        board: gameState.community_cards
    });
    window.CasinoProfile?.recordSession('poker', {
        handsPlayed: 1, netProfit: net, biggestWin: Math.max(0, net)
    });

    if (myWin) SoundManager.playWin();
    else if (!me.folded) SoundManager.playLoss();
}

function showHandResult() {
    const winners = getRealWinners();
    const handKey = getShowdownHandKey();
    const isNew = resultShownFor !== handKey;
    const myPlayer = getMyPlayer();
    const myWin = winners.find((w) => w.id === playerId);
    const top = winners[0];
    const best = winners.filter((w) => compareScores(w.score, top.score) === 0);
    const isSplit = best.length > 1;
    const wonMain = Boolean(myWin) && best.includes(myWin);
    const shown = wonMain ? myWin : top;

    if (isNew && winners.length) {
        recordHandResult({
            myWin,
            isSplit: isSplit && wonMain,
            handName: evaluateHandStrength(myPlayer?.hand, gameState.community_cards)
        });
    }
    resultShownFor = handKey;

    let title = 'Hand complete';
    let details = '';
    if (top) {
        if (isSplit) title = 'Split pot';
        else if (wonMain) title = 'You win';
        else if (myWin) title = 'You win a side pot';
        else title = `${top.name} wins`;

        const amount = isSplit ? best.reduce((sum, w) => sum + w.amount, 0) : (myWin || top).amount;
        details = [
            isSplit && best.map((w) => (w.id === playerId ? 'You' : w.name)).join(', '),
            shown.hand?.length === 5 && nameScore(shown.score),
            `+${formatChips(amount)}`
        ].filter(Boolean).join(' · ');
        if (!wonMain && myWin) details = `${top.name} · ${details}`;
    }

    // Out of a sit & go, or the last one in it: the finish is the headline.
    const standings = gameState.tournament?.standings || [];
    const place = standings.find((s) => s.player_id === playerId)?.rank;
    const step = getNextStep();
    if (step === 'new-game' && place) {
        title = `Finished ${ordinal(place)} of ${standings.length}`;
    }

    elements.showdownTitle.textContent = title;
    elements.showdownDetails.textContent = details;
    elements.btnNextHand.textContent = NEXT_STEP_LABELS[step];

    const isDismissed = dismissedShowdownHand === handKey;
    elements.showdownPanel.classList.toggle('showdown-win', Boolean(myWin) || (step === 'new-game' && place === 1));
    elements.showdownPanel.classList.toggle('showdown-dismissed', isDismissed);
    if (isNew) elements.showdownPanel.classList.add('showdown-animate');
    elements.showdownPanel.classList.remove('hidden');
}

function hideHandResult() {
    elements.showdownPanel?.classList.add('hidden');
    elements.showdownPanel?.classList.remove('showdown-win', 'showdown-animate', 'showdown-dismissed');
    dismissedShowdownHand = null;
}

async function buyBackIn() {
    if (isRequestPending || !gameId || !playerId) return;

    isRequestPending = true;
    try {
        const ticket = takeTicket();
        const response = await APIRequest.fetch(`${API_BASE}/api/poker/games/${gameId}/buy-back`, {
            method: 'POST',
            body: JSON.stringify({ player_id: playerId, player_token: playerToken })
        });

        if (!response.ok) {
            throw new Error(await getErrorMessage(response, 'Buy-back failed'));
        }

        applyGameState(await response.json(), ticket);
    } catch (error) {
        console.error('Buy-back failed:', error);
        ErrorBoundary.show(error.message || 'Buy-back failed. Please try again.', 'error');
    } finally {
        isRequestPending = false;
    }
}

function showStats() {
    const stats = StatsManager.getFormattedStats();
    const netProfitClass = stats.netProfit >= 0 ? 'positive' : 'negative';
    const historyHtml = renderHandHistory(StatsManager.history || []);

    elements.statsContent.innerHTML = `
        <div class="stat-row">
            <span class="stat-label">Hands</span>
            <span class="stat-value">${formatChips(stats.handsPlayed)}</span>
        </div>
        <div class="stat-row">
            <span class="stat-label">Won</span>
            <span class="stat-value">${formatChips(stats.handsWon)}</span>
        </div>
        <div class="stat-row">
            <span class="stat-label">Win rate</span>
            <span class="stat-value">${stats.winRate}%</span>
        </div>
        <div class="stat-row">
            <span class="stat-label">Biggest pot</span>
            <span class="stat-value">${formatChips(stats.biggestPotWon)}</span>
        </div>
        <div class="stat-row">
            <span class="stat-label">Net</span>
            <span class="stat-value ${netProfitClass}">${stats.netProfit >= 0 ? '+' : ''}${formatChips(stats.netProfit)}</span>
        </div>
        <div class="stat-row">
            <span class="stat-label">Best hand</span>
            <span class="stat-value">${escapeHtml(stats.bestHand)}</span>
        </div>
        ${historyHtml}
    `;
    const clearBtn = elements.statsContent.querySelector('#clearHistoryBtn');
    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            if (!window.confirm('Clear hand history?')) return;
            StatsManager.clearHistory();
            showStats();
        });
    }
    elements.statsModal.classList.remove('hidden');
    elements.btnCloseStats.focus({ preventScroll: true });
}

function formatHistoryCard(card) {
    if (!card) return '·';
    if (typeof card === 'string') return card;
    if (typeof card === 'object') {
        // The API sends numeric ranks and upper-case suit names; older stored
        // history may use single letters.
        const raw = card.rank ?? card.value ?? card.r ?? '?';
        const rank = { 14: 'A', 13: 'K', 12: 'Q', 11: 'J' }[raw] ?? String(raw);
        const suit = String(card.suit || card.s || '').toLowerCase();
        const suitSym = { hearts: '♥', diamonds: '♦', spades: '♠', clubs: '♣', h: '♥', d: '♦', s: '♠', c: '♣' };
        return `${rank}${suitSym[suit] || ''}`;
    }
    return String(card);
}

function renderHandHistory(history) {
    if (!history || history.length === 0) {
        return '<div class="hand-history-empty">No hands yet.</div>';
    }
    const rows = history.slice(0, 20).map((h) => {
        const result = h.result === 'win' ? 'Win' : h.result === 'chop' ? 'Chop' : 'Loss';
        const amt = (h.amount > 0 ? '+' : '') + formatChips(h.amount);
        const cls = h.amount > 0 ? 'positive' : h.amount < 0 ? 'negative' : '';
        const hole = (h.holeCards || []).map(formatHistoryCard).join(' ');
        const board = (h.board || []).map(formatHistoryCard).join(' ');
        const when = h.ts ? new Date(h.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
        return `
            <li class="hand-history-row">
                <span class="hh-result hh-${h.result}">${result}</span>
                <span class="hh-cards">${escapeHtml(hole) || '—'}<span class="hh-board"> · ${escapeHtml(board) || '—'}</span></span>
                <span class="hh-amt ${cls}">${escapeHtml(String(amt))}</span>
                <span class="hh-when">${escapeHtml(when)}</span>
            </li>
        `;
    }).join('');
    return `
        <div class="hand-history">
            <div class="hand-history-head">
                <h4>${history.length === 1 ? 'Last hand' : `Last ${history.length} hands`}</h4>
                <button type="button" id="clearHistoryBtn" class="hh-clear">Clear</button>
            </div>
            <ul class="hand-history-list">${rows}</ul>
        </div>
    `;
}

function hideStats() {
    elements.statsModal.classList.add('hidden');
    elements.statsBtn?.focus({ preventScroll: true });
}

function switchScreen(screenName) {
    Object.values(screens).forEach(screen => screen.classList.remove('active'));
    screens[screenName].classList.add('active');
    document.body.classList.toggle('poker-game-active', screenName === 'game');
}

// Decision Timer Functions
function startTurnTimer() {
    stopTurnTimer(); // Clear any existing timer
    
    turnStartTime = Date.now();
    elements.decisionTimer.classList.remove('hidden');
    
    updateTimerDisplay();
    
    // Update every 100ms for smooth countdown
    turnTimerId = setInterval(() => {
        updateTimerDisplay();
        
        const elapsed = Date.now() - turnStartTime;
        if (elapsed >= TURN_TIME_LIMIT) {
            stopTurnTimer();
            // Time's up: take the free card if there is one, otherwise fold.
            playerAction(amountToCall() > 0 ? 'fold' : 'check');
        }
    }, 100);
}

function stopTurnTimer() {
    if (turnTimerId) {
        clearInterval(turnTimerId);
        turnTimerId = null;
    }
    turnStartTime = null;
    if (elements.decisionTimer) {
        elements.decisionTimer.classList.add('hidden');
    }
    if (elements.timerText) {
        elements.timerText.classList.remove('urgent');
    }
}

function updateTimerDisplay() {
    if (!turnStartTime || !elements.timerText || !elements.timerFill) return;
    
    const elapsed = Date.now() - turnStartTime;
    const remaining = Math.max(0, TURN_TIME_LIMIT - elapsed);
    const seconds = Math.ceil(remaining / 1000);
    const percentage = (remaining / TURN_TIME_LIMIT) * 100;
    
    elements.timerText.textContent = `Your turn — ${seconds}s left`;
    elements.timerFill.style.width = `${percentage}%`;

    // Add urgency styling when time is low
    const urgent = seconds <= 5;
    elements.timerText.classList.toggle('urgent', urgent);
    elements.decisionTimer?.classList.toggle('urgent', urgent);
}

// Haptic Feedback Function
function triggerHapticFeedback() {
    // Check if vibration API is supported and device is mobile
    if (typeof navigator !== 'undefined' && navigator.vibrate && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
        try {
            // Pattern: 50ms vibration, 100ms pause, 50ms vibration (double tap feel)
            navigator.vibrate([50, 100, 50]);
            console.log('[Haptic] Turn notification vibrated');
        } catch (e) {
            // Silently fail if vibration is blocked or fails
            console.log('[Haptic] Vibration failed:', e.message);
        }
    }
}

// Keyboard shortcuts for poker actions
// F = fold, C = check/call, R = raise (open controls or confirm), Escape = cancel raise
document.addEventListener('keydown', (event) => {
    // Cmd+F is the browser's find, not a fold; a held key is one press.
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;

    if (!elements.statsModal.classList.contains('hidden')) {
        if (event.key === 'Escape') hideStats();
        return;
    }

    const { target } = event;
    if (target.matches?.('input:not([type="range"]), textarea, select')) return;
    if (!canAct()) return;
    // The rules cover the table while they are open.
    if (document.querySelector('.rules-visible')) return;

    const raiseOpen = isRaiseOpen();

    switch (event.key.toLowerCase()) {
        case 'f':
            playerAction('fold');
            break;
        case 'c':
            if (!raiseOpen) playerAction(amountToCall() > 0 ? 'call' : 'check');
            break;
        case 'r':
            if (raiseOpen) confirmRaise();
            else showRaiseControls();
            break;
        case 'escape':
            if (raiseOpen) hideRaiseControls();
            break;
    }
});
