// The drawings: every picture on the page is SVG built here, with no image
// files. Light comes from the upper left, so the right side of a form is shaded.
(function () {
    const SHIRTS = {
        you: { shirt: "#e4573d", overall: "#2c5a78", helmet: "#ffc845", skin: "#c98a5e" },
        ana: { shirt: "#f0e2c4", overall: "#3f6f5c", helmet: "#ff8a5c", skin: "#8d5636" },
        ben: { shirt: "#4fa3a5", overall: "#5b3a63", helmet: "#f3efe2", skin: "#eab98f" },
        cleo: { shirt: "#f2a93b", overall: "#7a2f3c", helmet: "#7cc7c3", skin: "#5f3a28" },
    };

    // Stands on (x, y), about 95 units tall at scale 1, facing right.
    function miner({ x = 0, y = 0, s = 1, flip = false, who = "you", swing = "swing" }) {
        const c = SHIRTS[who];
        return `<g transform="translate(${x} ${y}) scale(${flip ? -s : s} ${s})">
            <ellipse cy="1" rx="30" ry="4" fill="#000" opacity=".28"/>
            <path d="M-13-28h12v26h-12zM2-28h12v26H2z" fill="${c.overall}"/>
            <path d="M-15-8h14V2h-16v-5zM1-8h14l5 5v5H1z" fill="#2a1520"/>
            <path d="M-16-60Q0-68 16-60l2 36h-36z" fill="${c.shirt}"/>
            <path d="M-12-50h24v28h-24z" fill="${c.overall}"/>
            <path d="M-11-60l3 12M11-60L8-48" stroke="${c.overall}" stroke-width="4"/>
            <path d="M5-63q8 1 11 3l2 36-4 22H8z" fill="#1c0b1e" opacity=".22"/>
            <circle cy="-75" r="14" fill="${c.skin}"/>
            <path d="M4-88a14 14 0 0 1 0 26q6-13 0-26z" fill="#1c0b1e" opacity=".16"/>
            <circle cx="6" cy="-75" r="1.9" fill="#23101c"/><path d="M4-68q4 3 8 0" stroke="#23101c" stroke-width="1.8" fill="none" stroke-linecap="round"/>
            <path d="M-17-79a17 17 0 0 1 34 0z" fill="${c.helmet}"/>
            <path d="M5-95a17 17 0 0 1 12 16H7q3-9-2-16z" fill="#1c0b1e" opacity=".2"/>
            <path d="M-19-81h41v5h-41z" fill="${c.helmet}"/><path d="M-19-78h41v2h-41z" fill="#1c0b1e" opacity=".25"/>
            <circle cx="14" cy="-87" r="5.500" fill="#fff6cf"/><circle cx="14" cy="-87" r="5.500" fill="none" stroke="#8a5a34" stroke-width="1.500"/>
            <g class="${swing}">
                <path d="M16-40L50-62" stroke="#8a5a34" stroke-width="5" stroke-linecap="round"/>
                <path d="M36-80q22 5 26 32-9-17-29-24z" fill="#dfe7e6"/><path d="M51-68q9 9 11 20-6-11-14-17z" fill="#8fa3a8"/>
                <path d="M2-54L24-45" stroke="${c.shirt}" stroke-width="10" stroke-linecap="round"/><circle cx="26" cy="-46" r="5.500" fill="${c.skin}"/>
            </g>
        </g>`;
    }

    const coin = (x, y, r) => `<g transform="translate(${x} ${y}) scale(${r / 32})"><circle r="29" fill="#d98a26"/><circle cx="-1" cy="-1" r="27" fill="#ffc845"/><circle r="21" fill="#ec9f2d"/><g transform="rotate(12) translate(-32 -32)" fill="none" stroke="#fff4d3" stroke-width="4.600"><path d="M22 21h12.500a5.500 5.500 0 0 1 0 11H26.500M34.500 32h1.500a5.700 5.700 0 0 1 0 11.500H22M26.500 21v22.500M29 16.500V21M35 16.500V21M29 43.500V48M35 43.500V48"/></g></g>`;

    const wheel = (x, y, r) => `<g transform="translate(${x} ${y})"><g class="spin"><circle r="${r}" fill="#2a1520"/><circle r="${r * 0.62}" fill="#8fa3a8"/><path d="M${-r * 0.6} 0H${r * 0.6}M0 ${-r * 0.6}V${r * 0.6}" stroke="#2a1520" stroke-width="${r * 0.2}"/></g></g>`;

    // 120 wide, wheels resting on (x, y).
    function cart(x, y, body, load) {
        const ore = load === "coins"
            ? coin(30, -62, 15) + coin(58, -68, 17) + coin(88, -62, 15) + coin(44, -56, 14) + coin(74, -56, 15)
            : '<path d="M12-52l12-18 16 4 12-14 20 10 14-4 20 22z" fill="#8c5a4a"/><path d="M40-66l12-14 20 10-6 18H48z" fill="#b57b5c"/><path d="M52-80l20 10-8 4z" fill="#ffc845"/><path d="M86-74l20 22H84z" fill="#6a4038"/>';
        return `<g transform="translate(${x} ${y})"><path d="M-14-22H14M106-22h28" stroke="#2a1520" stroke-width="6"/>${ore}
            <path d="M4-54h112l-14 40H18z" fill="${body}"/><path d="M76-54h40l-14 40H70z" fill="#1c0b1e" opacity=".22"/><path d="M0-58h120v8H0z" fill="#f3e3c3"/><path d="M0-53h120v3H0z" fill="#1c0b1e" opacity=".2"/>
            ${wheel(32, -10, 12)}${wheel(88, -10, 12)}</g>`;
    }

    const pine = (x, y, s, c) => `<path transform="translate(${x} ${y}) scale(${s})" d="M-3 0v-10h-17l12-16h-8l11-15h-7L0-66l12 25H5l11 15H8l12 16H3V0z" fill="${c}"/>`;
    const lamp = (x, y) => `<g><path d="M${x} ${y}v22" stroke="#1d0d20" stroke-width="3"/><circle class="glow" cx="${x}" cy="${y + 34}" r="44" fill="#ffc845" opacity=".16"/><circle class="glow" cx="${x}" cy="${y + 34}" r="24" fill="#ffc845" opacity=".22"/><path d="M${x - 9} ${y + 22}h18l3 18h-24z" fill="#fff0b8"/><path d="M${x - 11} ${y + 19}h22v5h-22z" fill="#2a1520"/></g>`;
    const rails = (x1, x2, y) => {
        let ties = "";
        for (let x = x1; x < x2; x += 34) ties += `<path d="M${x} ${y + 4}h18v6h-18z" fill="#6a4038"/>`;
        return `${ties}<path d="M${x1} ${y + 2}H${x2}" stroke="#b9c4c4" stroke-width="5"/>`;
    };
    const vein = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 0l18-26 22 4 12 24-14 24-28-4z" fill="#ffc845"/><path d="M18-26l22 4-12 20z" fill="#ffe9a3"/><path d="M40-22l12 24-14 24-10-28z" fill="#d98a26"/><path d="M46 30l14-8 14 12-10 16-18-4z" fill="#ffc845"/><path d="M60 22l14 12-10 16z" fill="#d98a26"/><path class="spark" d="M20-44l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" fill="#fff6cf"/></g>`;
    const ammonite = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="#c68a4c" stroke-width="7" stroke-linecap="round"><path d="M0 0a7 7 0 0 1 14 2 17 17 0 0 1-32 2 26 26 0 0 1 50-12 35 35 0 0 1-22 44"/></g>`;
    const bone = (x, y, r) => `<g transform="translate(${x} ${y}) rotate(${r})" fill="#f8dfae"><path d="M0-5h62V5H0z"/><circle cy="-7" r="9"/><circle cy="7" r="9"/><circle cx="62" cy="-7" r="9"/><circle cx="62" cy="7" r="9"/></g>`;

    function hero() {
        return `<svg viewBox="0 0 1440 860" preserveAspectRatio="xMidYMax slice" role="img" aria-label="A mountain cut open to show a mine: a lift, miners digging at gold, and a train of carts full of coins">
        <defs>
            <linearGradient id="sky" x2="0" y2="1"><stop stop-color="#a9d8d6"/><stop offset="1" stop-color="#fdeccb"/></linearGradient>
            <linearGradient id="far" x2="0" y2="1"><stop stop-color="#8fb9bf"/><stop offset="1" stop-color="#c5d8cb"/></linearGradient>
            <linearGradient id="near" x2="0" y2="1"><stop stop-color="#5f94a0"/><stop offset="1" stop-color="#8fbab0"/></linearGradient>
            <linearGradient id="deep" x2="0" y2="1"><stop stop-color="#4a2238"/><stop offset="1" stop-color="#33162f"/></linearGradient>
            <clipPath id="tunnel"><path d="M330 790V694q4-46 58-50h910q50 6 54 50v96z"/></clipPath>
            <clipPath id="shaftClip"><path d="M936 452h76v340h-76z"/></clipPath>
        </defs>
        <path d="M0 0h1440v520H0z" fill="url(#sky)"/>
        <circle cx="1190" cy="120" r="54" fill="#fff6d8"/><circle cx="1190" cy="120" r="86" fill="#fff6d8" opacity=".35"/>
        <g class="cloud" fill="#fff" opacity=".85"><path d="M960 96q8-26 36-22 14-26 44-14 24-6 30 18 26 0 26 18z"/></g>
        <g class="cloud slow" fill="#fff" opacity=".6"><path d="M1270 214q6-20 28-17 12-20 36-10 18-4 24 13 22 0 22 14z"/></g>
        <path d="M0 440l150-50 90 30 170-70 130 60 90-60 190 100 130-180 120 90 150-150 220 190v130H0z" fill="url(#far)"/>
        <path d="M950 270l44 33-22 14-20-12-34 26zM1220 210l58 50-34 10-20-14-40 24-18-20z" fill="#fff" opacity=".9"/>
        <path d="M430 480l190-140 90 50 220-190 170 150 80-40 260 180v60H430z" fill="url(#near)"/>
        <path d="M930 200l74 65-34 26-30-20-34 34-38-38z" fill="#fff"/><path d="M930 200l74 65-34 26-22-16z" fill="#c9dfe2"/>
        <path d="M0 462q160-52 380-24t440 2 620 4v60H0z" fill="#7da35f"/>
        ${[[70, 456, 1.3], [128, 452, .95], [360, 446, 1.05], [420, 450, .8], [700, 450, .9], [748, 452, 1.2], [1268, 452, 1.25], [1330, 452, .95], [1392, 454, 1.4]].map(([x, y, s], i) => pine(x, y, s, i % 2 ? "#3f7058" : "#2f5d50")).join("")}
        <path d="M1060 448v-70h110v70z" fill="#e4573d"/><path d="M1124 448v-70h46v70z" fill="#1c0b1e" opacity=".2"/><path d="M1048 380l67-42 67 42z" fill="#5b3a63"/><path d="M1080 400h26v24h-26z" fill="#fff0b8"/><path d="M1130 404h24v44h-24z" fill="#3a1a2c"/>
        <path d="M1150 352v-40h16v52z" fill="#5b3a63"/><g class="puffs" fill="#fff"><circle cx="1158" cy="296" r="11"/><circle cx="1158" cy="296" r="11"/><circle cx="1158" cy="296" r="11"/></g>
        <path d="M932 452l28-196h28l28 196M944 372h60M938 412h72M952 320h44M944 372l58-52M938 412l66-40M952 320l44 0" stroke="#7a3f30" stroke-width="9" fill="none" stroke-linejoin="round"/>
        <path d="M974 250L1090 372" stroke="#2a1520" stroke-width="3"/>
        <g transform="translate(974 250)"><g class="spin wheel"><circle r="36" fill="none" stroke="#2a1520" stroke-width="7"/><path d="M-34 0h68M0-34v68M-24-24l48 48M24-24l-48 48" stroke="#2a1520" stroke-width="4"/></g><circle r="7" fill="#ffc845"/></g>
        <path d="M0 470q180-40 400-16t420 2 620 2v410H0z" fill="#6f9152"/>
        <path d="M0 486q180-38 400-15t420 2 620 2v390H0z" fill="#edbd76"/>
        <path d="M0 560q240-46 520-6t920-14v320H0z" fill="#e6b068"/><path d="M0 700q300 40 700 0t740 6v154H0z" fill="#efc27e"/>
        ${ammonite(170, 640, 1)}${bone(1240, 566, -16)}${ammonite(300, 590, .55)}${bone(96, 770, 12)}
        <path d="M936 454h76v340h-76z" fill="url(#deep)"/>
        <path d="M560 624v-46q4-34 42-36h340v82z" fill="url(#deep)"/>
        <path d="M330 796V694q4-46 58-50h910q50 6 54 50v102z" fill="url(#deep)"/>
        <path d="M330 790h1022v10H330z" fill="#23101f"/><path d="M560 620h376v6H560z" fill="#23101f"/>
        <path d="M680 542v80M700 542v80M668 540h44M460 646v146M484 646v146M446 644h52M1130 646v146M1154 646v146M1116 644h52" stroke="#7a3f30" stroke-width="9"/>
        ${lamp(800, 542)}${lamp(600, 644)}${lamp(860, 644)}${lamp(1240, 644)}
        ${vein(570, 584, .9)}${vein(344, 716, 1.05)}
        ${miner({ x: 668, y: 620, s: .72, flip: true, who: "ben", swing: "swing late" })}
        ${rails(500, 1340, 784)}
        <g clip-path="url(#tunnel)"><g class="haul">${cart(0, 784, "#2f7f86", "coins")}${cart(146, 784, "#e4573d", "coins")}${cart(292, 784, "#5b3a63", "ore")}</g></g>
        <g clip-path="url(#shaftClip)"><g class="cage"><path d="M974-400V470" stroke="#d9c7a8" stroke-width="4"/><path d="M944 470h60v84h-60z" fill="#7a2f3c"/><path d="M950 478h48v68h-48z" fill="#fff0b8"/>${miner({ x: 972, y: 545, s: .62, who: "cleo", swing: "" }).replace('<g class="">', '<g opacity="0">')}<path d="M950 512h48M966 512v34M982 512v34" stroke="#7a2f3c" stroke-width="4"/></g></g>
        ${miner({ x: 440, y: 792, s: 1, flip: true, who: "you" })}
        </svg>`;
    }

    const gear = (x, y, r, teeth, fill, cls) => {
        let d = "";
        for (let i = 0; i < teeth * 4; i += 1) {
            const a = (i / (teeth * 4)) * Math.PI * 2, out = i % 4 < 2 ? r : r * 0.8;
            d += `${i ? "L" : "M"}${(Math.cos(a) * out).toFixed(1)} ${(Math.sin(a) * out).toFixed(1)}`;
        }
        return `<g transform="translate(${x} ${y})"><g class="gear ${cls}"><path d="${d}z" fill="${fill}"/><circle r="${r * .3}" fill="#3c1522"/><circle r="${r * .52}" fill="none" stroke="#3c1522" stroke-width="3" opacity=".5"/></g></g>`;
    };

    function machine() {
        return `<svg viewBox="0 0 520 190">
            <path d="M40 10h150l-40 58h-70z" fill="#f3e3c3"/><path d="M130 10h60l-40 58h-24z" fill="#1c0b1e" opacity=".18"/>
            <path d="M34 4h162v12H34z" fill="#fff6e2"/>
            <g id="slips"></g>
            <path d="M56 66h408v112H56z" fill="#2f7f86"/><path d="M336 66h128v112H336z" fill="#1c0b1e" opacity=".16"/><path d="M56 66h408v12H56z" fill="#4fa3a5"/>
            <path d="M80 92h250v72H80z" fill="#16474f"/>
            ${gear(124, 128, 30, 9, "#ffc845", "a")}${gear(177, 128, 28, 9, "#ff8a5c", "b")}${gear(230, 128, 30, 9, "#f3e3c3", "a")}${gear(284, 128, 28, 9, "#ffc845", "b")}
            <circle cx="372" cy="118" r="20" fill="#fff6e2"/><path class="needle" d="M372 118l-12-11" stroke="#e4573d" stroke-width="4" stroke-linecap="round"/>
            <circle cx="424" cy="106" r="8" fill="#ff8a5c"/><circle cx="424" cy="130" r="8" fill="#ffc845"/>
            <path d="M350 146h96v18h-96z" fill="#16474f"/>
            <path d="M236 176h48v14h-48z" fill="#16474f"/>
        </svg>`;
    }

    // Wavy top edges, so each rock layer sits unevenly on the one below it.
    const EDGES = [
        "M0 60V34Q180 4 380 26T760 30t380-10 300 16v24z",
        "M0 60V18Q200 50 420 28T860 14t320 26 260-18v38z",
        "M0 60V30l160-18 150 22 210-26 190 30 230-22 180 20 160-24 160 18v30z",
        "M0 60V22Q260 58 520 24T980 34t460-14v40z",
        "M0 60V36l120-20 90 16 130-28 170 34 200-20 170 24 210-32 190 26 160-16v40z",
        "M0 60V26Q160 0 360 30T780 22t360 14 300-20v44z",
    ];

    window.MineArt = { miner, cart, coin, machine, wheel, EDGES };
    window.HERO = hero;
})();
