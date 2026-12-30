// Drawings for part two: a journey over the hills from Ana's house at dawn to
// Ben's at dusk. Light comes from the upper left, as in part one.
(function () {
    const cottage = ({ x, y, s = 1, wall, roof, cls = "" }) => `<g transform="translate(${x} ${y}) scale(${s})" class="${cls}">
        <ellipse cy="2" rx="92" ry="7" fill="#1c0b1e" opacity=".16"/>
        <path d="M34-128V-86h18v-42z" fill="#7a4638"/><path d="M30-132h26v8H30z" fill="#5c3229"/>
        <path d="M-66 0V-66H66V0z" fill="${wall}"/><path d="M26 0V-66H66V0z" fill="#1c0b1e" opacity=".14"/>
        <path d="M-82-60L-50-116H50L82-60z" fill="${roof}"/><path d="M20-116H50L82-60H34z" fill="#1c0b1e" opacity=".18"/><path d="M-78-66H78" stroke="#fff" stroke-width="3" opacity=".25"/>
        <path d="M-12 0v-40a12 12 0 0 1 24 0V0z" fill="#5b3a2c"/><circle cx="6" cy="-20" r="2.500" fill="#ffc845"/>
        <g class="panes"><path d="M-52-48h28v26h-28zM30-48h26v26H30z" fill="#fff0b8"/></g><path d="M-38-48v26M-52-35h28M43-48v26M30-35h26" stroke="${roof}" stroke-width="3"/>
        <path d="M-56-22h36v5h-36zM26-22h34v5H26z" fill="#fff" opacity=".7"/></g>`;

    // A signal tower: the hero's network computers.
    const tower = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})" class="tower"><ellipse cy="1" rx="26" ry="4" fill="#1c0b1e" opacity=".18"/>
        <path d="M-18 0L-11-92H11L18 0z" fill="#fff3dc"/><path d="M4 0L2-92H11L18 0z" fill="#1c0b1e" opacity=".16"/>
        <path d="M-15-34h30l1.500 17h-33zM-12-72h24l1.500 17h-27z" fill="#e4573d"/>
        <path d="M-17-98h34v8h-34z" fill="#3b2a45"/><circle class="halo" cy="-110" r="30" fill="#ffc845" opacity="0"/><path d="M-10-120h20v22h-20z" class="lamp" fill="#8fb4b8"/><path d="M-15-120L0-134l15 14z" fill="#3b2a45"/>
        <path d="M-5 0v-13a5 5 0 0 1 10 0V0z" fill="#3b2a45"/></g>`;

    const tree = (x, y, s, c) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-4 0v-30h8V0z" fill="#6a4335"/><path d="M0-84c20 0 30 16 28 32-2 18-16 26-28 26s-26-8-28-26c-2-16 8-32 28-32z" fill="${c}"/><path d="M6-83c16 3 24 17 22 31-2 18-16 26-28 26 14-12 18-36 6-57z" fill="#1c0b1e" opacity=".14"/></g>`;
    const sheep = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-10 0v-10M8 0v-10" stroke="#3b2a45" stroke-width="4"/><path d="M-20-16q-4-12 8-14 4-8 14-4 12-4 14 6 10 4 4 14-10 10-22 6-14 2-18-8z" fill="#fff"/><path d="M18-26q12-2 12 6t-10 6z" fill="#3b2a45"/></g>`;
    const cloud = (x, y, s, cls) => `<g class="cloud ${cls}"><path transform="translate(${x} ${y}) scale(${s})" d="M0 0q8-26 36-22 14-26 44-14 24-6 30 18 26 0 26 18z" fill="#fff"/></g>`;
    const plane = `<path d="M30 0L-26-20-12 0-26 20z" fill="#fff"/><path d="M30 0L-12 0-26 20z" fill="#c9d8e2"/><path d="M30 0L-12 0-18 11z" fill="#8fa6b8"/>`;

    window.HERO = () => `<svg viewBox="0 0 1440 860" preserveAspectRatio="xMidYMax slice" role="img" aria-label="Hills at dawn. A paper plane flies from Ana's cottage, past a line of signal towers, to Ben's">
        <defs>
            <linearGradient id="dawn" x2="0" y2="1"><stop stop-color="#86c3cd"/><stop offset=".55" stop-color="#fbe3bd"/><stop offset="1" stop-color="#fbbf94"/></linearGradient>
            <linearGradient id="h1" x2="0" y2="1"><stop stop-color="#c4b0b4"/><stop offset="1" stop-color="#d9bfa9"/></linearGradient>
            <linearGradient id="h2" x2="0" y2="1"><stop stop-color="#8fb39a"/><stop offset="1" stop-color="#a9c39a"/></linearGradient>
            <linearGradient id="h3" x2="0" y2="1"><stop stop-color="#7fab6b"/><stop offset="1" stop-color="#5f9560"/></linearGradient>
            <linearGradient id="h4" x2="0" y2="1"><stop stop-color="#5c9458"/><stop offset="1" stop-color="#3f7a55"/></linearGradient>
        </defs>
        <path d="M0 0h1440v640H0z" fill="url(#dawn)"/>
        <circle cx="930" cy="440" r="150" fill="#fff3cf" opacity=".4"/><circle cx="930" cy="440" r="92" fill="#fff6dc"/>
        ${cloud(620, 130, .9, "")}${cloud(1210, 210, 1.1, "slow")}
        <path d="M0 520q140-110 300-60t300-20 280 40 260-80 300 60v200H0z" fill="url(#h1)"/>
        <path d="M0 580q200-90 420-30t420-50 340 20 260-30v220H0z" fill="url(#h2)"/>
        ${tower(560, 556, .62)}${tower(1330, 520, .6)}
        <path d="M0 650q220-80 470-10t480-70 490 30v260H0z" fill="url(#h3)"/>
        <path d="M640 668q120-20 200-54M690 676q130-22 220-66M745 682q130-24 240-78" stroke="#4d8353" stroke-width="7" fill="none" opacity=".45"/>
        ${tower(770, 622, .95)}${tower(1010, 584, .82)}
        ${tree(890, 606, .7, "#3f7a55")}${tree(925, 602, .9, "#2f6650")}${tree(1370, 604, .9, "#3f7a55")}
        ${sheep(648, 640, .7)}${sheep(700, 650, .8)}${sheep(1090, 604, .6)}
        <path d="M0 720q260-70 560 6t520-40 360-26v220H0z" fill="url(#h4)"/>
        <path d="M250 726q120 40 260 60t330-20 300-66l66 2q-150 60-340 104t-380 6-280-78z" fill="#f3d9a8"/><path d="M250 726q120 40 260 60t330-20 300-66" stroke="#fff" stroke-width="3" fill="none" opacity=".5"/>
        ${tree(90, 744, 1.3, "#2f6650")}${tree(170, 734, 1, "#3f7a55")}${tree(1300, 700, 1.2, "#2f6650")}${tree(1385, 700, 1.5, "#3f7a55")}${tree(1040, 712, .8, "#2f6650")}
        ${cottage({ x: 290, y: 730, s: 1.05, wall: "#fff3dc", roof: "#e4573d" })}
        ${cottage({ x: 1180, y: 704, s: 1, wall: "#ffd98a", roof: "#3f5f8c" })}
        <path d="M0 816q300-60 700-10t740-30v84H0z" fill="#bfe0df"/>
        <path id="flight" d="M330 610C390 470 480 430 565 462S690 520 775 496 900 420 1012 462 1090 560 1150 590" fill="none" stroke="#fff" stroke-width="4" stroke-dasharray="3 13" stroke-linecap="round" opacity=".9"/>
        <g id="plane">${plane}</g>
        </svg>`;

    // A key whose 16 teeth are cut to the key's own bytes, two to a tooth.
    function key(bytes, colour = "#ffc845", shade = "#d98a26") {
        let teeth = "";
        for (let i = 0; i < 16; i += 1) {
            const deep = 12 + (bytes[i * 2] / 255) * 46, x = 176 + i * 20;
            teeth += `<g class="tooth" data-tooth="${i}"><path d="M${x - 1} 70h22v90h-22z" fill="transparent"/><path d="M${x} 80h20v${deep.toFixed(1)}l-5 5h-10l-5-5z" fill="${colour}"/><path d="M${x + 13} 80h7v${deep.toFixed(1)}l-5 5h-2z" fill="${shade}"/></g>`;
        }
        return `<svg viewBox="0 0 520 160" role="img" aria-label="A key with 16 teeth">
            <path fill-rule="evenodd" d="M72 6a66 66 0 1 1 0 132A66 66 0 0 1 72 6zm-20 40a26 26 0 1 0 .1 52 26 26 0 0 0-.1-52z" fill="${colour}"/>
            <path d="M72 6a66 66 0 0 1 0 132q44-66 0-132z" fill="${shade}" opacity=".75"/>
            <path d="M128 52h362l18 16-18 16H128z" fill="${colour}"/><path d="M128 72h375l-13 12H128z" fill="${shade}"/><path d="M142 42h14v52h-14z" fill="${colour}"/><path d="M150 42h6v52h-6z" fill="${shade}"/>
            <path d="M160 58h326" stroke="#fff0b8" stroke-width="4" stroke-linecap="round"/>${teeth}</svg>`;
    }

    // level is how full it is, from 0 to 1.
    const crucible = () => `<svg viewBox="0 0 260 250">
        <defs><clipPath id="pot"><path d="M46 60h168l-20 126q-4 18-24 18H90q-20 0-24-18z"/></clipPath></defs>
        <g class="fire"><path d="M70 250q-14-34 14-54 0 18 14 22 0-34 32-48-6 30 18 40 4-14 0-22 38 24 26 62z" fill="#ff8a3c"/><path d="M96 250q-8-20 10-32 4 12 12 14 2-20 20-26-2 20 12 26 12 8 6 18z" fill="#ffd76a"/></g>
        <path d="M46 60h168l-20 126q-4 18-24 18H90q-20 0-24-18z" fill="#3b2430"/>
        <g clip-path="url(#pot)"><g class="molten" id="molten"><path d="M20 66q28-10 56 0t56 0 56 0 56 0 56 0v180H20z" fill="#ffb02e"/><path d="M20 66q28-10 56 0t56 0 56 0 56 0 56 0v10q-28 10-56 0t-56 0-56 0-56 0-56 0z" fill="#ffe08a"/></g></g>
        <path d="M46 60h168l-20 126q-4 18-24 18H90q-20 0-24-18z" fill="none" stroke="#8d6a66" stroke-width="9"/><path d="M150 62h62l-20 126q-4 14-20 14h-34q18-70 12-140z" fill="#1c0b1e" opacity=".22"/>
        <path d="M34 48h192v16H34z" fill="#b08a80"/><path d="M34 58h192v6H34z" fill="#1c0b1e" opacity=".25"/><path d="M214 84h30v14h-32z" fill="#b08a80"/><path d="M46 84H16v14h32z" fill="#b08a80"/></svg>`;

    // A wax seal stamped with the signature: each byte sets one mark.
    function seal(bytes, good) {
        let marks = "";
        for (let i = 0; i < 24; i += 1) {
            const a = (i / 24) * Math.PI * 2, r = 20 + (bytes[i] / 255) * 26;
            marks += `${i ? "L" : "M"}${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
        }
        const edge = Array.from({ length: 20 }, (x, i) => { const a = (i / 20) * Math.PI * 2, r = 62 + (bytes[24 + i] / 255) * 10; return `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`; });
        const [c, d, l] = good ? ["#d63b32", "#a82a2a", "#f0695a"] : ["#8b7f86", "#6b6068", "#aaa0a6"];
        const half = (cls, clip) => `<g class="${cls}" clip-path="url(#${clip})"><path d="M${edge.join("L")}z" fill="${c}" stroke="${c}" stroke-width="10" stroke-linejoin="round"/><circle r="54" fill="${d}"/><circle cx="-1.500" cy="-1.500" r="51" fill="${c}"/><path d="${marks}z" fill="none" stroke="${d}" stroke-width="5" stroke-linejoin="round"/><path d="${marks}z" fill="none" stroke="${l}" stroke-width="2" stroke-linejoin="round" transform="translate(-1.500 -1.500)"/><circle r="8" fill="${d}"/></g>`;
        return `<svg viewBox="-90 -84 180 168" class="${good ? "whole" : "cracked"}" aria-hidden="true"><defs><clipPath id="sealL"><path d="M-90-90H6L-8-40 10-12-10 22 6 90H-90z"/></clipPath><clipPath id="sealR"><path d="M90-90H6L-8-40 10-12-10 22 6 90H90z"/></clipPath></defs>${half("half left", "sealL")}${half("half right", "sealR")}</svg>`;
    }

    const loco = () => `<svg viewBox="0 0 150 92" aria-hidden="true"><path d="M96 10h46v56H96z" fill="#e4573d"/><path d="M122 10h20v56h-20z" fill="#1c0b1e" opacity=".2"/><path d="M90 4h58v9H90z" fill="#3b2a45"/><path d="M104 20h26v20h-26z" fill="#fff0b8"/><path d="M22 30h78v36H22z" fill="#2f7f86"/><path d="M22 54h78v12H22z" fill="#1c0b1e" opacity=".2"/><path d="M34 30V10h16v20z" fill="#3b2a45"/><path d="M29 4h26v9H29z" fill="#ffc845"/><circle cx="22" cy="48" r="18" fill="#3b2a45"/><circle cx="20" cy="46" r="9" fill="#ffc845"/><path d="M4 66h138v9H4z" fill="#3b2a45"/>${window.MineArt.wheel(36, 76, 14)}${window.MineArt.wheel(72, 76, 14)}${window.MineArt.wheel(118, 76, 14)}</svg>`;

    // Ben's house at night, with his coin in a locked chest.
    const home = () => {
        let stars = "";
        for (let i = 0; i < 34; i += 1) stars += `<circle class="${i % 3 ? "" : "twinkle"}" style="animation-delay:${-(i % 7) * .6}s" cx="${(i * 97 + 31) % 600}" cy="${(i * 53 + 17) % 230}" r="${1.4 + (i % 3) * .7}" fill="#fff6d8"/>`;
        return `<svg viewBox="0 0 600 560" role="img" aria-label="Ben's cottage at night, with a locked chest in front of it">
            <defs><clipPath id="frame"><path d="M40 0H556q44 6 44 52V500q-4 58-60 60H48Q4 552 0 508V44Q4 4 40 0z"/></clipPath><linearGradient id="night" x2="0" y2="1"><stop stop-color="#1f1e4a"/><stop offset="1" stop-color="#7a4a78"/></linearGradient><radialGradient id="glow"><stop stop-color="#ffc845" stop-opacity=".75"/><stop offset="1" stop-color="#ffc845" stop-opacity="0"/></radialGradient></defs>
            <g clip-path="url(#frame)"><path d="M0 0h600v560H0z" fill="url(#night)"/>${stars}
            <circle cx="478" cy="96" r="40" fill="#fff1c9"/><circle cx="462" cy="86" r="36" fill="#34295a"/>
            <path d="M0 330q150-70 300-20t300-30v280H0z" fill="#3d4a6b"/><path d="M0 400q180-60 330-20t270-20v200H0z" fill="#2c4a57"/>
            ${tree(80, 420, 1.5, "#1f3f49")}${tree(520, 408, 1.7, "#1f3f49")}${tree(470, 414, 1.1, "#264d54")}
            <g id="cottage" class="dark-house">${cottage({ x: 290, y: 410, s: 1.55, wall: "#d9b36f", roof: "#4c5f99" })}</g>
            <path d="M0 440q200-50 400-14t200-8v150H0z" fill="#223c47"/>
            <circle id="shine" cx="300" cy="452" r="190" fill="url(#glow)" opacity="0"/>
            <path d="M210 420h180v40H210z" fill="#2a1520"/>
            <g id="lid" class="lid"><path d="M200 458q0-44 40-44h120q40 0 40 44z" fill="#b87543"/><path d="M330 414h30q40 0 40 44h-70z" fill="#1c0b1e" opacity=".2"/><path d="M226 458v-42l16-2v44zM358 458v-44l16 2v42z" fill="#ffc845"/></g>
            <g id="risen" class="risen">${window.MineArt.coin(300, 446, 34)}</g>
            <g><path d="M206 456h188v72H206z" fill="#9a5f36"/><path d="M330 456h64v72h-64z" fill="#1c0b1e" opacity=".2"/><path d="M206 484h188" stroke="#6d3f22" stroke-width="4"/><path d="M226 456h16v72h-16zM358 456h16v72h-16z" fill="#ffc845"/></g>
            <g id="lock"><path d="M278 444h44v44h-44z" fill="#ffe08a"/><path d="M308 444h14v44h-14z" fill="#d98a26"/><circle cx="300" cy="460" r="7" fill="#3b2430"/><path d="M297 462h6l3 16h-12z" fill="#3b2430"/></g>
            <g id="tryKey" class="try-key"></g></g></svg>`;
    };

    window.TravelArt = { key, crucible, seal, loco, home, plane };
})();
