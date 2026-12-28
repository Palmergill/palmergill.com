const rules = window.CrapsRules;
const betNames = rules.BET_NAMES;
const casinoProfile = window.CasinoProfile || null;

// ── Game State ──
let balance = casinoProfile ? casinoProfile.getBankroll() : 1000;
let point = null;
let isComeOutRoll = true;
let lastBets = null;
let currentModalBet = null;
let currentOddsTarget = null;
let nextComeBetId = 1;
let isRolling = false; // bets are locked while the dice are out
let pendingRoll = null; // { timer, d1, d2 } for the dice in the air
let outcomeAnimationTimer = null;
let selectedChip = 5;
let rollHistory = [];

// Multiple Come/Don't Come bets: array of { id, point: null|number, amount: number, odds: number }
let comeBets = [];
let dontComeBets = [];

// All bet types (no longer includes come/dontCome)
let bets = {
    passLine: 0, dontPass: 0,
    any7: 0, anyCraps: 0, field: 0,
    craps2: 0, craps3: 0, craps12: 0, yo11: 0,
    hard4: 0, hard6: 0, hard8: 0, hard10: 0,
    place4: 0, place5: 0, place6: 0, place8: 0, place9: 0, place10: 0
};

// Odds bets for pass/don't pass only
let oddsBets = { passLine: 0, dontPass: 0 };

const dicePatterns = {
    1: [[2,2]], 2: [[1,1],[3,3]], 3: [[1,1],[2,2],[3,3]],
    4: [[1,1],[1,3],[3,1],[3,3]], 5: [[1,1],[1,3],[2,2],[3,1],[3,3]],
    6: [[1,1],[1,3],[2,1],[2,3],[3,1],[3,3]]
};

// ── UI: Balance ──
function updateBalance() {
    // Blackjack's 3:2 payouts can leave half dollars in the shared bankroll.
    document.getElementById('balance').textContent = '$' + balance.toLocaleString('en-US',
        { minimumFractionDigits: Number.isInteger(balance) ? 0 : 2 });
    if (casinoProfile) casinoProfile.setBankroll(balance);
}

function syncBalanceFromProfile() {
    if (!casinoProfile) return;
    const nextBalance = casinoProfile.getBankroll();
    if (nextBalance === balance) return;
    balance = nextBalance;
    updateBalance();
    updateAllDisplays();
}

function resetBankrollFromGame() {
    if (isRolling) return;
    // Bets go with the old bankroll; clearing them later must not add to the new one.
    emptyTable();
    if (casinoProfile) {
        casinoProfile.resetBankroll();
        syncBalanceFromProfile();
    } else {
        balance = 1000;
        updateBalance();
    }
    updateAllDisplays();
    setStatus('Bankroll reset to $1,000');
}

function setStatus(message) {
    const status = document.getElementById('gameStatus');
    if (status) status.textContent = message;
}

function formatNet(amount) {
    return (amount > 0 ? '+$' : '-$') + Math.abs(amount).toLocaleString();
}

// The roll's net stays beside the dice until the next roll.
function showRollNet(amount) {
    const el = document.getElementById('rollNet');
    el.textContent = amount === 0 ? '' : formatNet(amount);
    el.className = 'roll-net' + (amount === 0 ? '' : amount > 0 ? ' win' : ' loss');
}

function showOutcomeAnimation(amount) {
    const splash = document.getElementById('outcomeSplash');
    if (outcomeAnimationTimer) clearTimeout(outcomeAnimationTimer);
    outcomeAnimationTimer = null;
    splash.className = 'outcome';
    splash.textContent = '';
    if (amount === 0) return;

    splash.textContent = formatNet(amount);
    splash.offsetHeight; // restart the animation
    splash.classList.add(amount > 0 ? 'win' : 'loss', 'active');
    outcomeAnimationTimer = setTimeout(() => {
        splash.classList.remove('active');
        outcomeAnimationTimer = null;
    }, 1500);
}

function recordRoll(total, kind) {
    document.getElementById('rollTotal').textContent = total;
    rollHistory = [{ total, kind }, ...rollHistory].slice(0, 12);
    document.getElementById('rollHistory').replaceChildren(...rollHistory.map((roll) => {
        const item = document.createElement('li');
        item.textContent = roll.total;
        if (roll.kind) item.className = roll.kind;
        return item;
    }));
}

// ── UI: Dice ──
function buildDieFace(value) {
    const face = document.createElement('span');
    face.className = 'die-face face-' + value;
    // dicePatterns only covers 1–6; anything else renders a blank face.
    (dicePatterns[value] || []).forEach(([row, col]) => {
        const pip = document.createElement('i');
        pip.style.gridArea = row + ' / ' + col;
        face.appendChild(pip);
    });
    return face;
}

// Degrees that turn each face of the cube toward the player.
const FACE_TURNS = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };

function cubeTransform(value, spinX = 0, spinY = 0) {
    const [x, y] = FACE_TURNS[value] || [0, 0];
    // The leading tilt keeps a sliver of two sides in view, so it reads as a cube.
    return `rotateX(-14deg) rotateY(16deg) rotateX(${x + spinX}deg) rotateY(${y + spinY}deg)`;
}

function renderDie(dieId, value) {
    const die = document.getElementById(dieId);
    let cube = die.querySelector('.cube');
    if (!cube) {
        cube = document.createElement('span');
        cube.className = 'cube';
        for (let face = 1; face <= 6; face++) cube.appendChild(buildDieFace(face));
        die.appendChild(cube);
    }
    cube.style.transform = cubeTransform(value);
}

function renderMiniDice() {
    document.querySelectorAll('.mini-dice').forEach((el) => {
        el.replaceChildren(...el.dataset.dice.split(' ').map((value) => buildDieFace(Number(value))));
    });
}

function updatePhaseDisplay() {
    const puck = document.getElementById('puck');
    document.getElementById('phaseText').textContent = isComeOutRoll ? 'Come-out' : 'Point ' + point;
    puck.textContent = isComeOutRoll ? 'OFF' : 'ON';
    puck.className = 'puck ' + (isComeOutRoll ? 'off' : 'on');
}

// ── Props sheet (small screens; desktop shows the props on the felt) ──
function openCenterMenu() {
    document.getElementById('centerMenu').classList.add('open');
    document.getElementById('centerBoardBtn').setAttribute('aria-expanded', 'true');
}
function closeCenterMenu() {
    document.getElementById('centerMenu').classList.remove('open');
    document.getElementById('centerBoardBtn').setAttribute('aria-expanded', 'false');
}

function selectChip(amount) {
    selectedChip = Number(amount);
    document.querySelectorAll('.tray-chip').forEach((chip) => {
        const isSelected = Number(chip.dataset.chip) === selectedChip;
        chip.classList.toggle('selected', isSelected);
        chip.setAttribute('aria-checked', isSelected ? 'true' : 'false');
    });
}

function applyFlatBet(betType, amount) {
    if (betType === 'come') {
        comeBets.push({ id: nextComeBetId++, point: null, amount: amount, odds: 0 });
    } else if (betType === 'dontCome') {
        dontComeBets.push({ id: nextComeBetId++, point: null, amount: amount, odds: 0 });
    } else {
        bets[betType] += amount;
    }
    balance -= amount;
    updateBalance();
    updateAllDisplays();
    setStatus('Placed $' + amount + ' on ' + (betNames[betType] || (betType === 'come' ? 'Come' : "Don't Come")));
}

function placeSelectedChip(betType) {
    if (isRolling) return;
    if ((betType === 'come' || betType === 'dontCome') && isComeOutRoll) {
        setStatus('Come bets open after a point is set.');
        return;
    }
    if ((betType === 'passLine' || betType === 'dontPass') &&
            bets[betType] > 0 && canManageOdds(betType)) {
        openOddsModal(betType);
        return;
    }
    if (!canAddBet(betType)) {
        setStatus(betType === 'dontPass' ? "Don't Pass is closed until the next come-out" : 'Contract bets stay until resolved');
        return;
    }
    const chipAmount = getChipBetAmount(betType, selectedChip);
    const validationError = getBetValidationError(betType, chipAmount);
    if (validationError) {
        setStatus(validationError);
        openBetModal(betType);
        document.getElementById('betInput').value = chipAmount;
        document.getElementById('modalCurrentBet').textContent = validationError;
        return;
    }
    applyFlatBet(betType, chipAmount);
}

// ── Bet Modal ──
function openBetModal(betType) {
    // Block come/don't come on come-out
    if ((betType === 'come' || betType === 'dontCome') && isComeOutRoll) return;
    if ((betType === 'passLine' || betType === 'dontPass') &&
            bets[betType] > 0 && canManageOdds(betType)) {
        openOddsModal(betType);
        return;
    }

    currentModalBet = betType;
    currentOddsTarget = null;
    const isComeBet = (betType === 'come' || betType === 'dontCome');
    const name = isComeBet ? (betType === 'come' ? 'Come' : "Don't Come") : (betNames[betType] || betType);
    document.getElementById('modalTitle').textContent = name + ' Bet';

    const explain = document.getElementById('modalBetExplain');
    if (explain) {
        const info = BET_INFO[betType];
        if (info) {
            const edge = document.createElement('span');
            edge.className = 'edge';
            edge.textContent = `Pays ${info.payout} · House edge ${info.edge}`;
            explain.replaceChildren(edge);
        } else {
            explain.replaceChildren();
        }
    }
    const betInput = document.getElementById('betInput');
    betInput.value = '';
    betInput.placeholder = '0';
    betInput.min = getBetUnit(betType);
    betInput.step = getBetUnit(betType);

    // Show current bet info
    let info = '';
    if (isComeBet) {
        const arr = betType === 'come' ? comeBets : dontComeBets;
        if (arr.length > 0) {
            info = arr.length + ' active ' + name + ' bet' + (arr.length > 1 ? 's' : '');
        }
    } else {
        const current = bets[betType] || 0;
        const oddsAmt = oddsBets[betType] || 0;
        if (current > 0) {
            info = 'Current: $' + current;
            if (oddsAmt > 0) info += ' + $' + oddsAmt + ' odds';
        }
    }
    const unit = getBetUnit(betType);
    if (unit > 1 && unit !== 5) {
        info = (info ? info + ' · ' : '') + 'Use $' + unit + ' increments';
    }
    document.getElementById('modalCurrentBet').textContent = info;

    // Show remove button if there's a current bet (not for come/dontCome - those are managed via strip)
    const actionsDiv = document.getElementById('modalActions');
    const current = isComeBet ? 0 : (bets[betType] || 0);
    const canRemove = current > 0 && canClearBet(betType);
    if (current > 0 && canRemove) {
        actionsDiv.className = 'modal-actions three-col';
        actionsDiv.innerHTML = '<button class="btn" onclick="closeBetModal()">Cancel</button>' +
            '<button class="btn danger" onclick="removeBetFromModal()">Remove</button>' +
            '<button class="btn primary" onclick="confirmBet()">Add</button>';
    } else if (current > 0 && !canAddBet(betType)) {
        actionsDiv.className = 'modal-actions';
        actionsDiv.innerHTML = '<button class="btn" onclick="closeBetModal()">Done</button>';
    } else {
        actionsDiv.className = 'modal-actions';
        actionsDiv.innerHTML = '<button class="btn" onclick="closeBetModal()">Cancel</button>' +
            '<button class="btn primary" onclick="confirmBet()">Place Bet</button>';
    }

    document.getElementById('betModal').classList.add('active');
    setTimeout(() => document.getElementById('betInput').focus(), 100);
}

function setModalAmt(amt) {
    document.getElementById('betInput').value = currentModalBet ? getChipBetAmount(currentModalBet, Number(amt)) : amt;
}

function closeBetModal() {
    document.getElementById('betModal').classList.remove('active');
    currentModalBet = null;
    currentOddsTarget = null;
}

function getBetUnit(betType) {
    return rules.getBetUnit(betType);
}

function getChipBetAmount(betType, chipAmount) {
    const unit = getBetUnit(betType);
    if (chipAmount < unit) return chipAmount === 5 ? unit : chipAmount;
    return Math.floor(chipAmount / unit) * unit;
}

function getBetValidationError(betType, amount) {
    return rules.validateBetAmount(betType, amount, balance);
}

function confirmBet() {
    if (!currentModalBet || isRolling) return;
    if (!canAddBet(currentModalBet)) {
        setStatus('Contract bets stay until resolved');
        return;
    }
    const amt = Number(document.getElementById('betInput').value);
    const validationError = getBetValidationError(currentModalBet, amt);
    if (validationError) {
        document.getElementById('modalCurrentBet').textContent = validationError;
        setStatus(validationError);
        return;
    }

    if (currentModalBet === 'come') {
        comeBets.push({ id: nextComeBetId++, point: null, amount: amt, odds: 0 });
    } else if (currentModalBet === 'dontCome') {
        dontComeBets.push({ id: nextComeBetId++, point: null, amount: amt, odds: 0 });
    } else {
        bets[currentModalBet] += amt;
    }
    balance -= amt;
    updateBalance();
    updateAllDisplays();
    closeBetModal();
}

function removeBetFromModal() {
    if (!currentModalBet || isRolling) return;
    const bt = currentModalBet;
    if (!canClearBet(bt)) {
        setStatus('Contract bets stay until resolved');
        closeBetModal();
        return;
    }
    balance += bets[bt] + (oddsBets[bt] || 0);
    bets[bt] = 0;
    if (oddsBets[bt] !== undefined) oddsBets[bt] = 0;
    updateBalance();
    updateAllDisplays();
    closeBetModal();
}

// ── Odds ──
function getOddsPayout(p, isPass) {
    return rules.getOddsPayout(p, isPass);
}

function addOddsToBet(bet, multiplier, isPass = true) {
    const canAfford = rules.calculateOddsToAdd({
        point: bet?.point,
        amount: bet?.amount || 0,
        odds: bet?.odds || 0,
        balance,
        multiplier,
        isPass
    });
    if (!canAfford) return false;
    bet.odds += canAfford;
    balance -= canAfford;
    return true;
}

function getOddsContext(betType, betId = null) {
    if (betType === 'passLine' || betType === 'dontPass') {
        if (!point || bets[betType] <= 0) return null;
        return {
            betType: betType,
            betId: null,
            point: point,
            amount: bets[betType],
            odds: oddsBets[betType],
            label: betNames[betType]
        };
    }

    const arr = betType === 'dontCome' ? dontComeBets : comeBets;
    const bet = arr.find(b => b.id === betId);
    if (!bet || !bet.point || bet.amount <= 0) return null;
    return {
        betType: betType,
        betId: betId,
        point: bet.point,
        amount: bet.amount,
        odds: bet.odds,
        label: (betType === 'dontCome' ? 'DC ' : 'Come ') + bet.point
    };
}

function setOddsAmount(betType, betId, amount) {
    if (betType === 'passLine' || betType === 'dontPass') {
        oddsBets[betType] = amount;
        return true;
    }
    const arr = betType === 'dontCome' ? dontComeBets : comeBets;
    const bet = arr.find(b => b.id === betId);
    if (!bet) return false;
    bet.odds = amount;
    return true;
}

function canManageOdds(betType, betId = null) {
    return getOddsContext(betType, betId) !== null;
}

function isPassSide(betType) {
    return betType === 'passLine' || betType === 'come';
}

// What a multiplier (or 'max') would really add: legal increments, table max, balance.
function oddsToAdd(context, multiplier) {
    return rules.calculateOddsToAdd({
        point: context.point, amount: context.amount, odds: context.odds,
        balance, multiplier, isPass: isPassSide(context.betType)
    });
}

function getMaxOddsAmount(context) {
    return rules.getMaxOddsAmount(context.amount, context.point);
}

function openOddsModal(betType, betId = null) {
    if (isRolling) return;
    const context = getOddsContext(betType, betId);
    if (!context) {
        setStatus('Odds are available after a point is set');
        return;
    }

    currentModalBet = null;
    currentOddsTarget = { betType: betType, betId: betId };
    const maxOdds = getMaxOddsAmount(context);
    const remaining = Math.max(0, maxOdds - context.odds);
    const betInput = document.getElementById('betInput');
    betInput.value = '';
    betInput.min = 5;
    betInput.step = 5;
    betInput.placeholder = context.odds > 0 ? String(context.odds) : '0';

    document.getElementById('modalTitle').textContent = context.label + ' Odds';
    document.getElementById('modalBetExplain').replaceChildren(); // the last flat bet's payout
    document.getElementById('modalCurrentBet').textContent =
        'Bet $' + context.amount + ' on ' + context.point +
        ' · Odds $' + context.odds + ' / $' + maxOdds +
        (remaining > 0 ? ' · Can add $' + remaining : ' · Max odds');

    const actionsDiv = document.getElementById('modalActions');
    if (context.odds > 0) {
        actionsDiv.className = 'modal-actions three-col';
        actionsDiv.innerHTML = '<button class="btn" onclick="closeBetModal()">Cancel</button>' +
            '<button class="btn danger" onclick="removeOddsFromModal()">Remove Odds</button>' +
            '<button class="btn primary" onclick="addOddsFromModal()">Add Odds</button>';
    } else {
        actionsDiv.className = 'modal-actions';
        actionsDiv.innerHTML = '<button class="btn" onclick="closeBetModal()">Cancel</button>' +
            '<button class="btn primary" onclick="addOddsFromModal()">Add Odds</button>';
    }

    document.getElementById('betModal').classList.add('active');
    setTimeout(() => document.getElementById('betInput').focus(), 100);
}

function addOddsFromModal() {
    if (!currentOddsTarget || isRolling) return;
    const context = getOddsContext(currentOddsTarget.betType, currentOddsTarget.betId);
    if (!context) {
        closeBetModal();
        return;
    }

    const amount = Number(document.getElementById('betInput').value);
    if (!Number.isInteger(amount) || amount < 5) {
        document.getElementById('modalCurrentBet').textContent = 'Enter at least $5 in odds';
        setStatus('Enter at least $5 in odds');
        return;
    }

    const maxOdds = getMaxOddsAmount(context);
    const remaining = maxOdds - context.odds;
    const isPass = isPassSide(context.betType);
    const increment = rules.oddsIncrement(context.point, isPass);
    if (remaining < increment) {
        document.getElementById('modalCurrentBet').textContent = 'Odds are already maxed';
        setStatus('Odds are already maxed');
        return;
    }
    if (balance < increment) {
        document.getElementById('modalCurrentBet').textContent = 'Not enough balance';
        setStatus('Not enough balance');
        return;
    }

    const added = rules.legalOddsAmount({
        point: context.point,
        requested: amount,
        remaining,
        balance,
        isPass
    });
    if (!added) {
        const message = 'Use $' + increment + ' increments';
        document.getElementById('modalCurrentBet').textContent = message;
        setStatus(message);
        return;
    }
    setOddsAmount(context.betType, context.betId, context.odds + added);
    balance -= added;
    updateBalance();
    updateAllDisplays();
    setStatus('Added $' + added + ' odds to ' + context.label);
    closeBetModal();
}

function removeOddsFromModal() {
    if (!currentOddsTarget || isRolling) return;
    const context = getOddsContext(currentOddsTarget.betType, currentOddsTarget.betId);
    if (!context || context.odds <= 0) {
        setStatus('No odds to remove');
        closeBetModal();
        return;
    }

    const rawAmount = document.getElementById('betInput').value;
    const amount = rawAmount === '' ? context.odds : Number(rawAmount);
    if (!Number.isInteger(amount) || amount <= 0) {
        document.getElementById('modalCurrentBet').textContent = 'Enter an odds amount to remove';
        setStatus('Enter an odds amount to remove');
        return;
    }

    // Whatever stays up must still pay in whole dollars, or the payout rounds down.
    const increment = rules.oddsIncrement(context.point, isPassSide(context.betType));
    const left = Math.floor(Math.max(0, context.odds - amount) / increment) * increment;
    const removed = context.odds - left;
    setOddsAmount(context.betType, context.betId, left);
    balance += removed;
    updateBalance();
    updateAllDisplays();
    setStatus('Removed $' + removed + ' odds from ' + context.label);
    closeBetModal();
}

function takeMaxOdds(bt) {
    let pt;
    if (bt === 'passLine' || bt === 'dontPass') { pt = point; }
    if (!pt || bets[bt] === 0) return;
    const lineBet = { point: pt, amount: bets[bt], odds: oddsBets[bt] };
    if (addOddsToBet(lineBet, 'max', bt === 'passLine')) {
        oddsBets[bt] = lineBet.odds;
        updateBalance();
        updateAllDisplays();
    }
}

function takeMaxOddsComeBet(index, isDontCome) {
    const arr = isDontCome ? dontComeBets : comeBets;
    if (index < 0 || index >= arr.length) return;
    const bet = arr[index];
    if (addOddsToBet(bet, 'max', !isDontCome)) {
        updateBalance();
        updateAllDisplays();
    }
}

function takeMaxOddsAll() {
    if (isRolling) return;
    ['passLine', 'dontPass'].forEach(bt => takeMaxOdds(bt));
    comeBets.forEach((bet, i) => { if (bet.point) takeMaxOddsComeBet(i, false); });
    dontComeBets.forEach((bet, i) => { if (bet.point) takeMaxOddsComeBet(i, true); });
}

// Every line/come bet that currently has a point and can still take odds.
function getOddsEligibleBets() {
    return [
        getOddsContext('passLine'),
        getOddsContext('dontPass'),
        ...comeBets.map((bet) => getOddsContext('come', bet.id)),
        ...dontComeBets.map((bet) => getOddsContext('dontCome', bet.id))
    ].filter((context) => context && oddsToAdd(context, 'max') > 0);
}

// Custom odds: open the multiplier picker for each eligible bet, one at a time.
function openCustomOdds() {
    if (isRolling) return;
    const targets = getOddsEligibleBets();
    if (targets.length === 0) {
        setStatus('Odds are available after a point is set');
        return;
    }
    clearPendingPointPopups();
    targets.forEach((t) => showPointPopup(t.point, t.betType, t.betId));
}

// ── Clear Bets ──
function canClearBet(bt) {
    return !(bt === 'passLine' && !isComeOutRoll && bets.passLine > 0);
}

function canAddBet(bt) {
    // Once a point is set Don't Pass is the favorite, so no table lets you join it then.
    if (bt === 'dontPass' && !isComeOutRoll) return false;
    return canClearBet(bt);
}

function canClearComeBet(index, isDontCome) {
    const arr = isDontCome ? dontComeBets : comeBets;
    if (index < 0 || index >= arr.length) return false;
    const bet = arr[index];
    return isDontCome || !bet.point;
}

function hasLockedContractBets() {
    return (!isComeOutRoll && bets.passLine > 0) || comeBets.some(bet => bet.point);
}

function clearBet(bt) {
    if (isRolling) return;
    if (!canClearBet(bt)) {
        setStatus('Contract bets stay until resolved');
        return;
    }
    balance += bets[bt] + (oddsBets[bt] || 0);
    bets[bt] = 0;
    if (oddsBets[bt] !== undefined) oddsBets[bt] = 0;
    updateBalance();
    updateAllDisplays();
}

function clearComeBet(index, isDontCome) {
    if (isRolling) return;
    const arr = isDontCome ? dontComeBets : comeBets;
    if (index < 0 || index >= arr.length) return;
    if (!canClearComeBet(index, isDontCome)) {
        setStatus('Contract bets stay until resolved');
        return;
    }
    const bet = arr[index];
    balance += bet.amount + bet.odds;
    arr.splice(index, 1);
    updateBalance();
    updateAllDisplays();
}

function clearAllBets() {
    if (isRolling) return;
    clearPendingPointPopups();
    Object.keys(bets).forEach(bt => {
        if (canClearBet(bt)) {
            balance += bets[bt] + (oddsBets[bt] || 0);
            bets[bt] = 0;
            if (oddsBets[bt] !== undefined) oddsBets[bt] = 0;
        }
    });
    const lockedComeBets = [];
    comeBets.forEach(b => {
        if (b.point) lockedComeBets.push(b);
        else balance += b.amount + b.odds;
    });
    dontComeBets.forEach(b => { balance += b.amount + b.odds; });
    comeBets = lockedComeBets;
    dontComeBets = [];
    updateBalance();
    updateAllDisplays();
}

const BET_INFO = {
    passLine: { payout: "1:1", edge: "1.41%" },
    dontPass: { payout: "1:1", edge: "1.36%" },
    come: { payout: "1:1", edge: "1.41%" },
    dontCome: { payout: "1:1", edge: "1.36%" },
    field: { payout: "1:1 (2:1 on 2/12)", edge: "5.56%" },
    place4: { payout: "9:5", edge: "6.67%" },
    place5: { payout: "7:5", edge: "4.00%" },
    place6: { payout: "7:6", edge: "1.52%" },
    place8: { payout: "7:6", edge: "1.52%" },
    place9: { payout: "7:5", edge: "4.00%" },
    place10: { payout: "9:5", edge: "6.67%" },
    any7: { payout: "4:1", edge: "16.67%" },
    anyCraps: { payout: "7:1", edge: "11.11%" },
    craps2: { payout: "30:1", edge: "13.89%" },
    craps3: { payout: "15:1", edge: "11.11%" },
    craps12: { payout: "30:1", edge: "13.89%" },
    yo11: { payout: "15:1", edge: "11.11%" },
    hard4: { payout: "7:1", edge: "11.11%" },
    hard6: { payout: "9:1", edge: "9.09%" },
    hard8: { payout: "9:1", edge: "9.09%" },
    hard10: { payout: "7:1", edge: "11.11%" }
};

function repeatLastBets() {
    if (!lastBets || isRolling) return;
    if (hasLockedContractBets()) {
        setStatus('Repeat is available after contract bets resolve');
        return;
    }
    // Don't Come bets already on a number are still in play; leave them there.
    const riding = dontComeBets.filter((bet) => bet.point);
    dontComeBets = dontComeBets.filter((bet) => !bet.point);
    clearAllBets();
    dontComeBets = riding;

    let short = false;
    const afford = (amount) => {
        if (amount > balance) {
            short = true;
            return false;
        }
        balance -= amount;
        return true;
    };
    Object.entries(lastBets.bets).forEach(([bt, amount]) => {
        if (amount > 0 && canAddBet(bt) && afford(amount)) bets[bt] = amount;
    });
    // Come bets need a point to be on.
    if (!isComeOutRoll) {
        const fresh = (bet) => ({ id: nextComeBetId++, point: null, amount: bet.amount, odds: 0 });
        lastBets.comeBets.forEach((bet) => {
            if (afford(bet.amount)) comeBets.push(fresh(bet));
        });
        lastBets.dontComeBets.filter((bet) => !riding.some((other) => other.id === bet.id)).forEach((bet) => {
            if (afford(bet.amount)) dontComeBets.push(fresh(bet));
        });
    }
    updateBalance();
    updateAllDisplays();
    setStatus(short ? 'Not enough balance to repeat every bet' : 'Repeated your last bets');
}

// ── Display Updates ──
const PLACE_NUMBERS = [4, 5, 6, 8, 9, 10];
const CENTER_BETS = ['any7', 'anyCraps', 'craps2', 'craps3', 'craps12', 'yo11', 'hard4', 'hard6', 'hard8', 'hard10'];

function updateAllDisplays() {
    updatePhaseDisplay();

    document.getElementById('comeBtn').disabled = isComeOutRoll;
    document.getElementById('dontComeBtn').disabled = isComeOutRoll;
    // An existing Don't Pass bet stays clickable: that is how you lay odds on it.
    document.getElementById('dontPassBtn').disabled = !isComeOutRoll && bets.dontPass === 0;

    const centerTotal = CENTER_BETS.reduce((sum, bt) => sum + bets[bt], 0);
    document.getElementById('centerInfo').textContent = centerTotal > 0 ? ' $' + centerTotal.toLocaleString() : '';

    updateActiveBetsStrip();
    updateBoardChips();
    updateMaxOddsButton();
    updateRollButton();
}

// Chips on the felt take the color of the largest tray chip they cover.
function chipDenomination(amount) {
    return [500, 100, 25, 5].find((value) => amount >= value) || 1;
}

function formatChipAmount(amount) {
    return amount < 1000 ? '$' + amount : '$' + (Math.floor(amount / 100) / 10) + 'k';
}

function buildChip(amount, { tag = '', odds = false } = {}) {
    const chip = document.createElement('span');
    chip.className = 'chip board-chip' + (odds ? ' odds-chip' : '');
    chip.dataset.chip = chipDenomination(amount);
    chip.dataset.stack = amount >= 100 ? 3 : amount >= 25 ? 2 : 1;
    chip.textContent = formatChipAmount(amount);
    if (tag) {
        const label = document.createElement('b');
        label.textContent = tag;
        chip.appendChild(label);
    }
    return chip;
}

// Lay a row of chips on a bet zone. `slot` picks which edge of the zone it uses.
function addBoardChips(zoneId, chips, slot = '') {
    if (!chips.length) return;
    const row = document.createElement('span');
    row.className = 'board-chips' + (slot ? ' ' + slot : '');
    row.dataset.count = chips.length;
    row.setAttribute('aria-hidden', 'true');
    row.append(...chips);
    document.getElementById(zoneId).appendChild(row);
}

function flatAndOdds(amount, odds, tag) {
    if (amount <= 0) return [];
    return odds > 0 ? [buildChip(amount, { tag }), buildChip(odds, { odds: true })] : [buildChip(amount, { tag })];
}

function updateBoardChips() {
    document.querySelectorAll('.board-chips').forEach((el) => el.remove());

    addBoardChips('passLineBtn', flatAndOdds(bets.passLine, oddsBets.passLine));
    addBoardChips('dontPassBtn', flatAndOdds(bets.dontPass, oddsBets.dontPass));
    addBoardChips('fieldBoardBtn', flatAndOdds(bets.field, 0));
    CENTER_BETS.forEach((bt) => addBoardChips(bt + 'TileBtn', flatAndOdds(bets[bt], 0)));

    PLACE_NUMBERS.forEach((num) => {
        const zoneId = 'boardPlace' + num + 'Btn';
        document.getElementById(zoneId).classList.toggle('point-on', point === num);
        // As on a real table: Don't Come sits behind the number, Come and Place in front.
        addBoardChips(zoneId, dontComeBets.filter((bet) => bet.point === num)
            .flatMap((bet) => flatAndOdds(bet.amount, bet.odds, 'DC')), 'behind');
        addBoardChips(zoneId, [
            ...flatAndOdds(bets['place' + num], 0),
            ...comeBets.filter((bet) => bet.point === num).flatMap((bet) => flatAndOdds(bet.amount, bet.odds, 'C'))
        ]);
    });

    const waiting = (list) => list.filter((bet) => !bet.point).reduce((sum, bet) => sum + bet.amount, 0);
    addBoardChips('comeBtn', flatAndOdds(waiting(comeBets), 0));
    addBoardChips('dontComeBtn', flatAndOdds(waiting(dontComeBets), 0));
}

function buildBetPill(name, amount, odds, { onOdds, onClear }) {
    const pill = document.createElement('div');
    pill.className = 'bet-pill';
    const label = document.createElement('span');
    label.textContent = name + ' ';
    const value = document.createElement('strong');
    value.textContent = '$' + amount + (odds > 0 ? ' + $' + odds : '');
    label.appendChild(value);
    pill.appendChild(label);
    if (onOdds) {
        const oddsButton = document.createElement('button');
        oddsButton.type = 'button';
        oddsButton.textContent = 'Odds';
        oddsButton.setAttribute('aria-label', 'Manage odds for ' + name);
        oddsButton.onclick = onOdds;
        pill.appendChild(oddsButton);
    }
    // Contract bets can't come down, so they get no clear button.
    if (onClear) {
        const clearButton = document.createElement('button');
        clearButton.type = 'button';
        clearButton.className = 'pill-clear';
        clearButton.textContent = '\u2715';
        clearButton.setAttribute('aria-label', 'Clear ' + name);
        clearButton.onclick = onClear;
        pill.appendChild(clearButton);
    }
    return pill;
}

function updateActiveBetsStrip() {
    const pills = Object.keys(bets).filter((bt) => bets[bt] > 0).map((bt) =>
        buildBetPill(betNames[bt], bets[bt], oddsBets[bt] || 0, {
            onOdds: canManageOdds(bt) ? () => openOddsModal(bt) : null,
            onClear: canClearBet(bt) ? () => clearBet(bt) : null
        }));
    [[comeBets, 'come', 'Come'], [dontComeBets, 'dontCome', "Don't Come"]].forEach(([list, betType, name]) => {
        const isDontCome = betType === 'dontCome';
        list.forEach((bet, i) => {
            pills.push(buildBetPill(name + (bet.point ? ' ' + bet.point : ''), bet.amount, bet.odds, {
                onOdds: canManageOdds(betType, bet.id) ? () => openOddsModal(betType, bet.id) : null,
                onClear: canClearComeBet(i, isDontCome) ? () => clearComeBet(i, isDontCome) : null
            }));
        });
    });
    document.getElementById('activeBetsStrip').replaceChildren(...pills);
}

function updateMaxOddsButton() {
    const disabled = getOddsEligibleBets().length === 0;
    document.getElementById('maxOddsBtn').disabled = disabled;
    document.getElementById('customOddsBtn').disabled = disabled;
}

function hasPendingPointPopup() {
    return pendingPointPopupSchedules > 0 ||
        pointPopupQueue.length > 0 ||
        document.getElementById('pointPopup').classList.contains('active');
}

function updateRollButton() {
    document.getElementById('rollButton').disabled = isRolling || hasPendingPointPopup();
}

// ── Roll Dice ──
const THROW_MS = 900;

function prefersReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Throw both dice from the player's side of the felt off the back wall, let
// them land and sit for a moment, then bring them home to the readout. The path
// is random each roll; the cubes always finish on the values already rolled.
function throwDice(values) {
    const rnd = (min, max) => min + Math.random() * (max - min);
    const felt = document.getElementById('felt').getBoundingClientRect();
    const total = THROW_MS + 1000;
    const landX = rnd(0.4, 0.6);
    const landY = rnd(0.6, 0.7);

    ['feltDie1', 'feltDie2'].forEach((id, i) => {
        const die = document.getElementById(id);
        const cube = die.querySelector('.cube');
        [die, cube].forEach((el) => el.getAnimations().forEach((animation) => animation.cancel()));

        const home = die.getBoundingClientRect();
        const side = i === 0 ? -1 : 1;
        const spread = side * home.width * rnd(0.85, 1.2);
        // x and y are fractions of the felt, turned into offsets from home.
        const at = (x, y, turn, scale, shiftX = 0) => {
            const dx = felt.left + felt.width * x + shiftX - (home.left + home.width / 2);
            const dy = felt.top + felt.height * y - (home.top + home.height / 2);
            return `translate(${Math.round(dx)}px, ${Math.round(dy)}px) rotate(${Math.round(turn)}deg) scale(${scale})`;
        };
        const turn = rnd(-28, 28);
        const landed = at(landX, landY, turn, 1.35, spread);
        die.animate([
            { transform: at(rnd(0.35, 0.65), 1.05, side * 200, 1.7), offset: 0, easing: 'ease-out' },
            { transform: at(rnd(0.25, 0.75), 0.08, side * 90, 1.2), offset: 0.38 * THROW_MS / total, easing: 'ease-in-out' },
            { transform: at(rnd(0.3, 0.7), 0.42, side * 40, 1.5), offset: 0.68 * THROW_MS / total, easing: 'ease-out' },
            { transform: landed, offset: THROW_MS / total },
            { transform: landed, offset: (THROW_MS + 650) / total, easing: 'ease-in-out' },
            { transform: 'translate(0, 0) rotate(0deg) scale(1)', offset: 1 }
        ], { duration: total });

        const direction = Math.random() < 0.5 ? 360 : -360;
        renderDie(id, values[i]);
        cube.animate([
            { transform: cubeTransform(values[i], direction * 3, -direction * 2) },
            { transform: cubeTransform(values[i]) }
        ], { duration: THROW_MS, easing: 'cubic-bezier(0.2, 0.6, 0.3, 1)' });
    });
}

function rollDice() {
    if (isRolling || hasPendingPointPopup() || document.getElementById('betModal').classList.contains('active')) return;
    const totalBets = Object.values(bets).reduce((a, b) => a + b, 0) +
        Object.values(oddsBets).reduce((a, b) => a + b, 0) +
        comeBets.reduce((s, b) => s + b.amount + b.odds, 0) +
        dontComeBets.reduce((s, b) => s + b.amount + b.odds, 0);
    if (totalBets === 0) {
        setStatus('Place a bet first!');
        return;
    }

    // Save for repeat
    lastBets = {
        bets: {...bets}, oddsBets: {...oddsBets},
        comeBets: comeBets.map(b => ({...b})),
        dontComeBets: dontComeBets.map(b => ({...b}))
    };
    document.getElementById('repeatBtn').disabled = false;

    isRolling = true;
    updateRollButton();
    setStatus('Rolling...');
    showRollNet(0);
    document.getElementById('rollTotal').textContent = '';

    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    const still = prefersReducedMotion();
    if (!still) throwDice([d1, d2]);
    pendingRoll = { d1, d2, timer: setTimeout(finishPendingRoll, still ? 250 : THROW_MS) };
}

function finishPendingRoll() {
    if (!pendingRoll) return;
    const { d1, d2, timer } = pendingRoll;
    clearTimeout(timer);
    pendingRoll = null;
    finalizeRoll(d1, d2);
}

function finalizeRoll(d1, d2) {
    const total = d1 + d2;
    renderDie('feltDie1', d1);
    renderDie('feltDie2', d2);
    recordRoll(total, total === 7 ? 'seven' : total === point ? 'made' : '');
    if (!prefersReducedMotion()) {
        document.getElementById('boardPlace' + total + 'Btn')
            ?.animate([{ backgroundColor: 'rgba(232, 199, 115, 0.55)' }, {}], { duration: 1100, easing: 'ease-out' });
    }
    resolveRoll(d1, d2);
    isRolling = false;
    updateRollButton();
}

// ── Resolve All Bets ──
function resolveRoll(d1, d2) {
    const total = d1 + d2;
    const isHard = d1 === d2;
    const wasComeOutRoll = isComeOutRoll;
    let winnings = 0;
    let resolvedStake = 0;
    let placeWinnings = 0; // paid while the bet itself stays up, so no stake resolves
    let messages = [];

    const oneRollResult = rules.resolveOneRollBets(bets, total);
    Object.assign(bets, oneRollResult.bets);
    winnings += oneRollResult.winnings;
    resolvedStake += oneRollResult.resolvedStake;
    messages.push(...oneRollResult.messages);

    const hardwayResult = rules.resolveHardwayBets(bets, total, isHard, wasComeOutRoll);
    Object.assign(bets, hardwayResult.bets);
    winnings += hardwayResult.winnings;
    resolvedStake += hardwayResult.resolvedStake;
    messages.push(...hardwayResult.messages);

    // ── Come Out Roll ──
    let justEstablishedPoint = false;
    if (isComeOutRoll) {
        if (total === 7 || total === 11) {
            if (bets.passLine > 0) { resolvedStake += bets.passLine + oddsBets.passLine; winnings += bets.passLine * 2; messages.push('Pass Line wins!'); }
            if (bets.dontPass > 0 || oddsBets.dontPass > 0) { resolvedStake += bets.dontPass + oddsBets.dontPass; }
            bets.dontPass = 0; oddsBets.dontPass = 0;
            messages.push('Natural!');
            resetPassLineRound();
        } else if ([2,3,12].includes(total)) {
            if (bets.dontPass > 0) {
                resolvedStake += bets.dontPass + oddsBets.dontPass;
                if (total !== 12) { winnings += bets.dontPass * 2; messages.push("Don't Pass wins!"); }
                else { winnings += bets.dontPass; messages.push("Don't Pass pushes on 12"); }
            }
            if (bets.passLine > 0 || oddsBets.passLine > 0) { resolvedStake += bets.passLine + oddsBets.passLine; }
            bets.passLine = 0; oddsBets.passLine = 0;
            messages.push('Craps!');
            resetPassLineRound();
        } else {
            point = total;
            isComeOutRoll = false;
            justEstablishedPoint = true;
            messages.push('Point is ' + point);
        }
    }

    // ── Come Bets (resolve on every roll, independent of Pass Line) ──
    const comeBetsToRemove = [];
    comeBets.forEach((bet, i) => {
        if (!bet.point) {
            // Come bet "come out" roll
            if (total === 7 || total === 11) {
                resolvedStake += bet.amount + bet.odds;
                winnings += bet.amount * 2; messages.push('Come wins!');
                comeBetsToRemove.push(i);
            } else if ([2,3,12].includes(total)) {
                resolvedStake += bet.amount + bet.odds;
                messages.push('Come loses');
                comeBetsToRemove.push(i);
            } else {
                bet.point = total;
                messages.push('Come point: ' + total);
            }
        } else {
            // Come bet point phase
            if (total === bet.point) {
                resolvedStake += bet.amount + bet.odds;
                winnings += bet.amount * 2;
                if (bet.odds > 0) {
                    if (wasComeOutRoll) {
                        winnings += bet.odds;
                        messages.push('Come ' + bet.point + ' wins! Odds returned.');
                    } else {
                        const ow = Math.floor(bet.odds * getOddsPayout(bet.point, true));
                        winnings += bet.odds + ow;
                        messages.push('Come ' + bet.point + ' wins +$' + (bet.amount + ow) + '!');
                    }
                } else {
                    messages.push('Come ' + bet.point + ' wins!');
                }
                comeBetsToRemove.push(i);
            } else if (total === 7) {
                resolvedStake += bet.amount + bet.odds;
                if (wasComeOutRoll && bet.odds > 0) {
                    winnings += bet.odds;
                    messages.push('Come ' + bet.point + ' loses; odds returned');
                }
                comeBetsToRemove.push(i);
            }
        }
    });
    // Remove resolved come bets (reverse order to preserve indices)
    for (let i = comeBetsToRemove.length - 1; i >= 0; i--) {
        comeBets.splice(comeBetsToRemove[i], 1);
    }

    // ── Don't Come Bets (resolve on every roll, independent of Pass Line) ──
    const dontComeBetsToRemove = [];
    dontComeBets.forEach((bet, i) => {
        if (!bet.point) {
            // Don't Come bet "come out" roll
            if (total === 2 || total === 3) {
                resolvedStake += bet.amount + bet.odds;
                winnings += bet.amount * 2; messages.push("Don't Come wins!");
                dontComeBetsToRemove.push(i);
            } else if (total === 7 || total === 11) {
                resolvedStake += bet.amount + bet.odds;
                dontComeBetsToRemove.push(i);
            } else if (total === 12) {
                resolvedStake += bet.amount + bet.odds;
                winnings += bet.amount; messages.push("Don't Come pushes");
                dontComeBetsToRemove.push(i);
            } else {
                bet.point = total;
                messages.push("DC point: " + total);
            }
        } else {
            // Don't Come bet point phase
            if (total === 7) {
                resolvedStake += bet.amount + bet.odds;
                winnings += bet.amount * 2;
                if (bet.odds > 0) {
                    const ow = Math.floor(bet.odds * getOddsPayout(bet.point, false));
                    winnings += bet.odds + ow;
                    messages.push("DC " + bet.point + " wins +$" + (bet.amount + ow) + '!');
                } else {
                    messages.push("DC " + bet.point + " wins!");
                }
                dontComeBetsToRemove.push(i);
            } else if (total === bet.point) {
                resolvedStake += bet.amount + bet.odds;
                dontComeBetsToRemove.push(i);
            }
        }
    });
    // Remove resolved don't come bets
    for (let i = dontComeBetsToRemove.length - 1; i >= 0; i--) {
        dontComeBets.splice(dontComeBetsToRemove[i], 1);
    }

    // ── Point Phase (Pass Line only) ──
    // Skip if we just established the point this roll
    if (!isComeOutRoll && !justEstablishedPoint) {

        const placeWinResult = rules.resolvePlaceBetWins(bets, total);
        placeWinnings = placeWinResult.winnings;
        winnings += placeWinnings;
        messages.push(...placeWinResult.messages);

        // Pass/Don't Pass resolution
        if (total === point) {
            if (bets.passLine > 0) {
                resolvedStake += bets.passLine + oddsBets.passLine;
                winnings += bets.passLine * 2;
                if (oddsBets.passLine > 0) {
                    const ow = Math.floor(oddsBets.passLine * getOddsPayout(point, true));
                    winnings += oddsBets.passLine + ow;
                    messages.push('Pass Line wins +$' + (bets.passLine + ow) + '!');
                } else {
                    messages.push('Pass Line wins!');
                }
            }
            if (bets.dontPass > 0 || oddsBets.dontPass > 0) { resolvedStake += bets.dontPass + oddsBets.dontPass; }
            messages.push('Hit the point!');
            // Only clear Pass Line and Don't Pass, keep Come/Don't Come
            resetPassLineRound();
        } else if (total === 7) {
            if (bets.passLine > 0 || oddsBets.passLine > 0) { resolvedStake += bets.passLine + oddsBets.passLine; }
            if (bets.dontPass > 0) {
                resolvedStake += bets.dontPass + oddsBets.dontPass;
                winnings += bets.dontPass * 2;
                if (oddsBets.dontPass > 0) {
                    const ow = Math.floor(oddsBets.dontPass * getOddsPayout(point, false));
                    winnings += oddsBets.dontPass + ow;
                    messages.push("Don't Pass wins +$" + (bets.dontPass + ow) + '!');
                } else {
                    messages.push("Don't Pass wins!");
                }
            }
            messages.push('Seven out!');
            const placeSevenResult = rules.resolvePlaceBetsOnSeven(bets);
            Object.assign(bets, placeSevenResult.bets);
            resolvedStake += placeSevenResult.resolvedStake;
            resetRound();
        }
    }

    balance += winnings;
    updateBalance();
    updateAllDisplays();

    const statusMsg = messages.length > 0
        ? messages.join(' \u2022 ')
        : 'Rolled ' + total;
    setStatus(statusMsg);
    const netRoll = winnings - resolvedStake;
    showRollNet(netRoll);
    showOutcomeAnimation(netRoll);
    const anyBetSettled = resolvedStake > 0 || placeWinnings > 0;
    if (casinoProfile && anyBetSettled) {
        casinoProfile.recordSession('craps', {
            handsPlayed: 1,
            netProfit: netRoll,
            biggestWin: Math.max(0, netRoll)
        });
    }
    if (anyBetSettled) window.pgAnalytics?.track?.('game_played', { game: 'craps' });
    window.pgAnalytics?.track?.('craps_roll_resolved', {
        total,
        point,
        come_out: wasComeOutRoll,
        net: netRoll,
        balance,
    });
}

function resetPassLineRound() {
    clearPendingPointPopups();
    // Only clear Pass Line related bets, keep Come/Don't Come
    point = null;
    isComeOutRoll = true;

    // Clear only Pass Line and Don't Pass
    bets.passLine = 0; bets.dontPass = 0;
    oddsBets.passLine = 0; oddsBets.dontPass = 0;
}

function resetRound() {
    clearPendingPointPopups();
    point = null;
    isComeOutRoll = true;

    // Clear line bets
    bets.passLine = 0; bets.dontPass = 0;
    oddsBets.passLine = 0; oddsBets.dontPass = 0;

    // Clear come/don't come bets
    comeBets = [];
    dontComeBets = [];

    // Clear place bets
    bets.place4 = bets.place5 = bets.place6 = bets.place8 = bets.place9 = bets.place10 = 0;
}

// ── Point Popup ──
let pointPopupTimer = null;
let pointPopupQueue = []; // Queue of popups to show: { point, betType, betId }
let currentPopupBetType = 'passLine';
let currentPopupBetId = null; // Stable id into comeBets/dontComeBets arrays
let currentPopupPoint = null;
let pendingPointPopupSchedules = 0;
let pointPopupQueueTimer = null;

// Track scheduled popup timeouts so we can cancel them on close/reset and
// keep stale popups from firing after the user has moved on.
const pendingPointPopupTimers = new Set();

function schedulePointPopup(pt, betType = 'passLine', betId = null, delay = 0) {
    pendingPointPopupSchedules++;
    updateRollButton();
    let timer;
    timer = setTimeout(() => {
        if (timer !== undefined) pendingPointPopupTimers.delete(timer);
        pendingPointPopupSchedules--;
        showPointPopup(pt, betType, betId);
        updateRollButton();
    }, delay);
    pendingPointPopupTimers.add(timer);
}

function clearPendingPointPopups() {
    pendingPointPopupTimers.forEach((t) => clearTimeout(t));
    pendingPointPopupSchedules -= pendingPointPopupTimers.size;
    if (pendingPointPopupSchedules < 0) pendingPointPopupSchedules = 0;
    pendingPointPopupTimers.clear();
    if (pointPopupQueueTimer) {
        clearTimeout(pointPopupQueueTimer);
        pointPopupQueueTimer = null;
    }
    if (pointPopupTimer) {
        clearTimeout(pointPopupTimer);
        pointPopupTimer = null;
    }
    pointPopupQueue = [];
    document.getElementById('pointPopup')?.classList.remove('active');
}

function showPointPopup(pt, betType = 'passLine', betId = null) {
    // Queue the popup
    pointPopupQueue.push({ point: pt, betType: betType, betId: betId });
    updateRollButton();
    // If no popup is currently showing, show the next one
    const popup = document.getElementById('pointPopup');
    if (!popup.classList.contains('active')) {
        showNextPointPopup();
    }
}

function showNextPointPopup() {
    // An earlier pick can use up the balance, so check again as each bet comes up.
    let next, multipliers;
    do {
        next = pointPopupQueue.shift();
        if (!next) {
            updateRollButton();
            return;
        }
        const context = getOddsContext(next.betType, next.betId);
        multipliers = context
            ? [1, 2, 3, 4, 5].filter((m) => m <= rules.ODDS_MULTIPLIERS[next.point] && oddsToAdd(context, m) > 0)
            : [];
    } while (multipliers.length === 0);

    const popup = document.getElementById('pointPopup');
    const pointNum = document.getElementById('popupPointNumber');
    const popupText = document.getElementById('popupText');

    currentPopupBetType = next.betType;
    currentPopupBetId = next.betId;
    currentPopupPoint = next.point;
    pointNum.textContent = next.point;

    if (next.betType === 'come') {
        popupText.textContent = 'Take odds on your Come ' + next.point + ' bet?';
    } else if (next.betType === 'dontCome') {
        popupText.textContent = "Take lay odds on your DC " + next.point + " bet?";
    } else if (next.betType === 'dontPass') {
        popupText.textContent = "Take lay odds on your Don't Pass bet?";
    } else {
        popupText.textContent = 'Take odds on your Pass Line bet?';
    }

    document.getElementById('popupOddsButtons').innerHTML = multipliers.map((m) =>
        '<button class="btn" onclick="takeOddsFromPopup(' + m + ')">' + m + 'x</button>').join('');

    popup.classList.add('active');
    updateRollButton();
}

function closePointPopup() {
    const popup = document.getElementById('pointPopup');
    popup.classList.remove('active');
    if (pointPopupTimer) {
        clearTimeout(pointPopupTimer);
        pointPopupTimer = null;
    }
    // Show next popup in queue if any
    if (pointPopupQueue.length > 0) {
        if (pointPopupQueueTimer) clearTimeout(pointPopupQueueTimer);
        pointPopupQueueTimer = setTimeout(() => {
            pointPopupQueueTimer = null;
            showNextPointPopup();
        }, 300);
    }
    updateRollButton();
}

function takeOddsFromPopup(multiplier) {
    const betType = currentPopupBetType;
    const betId = currentPopupBetId;

    let targetBet;
    if (betType === 'come') {
        targetBet = comeBets.find(bet => bet.id === betId);
    } else if (betType === 'dontCome') {
        targetBet = dontComeBets.find(bet => bet.id === betId);
    } else {
        targetBet = { point: currentPopupPoint || point, amount: bets[betType], odds: oddsBets[betType] };
    }

    if (!targetBet || !targetBet.point || targetBet.amount === 0) {
        closePointPopup();
        return;
    }

    const isPass = betType === 'passLine' || betType === 'come';
    if (addOddsToBet(targetBet, multiplier, isPass)) {
        if (betType !== 'come' && betType !== 'dontCome') {
            oddsBets[betType] = targetBet.odds;
        }
        updateBalance();
        updateAllDisplays();
    }

    closePointPopup();
}

// ── Leaving and coming back ──
// Stakes leave the shared bankroll as soon as they are placed, so a reload used
// to lose every bet on the felt. The table is written down when the page is
// hidden or left, and taken back (and erased) when it is shown again. Taking it
// back is what keeps two tabs from both holding the same bets.
const TABLE_KEY = 'craps-table';
let storedTable = null; // the JSON this page last wrote, while it is written down

function emptyTable() {
    clearPendingPointPopups();
    closeBetModal();
    point = null;
    isComeOutRoll = true;
    Object.keys(bets).forEach((bt) => { bets[bt] = 0; });
    oddsBets = { passLine: 0, dontPass: 0 };
    comeBets = [];
    dontComeBets = [];
}

function storeTable() {
    if (storedTable) return;
    finishPendingRoll(); // the dice are already thrown; leaving can't take them back
    const inPlay = point || comeBets.length || dontComeBets.length || Object.values(bets).some((amount) => amount > 0);
    if (!inPlay) return;
    try {
        const json = JSON.stringify({ point, bets, oddsBets, comeBets, dontComeBets });
        localStorage.setItem(TABLE_KEY, json);
        storedTable = json;
    } catch {
        // storage unavailable: the table lives only as long as the page
    }
}

function parseTable(json) {
    const amount = (value) => Number.isInteger(value) && value > 0 ? value : 0;
    const pointOrNull = (value) => PLACE_NUMBERS.includes(value) ? value : null;
    const travelers = (list) => (Array.isArray(list) ? list : [])
        .map((bet) => ({ point: pointOrNull(bet?.point), amount: amount(bet?.amount), odds: amount(bet?.odds) }))
        .filter((bet) => bet.amount > 0);
    try {
        const table = JSON.parse(json);
        if (!table) return null;
        return {
            point: pointOrNull(table.point),
            bets: Object.fromEntries(Object.keys(bets).map((bt) => [bt, amount(table.bets?.[bt])])),
            oddsBets: { passLine: amount(table.oddsBets?.passLine), dontPass: amount(table.oddsBets?.dontPass) },
            comeBets: travelers(table.comeBets),
            dontComeBets: travelers(table.dontComeBets)
        };
    } catch {
        return null;
    }
}

function reclaimTable() {
    let json = null;
    try {
        json = localStorage.getItem(TABLE_KEY);
        localStorage.removeItem(TABLE_KEY);
    } catch {
        // storage unavailable: nothing was written down either
    }
    const table = parseTable(json);
    if (json && json === storedTable) {
        // Nobody else touched it: carry on, open dialogs included.
    } else if (table) {
        emptyTable();
        const withId = (bet) => ({ id: nextComeBetId++, ...bet });
        point = table.point;
        isComeOutRoll = !point;
        Object.assign(bets, table.bets);
        oddsBets = table.oddsBets;
        comeBets = table.comeBets.map(withId);
        dontComeBets = table.dontComeBets.map(withId);
    } else if (storedTable) {
        emptyTable(); // another tab picked the bets up
    }
    storedTable = null;
    if (casinoProfile) balance = casinoProfile.getBankroll();
    updateBalance();
    updateAllDisplays();
}

// ── Test Helpers ──
function __getGameState() {
    return {
        balance, point, isComeOutRoll,
        bets: { ...bets },
        oddsBets: { ...oddsBets },
        comeBets: comeBets.map(b => ({ ...b })),
        dontComeBets: dontComeBets.map(b => ({ ...b })),
        currentOddsTarget: currentOddsTarget ? { ...currentOddsTarget } : null,
        currentPopupBetType, currentPopupBetId,
        nextComeBetId,
    };
}

function __setGameState(state) {
    if ('balance' in state) balance = state.balance;
    if ('point' in state) point = state.point;
    if ('isComeOutRoll' in state) isComeOutRoll = state.isComeOutRoll;
    if ('bets' in state) Object.assign(bets, state.bets);
    if ('oddsBets' in state) Object.assign(oddsBets, state.oddsBets);
    if ('comeBets' in state) comeBets = state.comeBets.map(b => ({ ...b }));
    if ('dontComeBets' in state) dontComeBets = state.dontComeBets.map(b => ({ ...b }));
    if ('nextComeBetId' in state) nextComeBetId = state.nextComeBetId;
    if ('currentPopupBetType' in state) currentPopupBetType = state.currentPopupBetType;
    if ('currentPopupBetId' in state) currentPopupBetId = state.currentPopupBetId;
}

// ── Initialize ──
renderDie('feltDie1', 6);
renderDie('feltDie2', 5);
renderMiniDice();
selectChip(selectedChip);
reclaimTable();
window.addEventListener('pagehide', storeTable);
window.addEventListener('pageshow', (event) => { if (event.persisted) reclaimTable(); });
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') storeTable();
    else reclaimTable();
});
// The bankroll is shared, so another tab's game can move it.
window.addEventListener('storage', (event) => {
    if (event.key === 'casino-bankroll' || event.key === null) syncBalanceFromProfile();
});
if (casinoProfile) casinoProfile.onChange(syncBalanceFromProfile);
document.getElementById('resetBankrollBtn')?.addEventListener('click', () => {
    resetBankrollFromGame();
    window.pgAnalytics?.track?.('craps_bankroll_reset');
});
