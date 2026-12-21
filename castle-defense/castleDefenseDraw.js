// Castle Defense drawing: paints an engine state (castleDefenseGame.js) on a
// canvas. Shared by the daily puzzle (app.js) and the full game (siege.js),
// so both draw the same battlefield. Positions are in tile units.
(function (root) {
    const G = root.CastleDefenseGame;

    function circle(c, x, y, r, fill, stroke, lw) {
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        if (fill) {
            c.fillStyle = fill;
            c.fill();
        }
        if (stroke) {
            c.strokeStyle = stroke;
            c.lineWidth = lw || 0.03;
            c.stroke();
        }
    }

    function roundRect(c, x, y, w, h, r) {
        c.beginPath();
        c.moveTo(x + r, y);
        c.arcTo(x + w, y, x + w, y + h, r);
        c.arcTo(x + w, y + h, x, y + h, r);
        c.arcTo(x, y + h, x, y, r);
        c.arcTo(x, y, x + w, y, r);
        c.closePath();
    }

    // ---------- defenses ----------
    function drawTower(c, type, cx, cy, angle, time, alpha = 1) {
        c.save();
        c.globalAlpha = alpha;
        roundRect(c, cx - 0.4, cy - 0.4, 0.8, 0.8, 0.12);
        c.fillStyle = "#bdb5a6";
        c.fill();
        c.strokeStyle = "#857c6d";
        c.lineWidth = 0.05;
        c.stroke();

        if (type === "archer") {
            circle(c, cx, cy, 0.3, "#9a6a3c", "#6b4524", 0.05);
            circle(c, cx, cy, 0.17, "#7d5430");
            c.save();
            c.translate(cx, cy);
            c.rotate(angle);
            c.strokeStyle = "#3f2a16";
            c.lineWidth = 0.05;
            c.beginPath();
            c.arc(0.06, 0, 0.2, -1.2, 1.2);
            c.stroke();
            c.strokeStyle = "#e8e1d0";
            c.lineWidth = 0.025;
            c.beginPath();
            c.moveTo(-0.1, 0);
            c.lineTo(0.3, 0);
            c.stroke();
            c.restore();
        } else if (type === "cannon") {
            circle(c, cx, cy, 0.3, "#5b5650", "#36322e", 0.05);
            c.save();
            c.translate(cx, cy);
            c.rotate(angle);
            roundRect(c, -0.05, -0.1, 0.46, 0.2, 0.05);
            c.fillStyle = "#2f2c29";
            c.fill();
            circle(c, 0.41, 0, 0.06, "#1d1b19");
            c.restore();
            circle(c, cx, cy, 0.14, "#46423d");
        } else if (type === "frost") {
            const glow = 0.25 + Math.sin(time * 3) * 0.05;
            circle(c, cx, cy, 0.34, `rgba(160, 220, 255, ${glow})`);
            c.fillStyle = "#8fd0ee";
            c.strokeStyle = "#4f97ba";
            c.lineWidth = 0.04;
            c.beginPath();
            c.moveTo(cx, cy - 0.32);
            c.lineTo(cx + 0.18, cy);
            c.lineTo(cx, cy + 0.3);
            c.lineTo(cx - 0.18, cy);
            c.closePath();
            c.fill();
            c.stroke();
            c.fillStyle = "rgba(255,255,255,0.7)";
            c.beginPath();
            c.moveTo(cx - 0.02, cy - 0.24);
            c.lineTo(cx + 0.07, cy - 0.02);
            c.lineTo(cx - 0.08, cy - 0.02);
            c.closePath();
            c.fill();
        } else if (type === "mage") {
            circle(c, cx, cy + 0.04, 0.28, "#5f4489", "#3e2b5c", 0.05);
            circle(c, cx, cy - 0.04, 0.15, "#e2c9a6");
            const pulse = 0.09 + Math.sin(time * 5) * 0.02;
            circle(c, cx + 0.2, cy - 0.2, pulse + 0.06, "rgba(200, 170, 255, 0.35)");
            circle(c, cx + 0.2, cy - 0.2, pulse, "#d8c2ff", "#8e6cd1", 0.03);
        } else if (type === "sniper") {
            circle(c, cx, cy, 0.3, "#5d6b45", "#3b4529", 0.05);
            c.save();
            c.translate(cx, cy);
            c.rotate(angle);
            roundRect(c, -0.12, -0.035, 0.56, 0.07, 0.02);
            c.fillStyle = "#26231f";
            c.fill();
            roundRect(c, -0.02, -0.11, 0.2, 0.07, 0.03);
            c.fillStyle = "#3d3a35";
            c.fill();
            circle(c, 0.18, -0.075, 0.03, "#9fd4e8");
            c.restore();
            circle(c, cx, cy, 0.1, "#4a5636");
        } else if (type === "flame") {
            circle(c, cx, cy, 0.3, "#8a3b22", "#5a2414", 0.05);
            c.save();
            c.translate(cx, cy);
            c.rotate(angle);
            roundRect(c, -0.02, -0.07, 0.36, 0.14, 0.04);
            c.fillStyle = "#3a3330";
            c.fill();
            roundRect(c, 0.3, -0.1, 0.08, 0.2, 0.03);
            c.fillStyle = "#c9a24a";
            c.fill();
            c.restore();
            const flicker = 0.12 + Math.sin(time * 9) * 0.02;
            circle(c, cx, cy, flicker + 0.04, "rgba(255, 150, 50, 0.45)");
            circle(c, cx, cy, flicker, "#ffb347", "#d9601f", 0.03);
            circle(c, cx, cy, flicker * 0.45, "#fff0b0");
        }
        c.restore();
    }

    // `armed` is 0–1 for a mine re-arming; `active` means something is on the trap.
    function drawTrap(c, type, cx, cy, time, { alpha = 1, armed = 1, active = false } = {}) {
        c.save();
        c.globalAlpha = alpha;
        if (type === "spikes") {
            roundRect(c, cx - 0.32, cy - 0.32, 0.64, 0.64, 0.06);
            c.fillStyle = "#77736c";
            c.fill();
            c.strokeStyle = "#4f4c47";
            c.lineWidth = 0.03;
            c.stroke();
            const lift = active ? 0.04 : 0;
            for (let i = 0; i < 3; i++) {
                for (let j = 0; j < 3; j++) {
                    const sx = cx - 0.2 + i * 0.2;
                    const sy = cy - 0.2 + j * 0.2;
                    c.fillStyle = "#d9d6cf";
                    c.beginPath();
                    c.moveTo(sx, sy - 0.08 - lift);
                    c.lineTo(sx + 0.06, sy + 0.05);
                    c.lineTo(sx - 0.06, sy + 0.05);
                    c.closePath();
                    c.fill();
                }
            }
        } else if (type === "tar") {
            c.fillStyle = "#2b2420";
            c.beginPath();
            c.ellipse(cx, cy, 0.36, 0.3, 0.3, 0, Math.PI * 2);
            c.fill();
            c.fillStyle = "rgba(255, 255, 255, 0.12)";
            c.beginPath();
            c.ellipse(cx - 0.12, cy - 0.1, 0.12, 0.05, 0.3, 0, Math.PI * 2);
            c.fill();
            for (let i = 0; i < 3; i++) {
                const t = (time * 0.7 + i / 3) % 1;
                circle(c, cx + Math.sin(i * 2.1) * 0.18, cy + Math.cos(i * 1.7) * 0.12, 0.03 + t * 0.04, null, `rgba(120, 100, 85, ${1 - t})`, 0.02);
            }
        } else if (type === "mine") {
            circle(c, cx, cy, 0.24, "#4d4a45", "#2a2825", 0.035);
            circle(c, cx, cy, 0.15, "#6a665f");
            const ready = armed >= 1;
            const blink = ready ? 0.5 + 0.5 * Math.sin(time * 6) : 0.2;
            circle(c, cx, cy, 0.06, ready ? `rgba(230, 70, 50, ${0.5 + blink * 0.5})` : "#5a3a30");
            if (!ready) {
                c.strokeStyle = "rgba(255, 255, 255, 0.7)";
                c.lineWidth = 0.035;
                c.beginPath();
                c.arc(cx, cy, 0.3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * armed);
                c.stroke();
            }
        }
        c.restore();
    }

    function iconCanvas(type, size) {
        const c = document.createElement("canvas");
        c.width = size * 2;
        c.height = size * 2;
        const ic = c.getContext("2d");
        ic.setTransform(size * 2, 0, 0, size * 2, 0, 0);
        if (G.DEFENSES[type].kind === "trap") {
            roundRect(ic, 0.06, 0.06, 0.88, 0.88, 0.14);
            ic.fillStyle = "#c4a06b";
            ic.fill();
            drawTrap(ic, type, 0.5, 0.5, 0);
        } else {
            drawTower(ic, type, 0.5, 0.5, -Math.PI / 4, 0);
        }
        return c;
    }

    function create(canvas) {
        const ctx = canvas.getContext("2d");
        let map = null;
        let scale = 60;
        let dpr = 1;
        let background = null;

        // ---------- drawing helpers ----------
        function noise(x, y) {
            const v = Math.sin(x * 127.1 + y * 311.7 + (map.seed % 1000)) * 43758.5453;
            return v - Math.floor(v);
        }

        function text(str, x, y, size, color, outline = true) {
            ctx.save();
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.font = `800 ${Math.max(10, (size * scale) / dpr)}px "Plus Jakarta Sans", system-ui, sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            if (outline) {
                ctx.lineWidth = 3;
                ctx.strokeStyle = "rgba(30, 26, 20, 0.6)";
                ctx.strokeText(str, (x * scale) / dpr, (y * scale) / dpr);
            }
            ctx.fillStyle = color;
            ctx.fillText(str, (x * scale) / dpr, (y * scale) / dpr);
            ctx.restore();
        }

        // ---------- static background ----------
        function paintBackground() {
            const off = document.createElement("canvas");
            off.width = canvas.width;
            off.height = canvas.height;
            const c = off.getContext("2d");
            c.setTransform(scale, 0, 0, scale, 0, 0);

            for (let x = 0; x < G.SIZE; x++) {
                for (let y = 0; y < G.SIZE; y++) {
                    const n = noise(x, y);
                    c.fillStyle = (x + y) % 2 ? "#79a456" : "#74a051";
                    c.fillRect(x, y, 1.01, 1.01);
                    for (let i = 0; i < 5; i++) {
                        const tx = x + noise(x + i, y * 3) * 0.9 + 0.05;
                        const ty = y + noise(x * 2, y + i) * 0.9 + 0.05;
                        c.strokeStyle = "rgba(60, 100, 40, 0.4)";
                        c.lineWidth = 0.02;
                        c.beginPath();
                        c.moveTo(tx, ty);
                        c.lineTo(tx - 0.03, ty - 0.08);
                        c.moveTo(tx + 0.035, ty);
                        c.lineTo(tx + 0.055, ty - 0.07);
                        c.stroke();
                    }
                    if (n > 0.9) circle(c, x + 0.3, y + 0.7, 0.035, "#e9d56b");
                    if (n < 0.06) circle(c, x + 0.7, y + 0.3, 0.035, "#f0f0ea");
                }
            }


            const pts = map.waypoints;
            c.lineJoin = "round";
            c.lineCap = "butt";
            const road = (width, color) => {
                c.strokeStyle = color;
                c.lineWidth = width;
                c.beginPath();
                pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
                c.stroke();
            };
            road(0.86, "#8e6f45");
            road(0.74, "#b8925f");
            road(0.42, "#c4a06b");
            for (let d = 0.3; d < map.length - 0.5; d += 0.4) {
                const p = G.pointAt(map, d);
                const o = (noise(d, 3) - 0.5) * 0.5;
                circle(c, p.x + p.dy * o, p.y - p.dx * o, 0.025 + noise(d, 7) * 0.02, "rgba(110, 82, 50, 0.55)");
            }

            // Footprints where the horde walks on, so the entrance reads at a glance.
            const e = map.waypoints[1];
            const f = map.waypoints[2];
            c.fillStyle = "rgba(70, 50, 30, 0.5)";
            for (let i = 0; i < 4; i++) {
                const t = -0.4 + i * 0.22;
                const side = i % 2 ? 0.09 : -0.09;
                const px = e.x + (f.x - e.x) * t + side * (f.y - e.y);
                const py = e.y + (f.y - e.y) * t - side * (f.x - e.x);
                c.beginPath();
                c.ellipse(px, py, 0.05, 0.032, Math.atan2(f.y - e.y, f.x - e.x), 0, Math.PI * 2);
                c.fill();
            }

            map.obstacles.forEach((o) => {
                const cx = o.x + 0.5;
                const cy = o.y + 0.5;
                if (o.kind === "rock") {
                    circle(c, cx + 0.05, cy + 0.08, 0.3, "rgba(30, 40, 20, 0.25)");
                    c.fillStyle = "#9a9488";
                    c.strokeStyle = "#6f6a60";
                    c.lineWidth = 0.03;
                    c.beginPath();
                    c.moveTo(cx - 0.3, cy + 0.15);
                    c.lineTo(cx - 0.18, cy - 0.2);
                    c.lineTo(cx + 0.08, cy - 0.28);
                    c.lineTo(cx + 0.3, cy - 0.05);
                    c.lineTo(cx + 0.24, cy + 0.2);
                    c.closePath();
                    c.fill();
                    c.stroke();
                    c.fillStyle = "rgba(255,255,255,0.18)";
                    c.beginPath();
                    c.moveTo(cx - 0.16, cy - 0.15);
                    c.lineTo(cx + 0.06, cy - 0.22);
                    c.lineTo(cx - 0.02, cy - 0.05);
                    c.closePath();
                    c.fill();
                } else {
                    circle(c, cx + 0.05, cy + 0.1, 0.36, "rgba(30, 50, 20, 0.25)");
                    circle(c, cx, cy, 0.34, "#3f6b32");
                    circle(c, cx - 0.1, cy - 0.09, 0.22, "#4f8040");
                    circle(c, cx + 0.1, cy + 0.06, 0.18, "#467538");
                    circle(c, cx - 0.14, cy - 0.14, 0.07, "rgba(255,255,255,0.12)");
                }
            });

            return off;
        }

        // ---------- castle ----------
        function drawCastle(state) {
            const { x, y } = map.castle;
            const cx = x + 0.5;
            const cy = y + 0.5;
            const prev = map.path[map.path.length - 2];
            const facing = Math.atan2(prev[1] - y, prev[0] - x);
            const hpRatio = state.hp / state.maxHp;
            const dark = "#7d7466";
            const clock = performance.now() / 1000;

            circle(ctx, cx + 0.06, cy + 0.08, 0.5, "rgba(30, 40, 20, 0.25)");
            roundRect(ctx, cx - 0.4, cy - 0.4, 0.8, 0.8, 0.06);
            ctx.fillStyle = "#b8b0a1";
            ctx.fill();
            ctx.strokeStyle = dark;
            ctx.lineWidth = 0.035;
            ctx.stroke();
            ctx.strokeStyle = "rgba(90, 80, 68, 0.3)";
            ctx.lineWidth = 0.015;
            for (let row = 1; row < 4; row++) {
                ctx.beginPath();
                ctx.moveTo(cx - 0.4, cy - 0.4 + row * 0.2);
                ctx.lineTo(cx + 0.4, cy - 0.4 + row * 0.2);
                ctx.stroke();
            }

            roundRect(ctx, cx - 0.2, cy - 0.2, 0.4, 0.4, 0.04);
            ctx.fillStyle = "#cbc4b6";
            ctx.fill();
            ctx.strokeStyle = dark;
            ctx.lineWidth = 0.03;
            ctx.stroke();

            [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy]) => {
                circle(ctx, cx + sx * 0.38, cy + sy * 0.38, 0.15, "#a9a192", dark, 0.03);
                circle(ctx, cx + sx * 0.38, cy + sy * 0.38, 0.08, "#8e8576");
            });

            // gate, facing the road
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(facing);
            ctx.fillStyle = "#4a3a2a";
            roundRect(ctx, 0.3, -0.13, 0.12, 0.26, 0.04);
            ctx.fill();
            ctx.restore();

            ctx.strokeStyle = "#4b4237";
            ctx.lineWidth = 0.025;
            ctx.beginPath();
            ctx.moveTo(cx, cy + 0.1);
            ctx.lineTo(cx, cy - 0.38);
            ctx.stroke();
            const flutter = Math.sin(clock * 4) * 0.03;
            ctx.fillStyle = "#b5523f";
            ctx.beginPath();
            ctx.moveTo(cx, cy - 0.38);
            ctx.quadraticCurveTo(cx + 0.14, cy - 0.36 + flutter, cx + 0.28, cy - 0.31);
            ctx.lineTo(cx, cy - 0.22);
            ctx.fill();

            if (hpRatio < 0.6) {
                ctx.strokeStyle = "rgba(50, 40, 30, 0.75)";
                ctx.lineWidth = 0.025;
                ctx.beginPath();
                ctx.moveTo(cx + 0.25, cy - 0.38);
                ctx.lineTo(cx + 0.16, cy - 0.24);
                ctx.lineTo(cx + 0.24, cy - 0.12);
                ctx.moveTo(cx - 0.3, cy + 0.1);
                ctx.lineTo(cx - 0.2, cy + 0.22);
                ctx.stroke();
            }
            if (hpRatio < 0.35) {
                for (let i = 0; i < 3; i++) {
                    const t = (clock / 1.6 + i / 3) % 1;
                    circle(ctx, cx + 0.1 + Math.sin(t * 6 + i) * 0.06, cy - 0.2 - t * 0.6, 0.08 + t * 0.14, `rgba(70, 64, 58, ${0.5 * (1 - t)})`);
                }
            }
        }

        function drawDefense(c, state, d, time, alpha = 1) {
            if (G.DEFENSES[d.type].kind === "trap") {
                const s = G.statsOf(state, { type: d.type, level: d.level || 1 });
                const armed = d.type === "mine" && d.cooldown > 0 ? 1 - d.cooldown / s.rearm : 1;
                drawTrap(c, d.type, d.x + 0.5, d.y + 0.5, time, { alpha, armed, active: d.active });
            } else {
                drawTower(c, d.type, d.x + 0.5, d.y + 0.5, d.angle ?? -Math.PI / 2, time, alpha);
            }
        }

        // A small numbered badge in the corner once something has levelled.
        function drawLevel(state, d) {
            if (d.level < 2) return;
            const bx = d.x + 0.82;
            const by = d.y + 0.82;
            const top = state.mode === "siege" ? G.SIEGE.maxLevel : G.MAX_LEVEL;
            circle(ctx, bx, by, 0.15, d.level >= top ? "#e2b746" : "#fff7e0", "#8d6a1c", 0.025);
            text(String(d.level), bx, by + 0.005, 0.17, "#5a4310", false);
        }

        // ---------- zombies ----------
        const ZOMBIE_LOOK = {
            walker: { cloth: "#7d6e5a", skin: "#8fb06a" },
            runner: { cloth: "#a5584a", skin: "#a3c27a" },
            brute: { cloth: "#4b5a6b", skin: "#6f8f50" },
            king: { cloth: "#5b2d6e", skin: "#7c9a5c" }
        };

        function drawZombie(state, z) {
            const look = ZOMBIE_LOOK[z.type];
            const r = z.radius;
            const sway = Math.sin(state.time * (z.type === "runner" ? 14 : 7) + z.id) * r * 0.18;
            const px = -z.dy;
            const py = z.dx;
            const x = z.x + px * sway;
            const y = z.y + py * sway;

            circle(ctx, x + 0.03, y + 0.05, r, "rgba(20, 30, 10, 0.25)");

            ctx.strokeStyle = look.skin;
            ctx.lineWidth = r * 0.32;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(x + px * r * 0.7, y + py * r * 0.7);
            ctx.lineTo(x + px * r * 0.6 + z.dx * r * 1.3, y + py * r * 0.6 + z.dy * r * 1.3);
            ctx.moveTo(x - px * r * 0.7, y - py * r * 0.7);
            ctx.lineTo(x - px * r * 0.6 + z.dx * r * 1.35, y - py * r * 0.6 + z.dy * r * 1.35);
            ctx.stroke();

            circle(ctx, x, y, r, look.cloth, "rgba(30, 24, 18, 0.6)", 0.025);
            const hx = x + z.dx * r * 0.35;
            const hy = y + z.dy * r * 0.35;
            circle(ctx, hx, hy, r * 0.58, look.skin, "rgba(40, 60, 25, 0.7)", 0.02);
            const ex = z.dx * r * 0.32;
            const ey = z.dy * r * 0.32;
            circle(ctx, hx + ex + px * r * 0.2, hy + ey + py * r * 0.2, r * 0.1, "#e8402f");
            circle(ctx, hx + ex - px * r * 0.2, hy + ey - py * r * 0.2, r * 0.1, "#e8402f");

            if (z.type === "king") {
                ctx.fillStyle = "#e2b746";
                ctx.strokeStyle = "#8d6a1c";
                ctx.lineWidth = 0.02;
                const cw = r * 0.55;
                ctx.beginPath();
                ctx.moveTo(hx - cw, hy - r * 0.05);
                ctx.lineTo(hx - cw, hy - r * 0.55);
                ctx.lineTo(hx - cw * 0.5, hy - r * 0.3);
                ctx.lineTo(hx, hy - r * 0.65);
                ctx.lineTo(hx + cw * 0.5, hy - r * 0.3);
                ctx.lineTo(hx + cw, hy - r * 0.55);
                ctx.lineTo(hx + cw, hy - r * 0.05);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }

            if (G.isSlowed(state, z)) circle(ctx, x, y, r + 0.04, null, "rgba(150, 215, 255, 0.9)", 0.035);
            if (z.burnUntil > state.time) {
                for (let i = 0; i < 3; i++) {
                    const t = (state.time * 2.2 + i / 3 + z.id * 0.37) % 1;
                    const fx = x + Math.sin(i * 2.4 + z.id) * r * 0.6;
                    circle(ctx, fx, y - r * 0.2 - t * r * 1.4, r * (0.32 - t * 0.2), `rgba(255, ${150 + Math.round(t * 80)}, 60, ${0.85 * (1 - t)})`);
                }
            }
            if (z.hitFlash > 0) circle(ctx, x, y, r, `rgba(255,255,255,${z.hitFlash * 4})`);

            if (z.hp < z.maxHp) {
                const bw = Math.max(0.36, r * 2);
                const bx = z.x - bw / 2;
                const by = z.y - r - 0.14;
                ctx.fillStyle = "rgba(20, 20, 20, 0.6)";
                ctx.fillRect(bx, by, bw, 0.06);
                const ratio = Math.max(0, z.hp / z.maxHp);
                ctx.fillStyle = ratio > 0.5 ? "#8fd16a" : ratio > 0.25 ? "#e6c14a" : "#e3573e";
                ctx.fillRect(bx, by, bw * ratio, 0.06);
            }
        }

        // ---------- projectiles & effects ----------
        function drawProjectile(p) {
            const ang = Math.atan2(p.ty - p.y, p.tx - p.x);
            if (p.kind === "arrow") {
                ctx.strokeStyle = "#4a3320";
                ctx.lineWidth = 0.035;
                ctx.beginPath();
                ctx.moveTo(p.x - Math.cos(ang) * 0.2, p.y - Math.sin(ang) * 0.2);
                ctx.lineTo(p.x, p.y);
                ctx.stroke();
                circle(ctx, p.x, p.y, 0.025, "#d9d2c0");
            } else if (p.kind === "shell") {
                circle(ctx, p.x, p.y, 0.08, "#262321", "#000", 0.02);
            } else if (p.kind === "shard") {
                ctx.save();
                ctx.translate(p.x, p.y);
                ctx.rotate(ang);
                ctx.fillStyle = "#c6ecff";
                ctx.beginPath();
                ctx.moveTo(0.12, 0);
                ctx.lineTo(0, 0.05);
                ctx.lineTo(-0.12, 0);
                ctx.lineTo(0, -0.05);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            }
        }

        function drawEffect(e) {
            const t = 1 - e.ttl / e.life;
            if (e.kind === "points") {
                text(e.text, e.x, e.y - 0.2 - t * 0.4, 0.2, "#ffd866");
            } else if (e.kind === "breach") {
                text(e.text, e.x, e.y - t * 0.4, 0.3, "#ff7a62");
            } else if (e.kind === "levelup") {
                circle(ctx, e.x, e.y, 0.45 + t * 0.3, null, `rgba(255, 216, 102, ${1 - t})`, 0.05);
                text(e.text, e.x, e.y - 0.55 - t * 0.25, 0.24, "#ffe08a");
            } else if (e.kind === "splat") {
                circle(ctx, e.x, e.y, e.r * (1 + t * 0.4), `rgba(70, 90, 40, ${0.55 * (1 - t)})`);
            } else if (e.kind === "boom") {
                circle(ctx, e.x, e.y, e.r * (0.4 + t * 0.6), `rgba(255, 170, 70, ${0.55 * (1 - t)})`);
                circle(ctx, e.x, e.y, e.r * 0.35 * (1 - t), `rgba(255, 240, 180, ${0.8 * (1 - t)})`);
            } else if (e.kind === "frost") {
                circle(ctx, e.x, e.y, e.r * (0.4 + t * 0.6), `rgba(190, 235, 255, ${0.35 * (1 - t)})`, `rgba(220, 245, 255, ${0.9 * (1 - t)})`, 0.03);
            } else if (e.kind === "flame") {
                // A spray from the nozzle that widens into a fireball on the target.
                const a = 1 - t;
                const ang = Math.atan2(e.ty - e.y, e.tx - e.x);
                const len = Math.hypot(e.tx - e.x, e.ty - e.y);
                ctx.save();
                ctx.translate(e.x, e.y);
                ctx.rotate(ang);
                ctx.fillStyle = `rgba(255, 140, 50, ${0.55 * a})`;
                ctx.beginPath();
                ctx.moveTo(0.3, -0.05);
                ctx.lineTo(len, -e.r * 0.7);
                ctx.lineTo(len, e.r * 0.7);
                ctx.lineTo(0.3, 0.05);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
                circle(ctx, e.tx, e.ty, e.r * (0.5 + t * 0.5), `rgba(255, 120, 40, ${0.45 * a})`);
                circle(ctx, e.tx, e.ty, e.r * 0.3 * a, `rgba(255, 230, 150, ${0.8 * a})`);
            } else if (e.kind === "shot") {
                // A tracer from the muzzle and a puff where it lands.
                const a = 1 - t;
                const ang = Math.atan2(e.ty - e.y, e.tx - e.x);
                ctx.save();
                ctx.strokeStyle = `rgba(255, 244, 200, ${0.9 * a})`;
                ctx.lineWidth = 0.03;
                ctx.beginPath();
                ctx.moveTo(e.x + Math.cos(ang) * 0.44, e.y + Math.sin(ang) * 0.44);
                ctx.lineTo(e.tx, e.ty);
                ctx.stroke();
                ctx.restore();
                circle(ctx, e.tx, e.ty, 0.08 + t * 0.12, `rgba(255, 230, 160, ${0.7 * a})`);
            } else if (e.kind === "bolt") {
                ctx.save();
                ctx.lineJoin = "round";
                [[0.1, "rgba(190, 160, 255, 0.5)"], [0.035, "#f4eeff"]].forEach(([lw, color]) => {
                    ctx.strokeStyle = color;
                    ctx.lineWidth = lw;
                    ctx.beginPath();
                    e.points.forEach((p, i) => {
                        if (!i) {
                            ctx.moveTo(p.x, p.y);
                            return;
                        }
                        const prev = e.points[i - 1];
                        ctx.lineTo((prev.x + p.x) / 2 + (noise(i, e.ttl * 100) - 0.5) * 0.25, (prev.y + p.y) / 2 + (noise(e.ttl * 100, i) - 0.5) * 0.25);
                        ctx.lineTo(p.x, p.y);
                    });
                    ctx.stroke();
                });
                ctx.restore();
            }
        }

        function drawRange(cx, cy, range, strong, ok = true) {
            circle(
                ctx, cx, cy, range,
                ok ? `rgba(255, 255, 255, ${strong ? 0.16 : 0.07})` : "rgba(230, 80, 60, 0.14)",
                ok ? `rgba(255, 255, 255, ${strong ? 0.8 : 0.35})` : "rgba(230, 80, 60, 0.7)",
                0.025
            );
        }


        // A frame: the ground, then everything on it. `under` draws on the
        // ground beneath every piece, `over` on top of everything.
        function scene(state, time, { under, over } = {}) {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            if (background) ctx.drawImage(background, 0, 0);
            ctx.setTransform(scale, 0, 0, scale, 0, 0);
            if (under) under(ctx);
            state.defenses.forEach((d) => {
                if (d.kind === "trap") drawDefense(ctx, state, d, time);
            });
            drawCastle(state);
            state.effects.forEach((e) => {
                if (e.kind === "splat") drawEffect(e);
            });
            state.defenses.forEach((d) => {
                if (d.kind === "tower") drawDefense(ctx, state, d, time);
            });
            state.zombies.forEach((z) => drawZombie(state, z));
            state.projectiles.forEach(drawProjectile);
            state.defenses.forEach((d) => drawLevel(state, d));
            state.effects.forEach((e) => {
                if (e.kind !== "splat") drawEffect(e);
            });
            if (over) over(ctx);
        }

        // Fit the canvas to `width` CSS pixels, square.
        function resize(width) {
            if (!width) return;
            dpr = Math.min(root.devicePixelRatio || 1, 2);
            canvas.width = Math.round(width * dpr);
            canvas.height = canvas.width;
            scale = canvas.width / G.SIZE;
            if (map) background = paintBackground();
        }

        function setMap(next) {
            map = next;
            background = canvas.width ? paintBackground() : null;
        }

        return { ctx, scene, resize, setMap, drawDefense, drawRange, text };
    }

    root.CastleDefenseDraw = { create, iconCanvas, drawTower, drawTrap, circle, roundRect };
})(typeof self !== "undefined" ? self : this);
