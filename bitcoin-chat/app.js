// API_BASE = `${API_ORIGIN}/api/bitcoin`. See /shared/api-base.js — for an
// uncommon dev setup where the static site is served separately from FastAPI,
// set `window.PALMER_API_ORIGIN = 'http://localhost:8000'` before this script.
const API_BASE = ((typeof window !== 'undefined' && typeof window.API_ORIGIN === 'string')
    ? window.API_ORIGIN
    : '') + '/api/bitcoin';

const nodeStatus = document.getElementById('nodeStatus');
const demoNotice = document.getElementById('demoNotice');
const lookupToggle = document.getElementById('lookupToggle');
const rangeSwitch = document.getElementById('rangeSwitch');
const priceValueEl = document.getElementById('priceValue');
const priceChangeEl = document.getElementById('priceChange');
const priceRangeMetaEl = document.getElementById('priceRangeMeta');
const chartNoteEl = document.getElementById('chartNote');
const blocksStrip = document.getElementById('blocksStrip');
const tiles = {
    chainValue: document.getElementById('chainTileValue'),
    chainCaption: document.getElementById('chainTileCaption'),
    feeValue: document.getElementById('feeTileValue'),
    feeCaption: document.getElementById('feeTileCaption'),
    mempoolValue: document.getElementById('mempoolTileValue'),
    mempoolCaption: document.getElementById('mempoolTileCaption'),
    supplyValue: document.getElementById('supplyTileValue'),
    supplyCaption: document.getElementById('supplyTileCaption'),
    difficultyValue: document.getElementById('difficultyTileValue'),
    difficultyCaption: document.getElementById('difficultyTileCaption'),
};
const explorerEls = {
    drawer: document.getElementById('explorerDrawer'),
    form: document.getElementById('explorerSearchForm'),
    input: document.getElementById('explorerInput'),
    type: document.getElementById('explorerType'),
    status: document.getElementById('explorerStatus'),
    result: document.getElementById('explorerResult'),
};

const RANGE_STORAGE_KEY = 'bitcoinDashRange';
// A simple 1-input, 2-output segwit payment is ~140 vB; used to translate
// fee rates into an approximate dollar cost in the fee tile.
const TYPICAL_TX_VBYTES = 140;
const HALVING_INTERVAL = 210000;
const TOTAL_SUPPLY_BTC = 21000000;
const RANGES = ['1d', '1w', '1m', '3m', '1y', '5y'];
const RANGE_LABELS = {
    '1d': 'past 24h',
    '1w': 'past week',
    '1m': 'past month',
    '3m': 'past 3 months',
    '1y': 'past year',
    '5y': 'past 5 years',
};
const MONO_STACK = '"SFMono-Regular", ui-monospace, Menlo, Consolas, monospace';

let activeRange = readStoredRange();
let priceChartInstance = null;
let supplyChartInstance = null;
let feeChartInstance = null;
let livePriceUsd = null;
const chartCache = {};
const BITCOIN_ADDRESS_RE = /^(?:bc1[ac-hj-np-z02-9]{11,71}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/i;

function setNodeStatus(text, state = 'live') {
    const dot = document.createElement('span');
    dot.className = `status-dot${state === 'live' ? '' : ` ${state}`}`;
    dot.setAttribute('aria-hidden', 'true');
    nodeStatus.replaceChildren(dot, document.createTextNode(text));
}

async function fetchJson(url, options = {}) {
    const response = await fetch(url, {
        credentials: 'include',
        ...options,
    });
    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.detail || `Request failed with ${response.status}`);
    }
    return response.json();
}

function formatInteger(value) {
    if (value === null || value === undefined || value === '') return '--';
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString() : String(value);
}

function formatUsd(value, { compact = false } = {}) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '--';
    if (compact && Math.abs(n) >= 1000) {
        return `$${(n / 1000).toFixed(Math.abs(n) < 10000 ? 1 : 0)}k`;
    }
    return `$${n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 2 : 0 })}`;
}

function formatBtc(value) {
    if (value === null || value === undefined || value === '') return '--';
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value);
    return `${n.toFixed(n < 0.01 ? 8 : 4)} BTC`;
}

function formatSignedBtc(value) {
    if (value === null || value === undefined || value === '') return '--';
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value);
    if (n === 0) return '0.00000000 BTC';
    const sign = n > 0 ? '+' : '-';
    return `${sign}${Math.abs(n).toFixed(Math.abs(n) < 0.01 ? 8 : 4)} BTC`;
}

function formatTimestamp(value) {
    if (!value) return '--';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    });
}

function relativeMinutes(value) {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    const minutes = Math.round((Date.now() - date.getTime()) / 60000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    return `${hours}h ago`;
}

function shortHash(value, left = 10, right = 8) {
    if (!value) return '--';
    const text = String(value);
    if (text.length <= left + right + 3) return text;
    return `${text.slice(0, left)}...${text.slice(-right)}`;
}

// Cumulative coins issued after `height` blocks, walking the halving
// schedule (50 BTC, then 25, then 12.5, ...).
function issuedSupplyBtc(height) {
    if (!Number.isFinite(height) || height < 0) return null;
    let supply = 0;
    let subsidy = 50;
    let remaining = height + 1;
    while (remaining > 0 && subsidy > 1e-9) {
        const blocksInEpoch = Math.min(remaining, HALVING_INTERVAL);
        supply += blocksInEpoch * subsidy;
        remaining -= blocksInEpoch;
        subsidy /= 2;
    }
    return supply;
}

function feeBusynessLabel(satsVb) {
    if (satsVb < 5) return 'very cheap';
    if (satsVb < 20) return 'cheap';
    if (satsVb < 80) return 'typical';
    return 'busy';
}

/* ---------------- Price chart ---------------- */

function readStoredRange() {
    try {
        const stored = localStorage.getItem(RANGE_STORAGE_KEY);
        if (stored && RANGES.includes(stored)) return stored;
    } catch { /* ignore */ }
    return '1m';
}

function formatChartLabel(unixSeconds, range) {
    const date = new Date(unixSeconds * 1000);
    if (range === '1d') {
        return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    }
    if (range === '1w' || range === '1m' || range === '3m') {
        return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    }
    return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

function formatTooltipTime(unixSeconds, range) {
    const date = new Date(unixSeconds * 1000);
    if (range === '1d' || range === '1w' || range === '1m') {
        return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function renderChart(payload) {
    const canvas = document.getElementById('priceChart');
    if (!canvas) return;
    if (typeof Chart === 'undefined') {
        chartNoteEl.textContent = 'chart library failed to load';
        return;
    }

    const points = payload.points || [];
    const labels = points.map((point) => formatChartLabel(point[0], payload.range));
    const prices = points.map((point) => point[1]);
    const ctx = canvas.getContext('2d');

    if (priceChartInstance) {
        priceChartInstance.destroy();
    }

    const gradient = ctx.createLinearGradient(0, 0, 0, canvas.parentElement.clientHeight || 300);
    gradient.addColorStop(0, 'rgba(224, 124, 0, 0.12)');
    gradient.addColorStop(1, 'rgba(224, 124, 0, 0)');

    priceChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
            labels,
            datasets: [{
                data: prices,
                borderColor: '#e07c00',
                backgroundColor: gradient,
                borderWidth: 2,
                fill: true,
                tension: 0.25,
                pointRadius: 0,
                pointHoverRadius: 4,
                pointHoverBackgroundColor: '#e07c00',
                pointHoverBorderColor: '#fffdf8',
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { intersect: false, mode: 'index' },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: 'rgba(255, 253, 248, 0.97)',
                    borderColor: '#e3dccd',
                    borderWidth: 1,
                    titleColor: '#a39a87',
                    bodyColor: '#1f1a12',
                    titleFont: { family: MONO_STACK, size: 11 },
                    bodyFont: { family: MONO_STACK, size: 13 },
                    displayColors: false,
                    callbacks: {
                        title: (items) => formatTooltipTime(points[items[0].dataIndex][0], payload.range),
                        label: (item) => `$${Number(item.parsed.y).toLocaleString('en-US', { maximumFractionDigits: 2 })}`,
                    },
                },
            },
            scales: {
                x: {
                    grid: { display: false },
                    border: { color: '#d9d1bf' },
                    ticks: {
                        color: '#a39a87',
                        font: { family: MONO_STACK, size: 10 },
                        maxTicksLimit: (canvas.parentElement.clientWidth || 600) < 500 ? 4 : 6,
                        maxRotation: 0,
                        autoSkip: true,
                    },
                },
                y: {
                    position: 'right',
                    grid: { color: '#eee8da' },
                    border: { display: false },
                    ticks: {
                        color: '#a39a87',
                        font: { family: MONO_STACK, size: 10 },
                        maxTicksLimit: 5,
                        callback: (value) => formatUsd(value, { compact: true }),
                    },
                },
            },
        },
    });
}

const SUPPLY_BTC_COLOR = '#e07c00';
const SUPPLY_M2_COLOR = '#5b7152';

const SUPPLY_RANGE_STORAGE_KEY = 'bitcoinDashSupplyRange';
const SUPPLY_RANGE_YEARS = { '1y': 1, '5y': 5, '10y': 10, all: null };
const supplyRangeSwitch = document.getElementById('supplyRangeSwitch');
let supplyPayload = null;
let activeSupplyRange = readStoredSupplyRange();

function readStoredSupplyRange() {
    try {
        const stored = localStorage.getItem(SUPPLY_RANGE_STORAGE_KEY);
        if (stored in SUPPLY_RANGE_YEARS) return stored;
    } catch { /* ignore */ }
    return 'all';
}

function formatSigned(value, unitPrefix, unitSuffix, digits = 2) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '--';
    const abs = Math.abs(n);
    let text;
    if (abs >= 1e12) text = `${+(abs / 1e12).toFixed(digits)}T`;
    else if (abs >= 1e9) text = `${+(abs / 1e9).toFixed(digits)}B`;
    else if (abs >= 1e6) text = `${+(abs / 1e6).toFixed(digits)}M`;
    else if (abs >= 1e3) text = `${+(abs / 1e3).toFixed(digits === 0 ? 0 : 1)}k`;
    else text = `${Math.round(abs)}`;
    const sign = n > 0 ? '+' : n < 0 ? '−' : '';
    return `${sign}${unitPrefix}${text}${unitSuffix}`;
}

const formatBtcAdded = (value, digits) => formatSigned(value, '', ' BTC', digits);
const formatUsdAdded = (value, digits) => formatSigned(value, '$', '', digits);

// Slice the monthly series to the range and re-base both lines so each
// starts at zero: the values become "added since the start of the range".
function supplyWindow(points, range) {
    const years = SUPPLY_RANGE_YEARS[range];
    let start = 0;
    if (years) {
        const now = new Date();
        const cutoff = new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), 1));
        const found = points.findIndex((point) => point.t * 1000 >= cutoff.getTime());
        start = found === -1 ? 0 : found;
    }
    const slice = points.slice(start);
    const btcBase = slice[0]?.btc ?? 0;
    const m2Base = slice.find((point) => point.m2_usd !== null)?.m2_usd ?? null;
    const pct = (delta, base) => (delta === null || !base ? null : (delta / base) * 100);
    return slice.map((point) => {
        const btc = point.btc - btcBase;
        const m2 = point.m2_usd === null || m2Base === null ? null : point.m2_usd - m2Base;
        return { t: point.t, btc, m2, btcPct: pct(btc, btcBase), m2Pct: pct(m2, m2Base) };
    });
}

// Bitcoin's "All" range starts from the first 50 coins, where percent change
// runs into the millions; leave those off rather than print a silly number.
function formatPctChange(value) {
    const n = Number(value);
    if (value === null || !Number.isFinite(n) || Math.abs(n) >= 10000) return '';
    const sign = n > 0 ? '+' : n < 0 ? '−' : '';
    return `${sign}${Math.abs(n).toFixed(Math.abs(n) < 10 ? 1 : 0)}%`;
}

function setSupplyLegendValue(id, amount, pct) {
    const el = document.getElementById(id);
    el.textContent = amount;
    const pctText = formatPctChange(pct);
    if (pctText) {
        const pctEl = document.createElement('span');
        pctEl.className = 'supply-pct';
        pctEl.textContent = pctText;
        el.append(' ', pctEl);
    }
}

function lastValue(points, key) {
    for (let i = points.length - 1; i >= 0; i -= 1) {
        if (points[i][key] !== null) return points[i][key];
    }
    return null;
}

// Pick axis bounds so both zero lines sit at the same height, even when
// one series dips below its starting value.
function alignedZeroBounds(btcValues, m2Values) {
    const extent = (values) => {
        const finite = values.filter((v) => v !== null && Number.isFinite(v));
        return { min: Math.min(0, ...finite), max: Math.max(0, ...finite) || 1 };
    };
    const btc = extent(btcValues);
    const m2 = extent(m2Values);
    const below = Math.max(-btc.min / btc.max, -m2.min / m2.max);
    return {
        btc: { min: -below * btc.max, max: btc.max },
        m2: { min: -below * m2.max, max: m2.max },
    };
}

// Bounds from alignedZeroBounds are rarely round numbers, so place ticks
// ourselves on a round step (1, 2, 2.5 or 5 x 10^n) that includes zero.
function roundStepTicks(axis) {
    const target = (axis.max - axis.min) / 4;
    if (!(target > 0)) return;
    const magnitude = 10 ** Math.floor(Math.log10(target));
    const step = [1, 2, 2.5, 5, 10]
        .map((m) => m * magnitude)
        .reduce((best, c) => (Math.abs(Math.log(c / target)) < Math.abs(Math.log(best / target)) ? c : best));
    const ticks = [];
    for (let k = Math.ceil(axis.min / step); k * step <= axis.max + step * 1e-9; k += 1) {
        ticks.push({ value: k * step });
    }
    axis.ticks = ticks;
}

function supplyAxis(position, color, callback, gridColor, bounds) {
    return {
        position,
        ...bounds,
        afterBuildTicks: roundStepTicks,
        grid: gridColor ? { color: gridColor } : { display: false },
        border: { display: false },
        ticks: {
            color,
            font: { family: MONO_STACK, size: 10 },
            autoSkip: false,
            callback,
        },
    };
}

function renderSupplyChart(payload, range) {
    const canvas = document.getElementById('supplyChart');
    const noteEl = document.getElementById('supplyNote');
    if (!canvas || typeof Chart === 'undefined') return;

    const points = supplyWindow(payload.points || [], range);
    setSupplyLegendValue('supplyBtcLast', formatBtcAdded(lastValue(points, 'btc')), lastValue(points, 'btcPct'));
    setSupplyLegendValue('supplyM2Last', formatUsdAdded(lastValue(points, 'm2')), lastValue(points, 'm2Pct'));
    noteEl.textContent = payload.source === 'demo'
        ? 'sample data — log in for live data'
        : (payload.warnings || [])[0] || '';

    if (supplyChartInstance) supplyChartInstance.destroy();
    const narrow = (canvas.parentElement.clientWidth || 600) < 500;
    const bounds = alignedZeroBounds(points.map((p) => p.btc), points.map((p) => p.m2));
    const monthly = range === '1y';
    const label = (t) => new Date(t * 1000).toLocaleDateString('en-US', monthly
        ? { month: 'short', year: '2-digit', timeZone: 'UTC' }
        : { year: 'numeric', timeZone: 'UTC' });
    // Multi-year ranges label each January, thinned to fit the width.
    const spanYears = points.length / 12;
    const yearStride = Math.max(1, Math.ceil(spanYears / (narrow ? 4 : 8)));
    const yearTick = (value, index) => {
        const date = new Date(points[index].t * 1000);
        return date.getUTCMonth() === 0 && date.getUTCFullYear() % yearStride === 0
            ? date.getUTCFullYear()
            : null;
    };

    supplyChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
            labels: points.map((point) => label(point.t)),
            datasets: [
                {
                    label: 'Bitcoin supply',
                    data: points.map((point) => point.btc),
                    yAxisID: 'btc',
                    borderColor: SUPPLY_BTC_COLOR,
                    borderWidth: 2,
                    tension: 0.2,
                    pointRadius: 0,
                    pointHoverRadius: 4,
                    pointHoverBackgroundColor: SUPPLY_BTC_COLOR,
                    pointHoverBorderColor: '#fffdf8',
                },
                {
                    label: 'US M2',
                    data: points.map((point) => point.m2),
                    yAxisID: 'm2',
                    borderColor: SUPPLY_M2_COLOR,
                    borderWidth: 2,
                    tension: 0.2,
                    pointRadius: 0,
                    pointHoverRadius: 4,
                    pointHoverBackgroundColor: SUPPLY_M2_COLOR,
                    pointHoverBorderColor: '#fffdf8',
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { intersect: false, mode: 'index' },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: 'rgba(255, 253, 248, 0.97)',
                    borderColor: '#e3dccd',
                    borderWidth: 1,
                    titleColor: '#a39a87',
                    bodyColor: '#1f1a12',
                    titleFont: { family: MONO_STACK, size: 11 },
                    bodyFont: { family: MONO_STACK, size: 13 },
                    boxWidth: 8,
                    boxHeight: 8,
                    callbacks: {
                        title: (items) => new Date(points[items[0].dataIndex].t * 1000)
                            .toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }),
                        label: (item) => {
                            const point = points[item.dataIndex];
                            const isBtc = item.dataset.yAxisID === 'btc';
                            const amount = isBtc ? formatBtcAdded(item.parsed.y) : `${formatUsdAdded(item.parsed.y)} M2`;
                            const pctText = formatPctChange(isBtc ? point.btcPct : point.m2Pct);
                            return ` ${amount}${pctText ? ` (${pctText})` : ''}`;
                        },
                    },
                },
            },
            scales: {
                x: {
                    grid: { display: false },
                    border: { color: '#d9d1bf' },
                    ticks: {
                        color: '#a39a87',
                        font: { family: MONO_STACK, size: 10 },
                        maxRotation: 0,
                        ...(monthly
                            ? { maxTicksLimit: narrow ? 4 : 7, autoSkip: true }
                            : { autoSkip: false, callback: yearTick }),
                    },
                },
                btc: supplyAxis('left', SUPPLY_BTC_COLOR, (value) => formatSigned(value, '', '', 1), '#eee8da', bounds.btc),
                m2: supplyAxis('right', SUPPLY_M2_COLOR, (value) => formatUsdAdded(value, 1), null, bounds.m2),
            },
        },
    });
}

function setSupplyRange(range) {
    activeSupplyRange = range;
    try { localStorage.setItem(SUPPLY_RANGE_STORAGE_KEY, range); } catch { /* ignore */ }
    supplyRangeSwitch?.querySelectorAll('button[data-supply-range]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.supplyRange === range));
    });
    if (supplyPayload) renderSupplyChart(supplyPayload, range);
}

function wireSupplyRangeSwitch() {
    supplyRangeSwitch?.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-supply-range]');
        if (button) setSupplyRange(button.dataset.supplyRange);
    });
}

const FEE_TYPICAL_COLOR = '#e07c00';
const FEE_PRIORITY_COLOR = '#7a7264';

function formatSatsVb(value) {
    const n = Number(value);
    return Number.isFinite(n) ? `${n.toFixed(n < 10 ? 2 : 1)} sat/vB` : '--';
}

function typicalSendUsd(satsVb, btcUsd) {
    const rate = Number(satsVb);
    const usd = Number(btcUsd);
    if (!Number.isFinite(rate) || !Number.isFinite(usd) || !usd) return null;
    return (rate * TYPICAL_TX_VBYTES * usd) / 1e8;
}

function formatSendUsd(value) {
    if (value === null) return '';
    return `~$${value.toFixed(value < 10 ? 2 : 0)}`;
}

function renderFeeChart(payload) {
    const canvas = document.getElementById('feeChart');
    if (!canvas || typeof Chart === 'undefined') return;

    const points = payload.points || [];
    const last = points[points.length - 1] || {};
    const typicalCost = formatSendUsd(typicalSendUsd(last.median, last.btc_usd ?? livePriceUsd));
    document.getElementById('feeTypicalLast').textContent =
        `${formatSatsVb(last.median)}${typicalCost ? ` · ${typicalCost}` : ''}`;
    document.getElementById('feePriorityLast').textContent = formatSatsVb(last.priority);
    document.getElementById('feeNote').textContent = payload.source === 'demo'
        ? 'sample data — log in for live data'
        : (payload.warnings || [])[0] || '';

    if (feeChartInstance) feeChartInstance.destroy();
    const narrow = (canvas.parentElement.clientWidth || 600) < 500;
    const line = (color, dashed) => ({
        borderColor: color,
        borderWidth: dashed ? 1.5 : 2,
        borderDash: dashed ? [4, 3] : [],
        tension: 0.3,
        pointRadius: 0,
        pointHoverRadius: 4,
        pointHoverBackgroundColor: color,
        pointHoverBorderColor: '#fffdf8',
    });

    feeChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
            labels: points.map((point) => new Date(point.t * 1000)
                .toLocaleDateString('en-US', { month: 'short', day: 'numeric' })),
            datasets: [
                { label: 'Typical', data: points.map((point) => point.median), ...line(FEE_TYPICAL_COLOR, false) },
                { label: 'Priority', data: points.map((point) => point.priority), ...line(FEE_PRIORITY_COLOR, true) },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { intersect: false, mode: 'index' },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: 'rgba(255, 253, 248, 0.97)',
                    borderColor: '#e3dccd',
                    borderWidth: 1,
                    titleColor: '#a39a87',
                    bodyColor: '#1f1a12',
                    titleFont: { family: MONO_STACK, size: 11 },
                    bodyFont: { family: MONO_STACK, size: 13 },
                    boxWidth: 8,
                    boxHeight: 8,
                    callbacks: {
                        title: (items) => new Date(points[items[0].dataIndex].t * 1000)
                            .toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric' }),
                        label: (item) => {
                            const point = points[item.dataIndex];
                            const cost = formatSendUsd(typicalSendUsd(item.parsed.y, point.btc_usd));
                            return ` ${item.dataset.label} ${formatSatsVb(item.parsed.y)}${cost ? ` (${cost})` : ''}`;
                        },
                    },
                },
            },
            scales: {
                x: {
                    grid: { display: false },
                    border: { color: '#d9d1bf' },
                    ticks: {
                        color: '#a39a87',
                        font: { family: MONO_STACK, size: 10 },
                        maxTicksLimit: narrow ? 4 : 7,
                        maxRotation: 0,
                        autoSkip: true,
                    },
                },
                y: {
                    position: 'right',
                    beginAtZero: true,
                    grid: { color: '#eee8da' },
                    border: { display: false },
                    ticks: {
                        color: '#a39a87',
                        font: { family: MONO_STACK, size: 10 },
                        maxTicksLimit: 5,
                        callback: (value) => `${value}`,
                    },
                    title: {
                        display: true,
                        text: 'sat/vB',
                        color: '#a39a87',
                        font: { family: MONO_STACK, size: 10 },
                    },
                },
            },
        },
    });
}

async function loadFeeChart() {
    try {
        const payload = await fetchJson(`${API_BASE}/fees/history`);
        if (payload.error || !payload.points?.length) throw new Error(payload.error || 'no points');
        renderFeeChart(payload);
    } catch {
        const noteEl = document.getElementById('feeNote');
        if (noteEl) noteEl.textContent = 'Fee history is taking a break. Try again shortly.';
    }
}

async function loadSupplyChart() {
    try {
        const payload = await fetchJson(`${API_BASE}/supply/history`);
        if (!payload.points?.length) throw new Error('no points');
        supplyPayload = payload;
        setSupplyRange(activeSupplyRange);
    } catch {
        const noteEl = document.getElementById('supplyNote');
        if (noteEl) noteEl.textContent = 'Supply history is taking a break. Try again shortly.';
    }
}

function renderPriceHero(payload) {
    if (livePriceUsd === null && Number.isFinite(Number(payload.last))) {
        priceValueEl.textContent = formatUsd(payload.last);
    }
    const pct = Number(payload.change_pct);
    if (Number.isFinite(pct)) {
        priceChangeEl.textContent = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
        priceChangeEl.classList.toggle('up', pct >= 0);
        priceChangeEl.classList.toggle('down', pct < 0);
    } else {
        priceChangeEl.textContent = '—';
        priceChangeEl.classList.remove('up', 'down');
    }
    priceRangeMetaEl.textContent =
        `${RANGE_LABELS[payload.range]} · low ${formatUsd(payload.low)} · high ${formatUsd(payload.high)}`;
    chartNoteEl.textContent = payload.source === 'demo'
        ? 'sample data — log in for live prices'
        : '';
}

function setActiveRange(range) {
    activeRange = range;
    try { localStorage.setItem(RANGE_STORAGE_KEY, range); } catch { /* ignore */ }
    rangeSwitch?.querySelectorAll('button[data-range]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.range === range));
    });
}

async function loadChart(range) {
    setActiveRange(range);
    const ttlMs = range === '1d' ? 120000 : 600000;
    const cached = chartCache[range];
    let payload = cached && Date.now() - cached.at < ttlMs ? cached.payload : null;

    if (!payload) {
        try {
            payload = await fetchJson(`${API_BASE}/price/history?range=${range}`);
        } catch (error) {
            chartNoteEl.textContent = 'Live price history is taking a break. Try again shortly.';
            return;
        }
        if (payload.error || !payload.points?.length) {
            chartNoteEl.textContent = payload.error || 'price history unavailable right now';
            return;
        }
        chartCache[range] = { at: Date.now(), payload };
    }

    // Ignore stale responses if the user switched ranges mid-flight.
    if (activeRange !== range) return;
    renderChart(payload);
    renderPriceHero(payload);
}

function wireRangeSwitch() {
    rangeSwitch?.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-range]');
        if (!button || button.dataset.range === activeRange) return;
        loadChart(button.dataset.range);
        window.pgAnalytics?.track?.('bitcoin_chart_range', { range: button.dataset.range });
    });
}

async function refreshPrice() {
    try {
        const price = await fetchJson(`${API_BASE}/price`);
        const usd = Number(price?.usd);
        if (Number.isFinite(usd) && usd > 0) {
            livePriceUsd = usd;
            priceValueEl.textContent = formatUsd(usd);
        }
    } catch { /* hero falls back to the chart's last point */ }
}

/* ---------------- Metric tiles ---------------- */

function renderChainTile(block) {
    if (!block || block.error) {
        tiles.chainValue.textContent = '--';
        tiles.chainCaption.textContent = 'unavailable';
        return;
    }
    tiles.chainValue.textContent = formatInteger(block.height);
    const mined = relativeMinutes(block.time);
    tiles.chainCaption.textContent = mined ? `last block ${mined}` : '';
}

function renderFeeTile(mempool, price) {
    const fast = Number(mempool?.fee_estimates_sats_vb?.['2']);
    if (!mempool || mempool.error || !Number.isFinite(fast)) {
        tiles.feeValue.textContent = '--';
        tiles.feeCaption.textContent = 'unavailable';
        return;
    }
    const usd = Number(price?.usd);
    if (Number.isFinite(usd) && usd > 0) {
        const dollars = (fast * TYPICAL_TX_VBYTES * usd) / 1e8;
        tiles.feeValue.textContent = dollars < 10 ? `~$${dollars.toFixed(2)}` : `~$${Math.round(dollars)}`;
        tiles.feeCaption.textContent = `${fast.toFixed(fast < 10 ? 1 : 0)} sat/vB — ${feeBusynessLabel(fast)}`;
    } else {
        tiles.feeValue.textContent = `${fast.toFixed(fast < 10 ? 1 : 0)} sat/vB`;
        tiles.feeCaption.textContent = '';
    }
}

function renderMempoolTile(mempool) {
    if (!mempool || mempool.error) {
        tiles.mempoolValue.textContent = '--';
        tiles.mempoolCaption.textContent = 'unavailable';
        return;
    }
    tiles.mempoolValue.textContent = formatInteger(mempool.tx_count);
    const vsize = Number(mempool.virtual_size_vb);
    tiles.mempoolCaption.textContent = Number.isFinite(vsize) && vsize > 0
        ? `~${Math.round(vsize / 1e6)} vMB`
        : '';
}

function renderSupplyTile(block) {
    const height = Number(block?.height);
    const supply = issuedSupplyBtc(height);
    if (!block || block.error || supply === null) {
        tiles.supplyValue.textContent = '--';
        tiles.supplyCaption.textContent = 'unavailable';
        return;
    }
    tiles.supplyValue.textContent = `${((supply / TOTAL_SUPPLY_BTC) * 100).toFixed(1)}%`;
    const nextHalving = (Math.floor(height / HALVING_INTERVAL) + 1) * HALVING_INTERVAL;
    const remainingDays = Math.round(((nextHalving - height) * 600) / 86400);
    tiles.supplyCaption.textContent =
        `next halving in ~${remainingDays.toLocaleString()} days`;
}

function renderDifficultyTile(diff) {
    const change = Number(diff?.difficulty_change_percent);
    if (!diff || diff.error || !Number.isFinite(change)) {
        tiles.difficultyValue.textContent = '--';
        tiles.difficultyValue.classList.remove('up', 'down');
        tiles.difficultyCaption.textContent = 'unavailable';
        return;
    }
    tiles.difficultyValue.textContent = `${change >= 0 ? '+' : ''}${change.toFixed(1)}%`;
    tiles.difficultyValue.classList.toggle('up', change >= 0);
    tiles.difficultyValue.classList.toggle('down', change < 0);
    const progress = Number(diff.progress_percent);
    tiles.difficultyCaption.textContent = Number.isFinite(progress)
        ? `${Math.round(progress)}% to next retarget`
        : '';
}

function renderBlocksStrip(payload) {
    if (!blocksStrip) return;
    if (!payload || payload.error || !payload.blocks?.length) {
        const empty = document.createElement('p');
        empty.className = 'blocks-empty';
        empty.textContent = 'recent blocks unavailable right now';
        blocksStrip.replaceChildren(empty);
        return;
    }

    blocksStrip.replaceChildren(...payload.blocks.map((block) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'block-card';
        card.title = `Inspect block ${block.height}`;

        const height = document.createElement('span');
        height.className = 'block-height';
        height.textContent = `#${formatInteger(block.height)}`;

        const meta = document.createElement('span');
        meta.className = 'block-meta';
        meta.textContent = `${relativeMinutes(block.time) || '--'} · ${formatInteger(block.tx_count)} tx`;

        const meta2 = document.createElement('span');
        meta2.className = 'block-meta';
        const fee = Number(block.median_fee_sats_vb);
        const feeText = Number.isFinite(fee) ? `~${fee.toFixed(fee < 10 ? 1 : 0)} sat/vB` : '';
        meta2.textContent = [feeText, block.pool].filter(Boolean).join(' · ') || ' ';

        card.append(height, meta, meta2);
        card.addEventListener('click', () => {
            setDrawerOpen(true);
            if (explorerEls.input) explorerEls.input.value = String(block.height);
            if (explorerEls.type) explorerEls.type.value = 'block';
            lookupExplorer(String(block.height), 'block');
        });
        return card;
    }));
}

async function refreshDashboard() {
    const [blockResult, mempoolResult, priceResult, difficultyResult, blocksResult] = await Promise.allSettled([
        fetchJson(`${API_BASE}/block/latest`),
        fetchJson(`${API_BASE}/mempool/summary`),
        fetchJson(`${API_BASE}/price`),
        fetchJson(`${API_BASE}/difficulty`),
        fetchJson(`${API_BASE}/blocks/recent?limit=10`),
    ]);
    // A refresh that fails keeps the numbers already on screen: one dropped
    // request every two minutes shouldn't blank a tile that was fine.
    const fresh = (result, key) => {
        if (result.status === 'fulfilled' && result.value && !result.value.error) {
            lastDashboard[key] = result.value;
        }
        return lastDashboard[key] || (result.status === 'fulfilled' ? result.value : null);
    };
    const block = fresh(blockResult, 'block');
    const mempool = fresh(mempoolResult, 'mempool');
    const price = fresh(priceResult, 'price');
    const difficulty = fresh(difficultyResult, 'difficulty');
    const blocks = fresh(blocksResult, 'blocks');
    renderChainTile(block);
    renderFeeTile(mempool, price);
    renderMempoolTile(mempool);
    renderSupplyTile(block);
    renderDifficultyTile(difficulty);
    renderBlocksStrip(blocks);
}
const lastDashboard = {};

/* ---------------- Explorer ---------------- */

function explorerSetStatus(message, isError = false) {
    if (!explorerEls.status) return;
    explorerEls.status.textContent = message || '';
    explorerEls.status.classList.toggle('is-error', Boolean(isError));
}

function statRow(label, value) {
    const row = document.createElement('div');
    row.className = 'stat-row';
    const labelEl = document.createElement('span');
    labelEl.textContent = label;
    const valueEl = document.createElement('strong');
    valueEl.textContent = value ?? '--';
    row.append(labelEl, valueEl);
    return row;
}

function appendWarnings(parent, warnings) {
    if (!Array.isArray(warnings) || !warnings.length) return;
    const list = document.createElement('div');
    list.className = 'warning-list';
    warnings.slice(0, 2).forEach((warning) => {
        const item = document.createElement('span');
        item.textContent = warning;
        list.appendChild(item);
    });
    parent.appendChild(list);
}

function renderExplorerResult(kind, data) {
    if (!explorerEls.result) return;
    explorerEls.result.hidden = false;
    explorerEls.result.replaceChildren();

    const heading = document.createElement('div');
    heading.className = 'result-heading';
    const title = document.createElement('h3');
    title.textContent = kind === 'tx' ? 'Transaction' : kind === 'address' ? 'Address' : 'Block';
    heading.append(title);

    const body = document.createElement('div');
    body.className = 'result-body';
    if (!data || data.error) {
        body.appendChild(statRow('Error', data?.error || 'Lookup failed.'));
        appendWarnings(body, data?.warnings);
        explorerEls.result.append(heading, body);
        return;
    }

    if (kind === 'tx') {
        body.append(
            statRow('Txid', shortHash(data.txid, 12, 12)),
            statRow('Status', data.confirmed ? `${formatInteger(data.confirmations)} confirmations` : 'Unconfirmed'),
            statRow('Block', data.block_height ? formatInteger(data.block_height) : '--'),
            statRow('Inputs / outputs', `${formatInteger(data.input_count)} / ${formatInteger(data.output_count)}`),
            statRow('Total output', formatBtc(data.total_output_btc)),
            statRow('Fee rate', data.fee_rate_sats_vb == null ? '--' : `${Number(data.fee_rate_sats_vb).toFixed(2)} sats/vB`),
            statRow('Source', data.source || '--')
        );
    } else if (kind === 'address') {
        body.append(
            statRow('Address', shortHash(data.address, 14, 12)),
            statRow('Confirmed balance', formatBtc(data.confirmed_balance_btc)),
            statRow('Unconfirmed delta', formatSignedBtc(data.unconfirmed_delta_btc)),
            statRow('Total balance', formatBtc(data.total_balance_btc)),
            statRow('Transactions', `${formatInteger(data.chain_tx_count)} confirmed / ${formatInteger(data.mempool_tx_count)} mempool`),
            statRow('UTXOs', `${formatInteger(data.utxo_count)} current, ${formatInteger(data.utxos_returned)} shown`),
            statRow('Source', data.source || '--')
        );
        appendUtxos(body, data.utxos);
    } else {
        body.append(
            statRow('Height', formatInteger(data.height)),
            statRow('Tx count', formatInteger(data.tx_count)),
            statRow('Mined', formatTimestamp(data.time)),
            statRow('Subsidy', formatBtc(data.subsidy_btc)),
            statRow('Hash', shortHash(data.hash, 12, 12)),
            statRow('Source', data.source || '--')
        );
    }
    appendWarnings(body, data.warnings);
    explorerEls.result.append(heading, body);
}

function appendUtxos(parent, utxos) {
    if (!Array.isArray(utxos) || !utxos.length) return;
    const section = document.createElement('div');
    section.className = 'utxo-list';
    const heading = document.createElement('div');
    heading.className = 'utxo-list-heading';
    heading.textContent = 'Current UTXOs';
    section.appendChild(heading);
    utxos.slice(0, 10).forEach((utxo) => {
        const row = document.createElement('div');
        row.className = 'utxo-row';
        const main = document.createElement('span');
        main.textContent = `${shortHash(utxo.txid, 8, 6)}:${utxo.vout ?? 0}`;
        const value = document.createElement('strong');
        value.textContent = formatBtc(utxo.value_btc);
        const meta = document.createElement('span');
        meta.textContent = utxo.confirmed
            ? `${formatInteger(utxo.confirmations)} conf${utxo.block_height ? ` · #${formatInteger(utxo.block_height)}` : ''}`
            : 'Unconfirmed';
        row.append(main, value, meta);
        section.appendChild(row);
    });
    parent.appendChild(section);
}

function inferLookupType(value, selected) {
    if (selected === 'block' || selected === 'tx' || selected === 'address') return selected;
    if (/^\d+$/.test(value)) return 'block';
    if (BITCOIN_ADDRESS_RE.test(value)) return 'address';
    if (/^[a-fA-F0-9]{64}$/.test(value)) return 'tx';
    return null;
}

async function lookupExplorer(value, selectedType) {
    const query = value.trim();
    if (!query) {
        explorerSetStatus('Enter a block height, block hash, transaction id, or Bitcoin address.', true);
        return;
    }
    const type = inferLookupType(query, selectedType);
    if (!type) {
        explorerSetStatus('Use a block height, 64-character hash, transaction id, or Bitcoin address.', true);
        return;
    }

    const loadingText = type === 'tx'
        ? 'Looking up transaction...'
        : type === 'address'
            ? 'Looking up address and UTXOs...'
            : 'Looking up block...';
    explorerSetStatus(loadingText);
    try {
        const data = type === 'tx'
            ? await fetchJson(`${API_BASE}/tx/${encodeURIComponent(query)}`)
            : type === 'address'
                ? await fetchJson(`${API_BASE}/address/${encodeURIComponent(query)}?utxo_limit=25`)
                : await fetchJson(`${API_BASE}/block/${encodeURIComponent(query)}`);
        renderExplorerResult(type, data);
        explorerSetStatus(type === 'tx' ? 'Transaction loaded.' : type === 'address' ? 'Address loaded.' : 'Block loaded.');
        window.pgAnalytics?.track?.('bitcoin_explorer_lookup', { type });
    } catch (error) {
        renderExplorerResult(type, { error: error.message, warnings: [error.message] });
        explorerSetStatus(`Lookup failed: ${error.message}`, true);
        window.pgAnalytics?.track?.('bitcoin_explorer_failed', { type, message: error.message });
    }
}

function setDrawerOpen(open) {
    if (!explorerEls.drawer) return;
    explorerEls.drawer.hidden = !open;
    lookupToggle?.setAttribute('aria-expanded', String(open));
    if (open) {
        explorerEls.input?.focus();
    }
}

function wireExplorer() {
    if (!explorerEls.drawer) return;
    lookupToggle?.addEventListener('click', () => {
        setDrawerOpen(explorerEls.drawer.hidden);
    });
    document.addEventListener('keydown', (event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            setDrawerOpen(explorerEls.drawer.hidden);
        } else if (event.key === 'Escape' && !explorerEls.drawer.hidden) {
            setDrawerOpen(false);
        }
    });
    explorerEls.form?.addEventListener('submit', (event) => {
        event.preventDefault();
        lookupExplorer(explorerEls.input?.value || '', explorerEls.type?.value || 'auto');
    });
}

async function refreshStatus() {
    try {
        const status = await fetchJson(`${API_BASE}/status`);
        const liveSource = status.source === 'node' || status.source === 'mempool.space';
        if (demoNotice) {
            demoNotice.hidden = status.source !== 'demo';
        }
        const chain = status.chain || 'mainnet';
        const sync = status.initial_block_download ? 'syncing' : 'synced';
        const source = status.source === 'node'
            ? 'node online'
            : status.source === 'mempool.space'
                ? 'mempool.space online'
                : 'demo mode';
        setNodeStatus(`${source} · ${chain} · ${sync}`, liveSource ? 'live' : 'demo');
    } catch {
        setNodeStatus('bitcoin data unavailable', 'offline');
    }
}

wireRangeSwitch();
wireSupplyRangeSwitch();
wireExplorer();
refreshStatus();
refreshPrice();
loadChart(activeRange);
loadFeeChart();
loadSupplyChart();
refreshDashboard();
// Polling stops while the tab is hidden and catches up when it's shown.
setInterval(() => { if (!document.hidden) refreshDashboard(); }, 120000);
setInterval(() => { if (!document.hidden) refreshPrice(); }, 60000);
document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    refreshDashboard();
    refreshPrice();
});
