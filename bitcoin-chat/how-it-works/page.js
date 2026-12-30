// What every part of the guide shares: the pause button, the section links
// that follow the scroll, the wavy layer edges, and canvas helpers.
(function () {
    const $ = (id) => document.getElementById(id);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const whole = (n) => Math.round(n).toLocaleString("en-US");
    let paused = false;
    const moving = () => !paused && !calm.matches;

    // Whether each element is on screen, so nothing is drawn unseen.
    const seen = new Map();
    const watcher = new IntersectionObserver((entries) => entries.forEach((e) => seen.set(e.target, e.isIntersecting)), { rootMargin: "80px" });
    const watch = (el) => { seen.set(el, false); watcher.observe(el); };

    // Sizes a canvas to its box and returns a 2D context in CSS pixels.
    function fit(canvas) {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
            canvas.width = Math.round(w * ratio);
            canvas.height = Math.round(h * ratio);
        }
        const ctx = canvas.getContext("2d");
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        return { ctx, w, h };
    }

    // Runs `change`, which may move elements between parents, then slides each
    // one from where it was to where it is now.
    function glide(elements, change, lift = 0) {
        const before = elements.map((el) => (el.isConnected ? el.getBoundingClientRect() : null));
        change();
        if (!moving()) return;
        elements.forEach((el, i) => {
            const a = before[i];
            if (!a || !el.isConnected) return;
            const b = el.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
            if (!dx && !dy) return;
            const frames = [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }];
            if (lift) frames.splice(1, 0, { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - lift}px) rotate(12deg)`, offset: 0.5 });
            el.animate(frames, { duration: 480, easing: "ease-in-out" });
        });
    }

    $("heroArt").innerHTML = window.HERO();
    const layers = [...document.querySelectorAll(".layer")];
    layers.slice(1).forEach((layer, i) => {
        layer.insertAdjacentHTML("afterbegin", `<svg class="edge" viewBox="0 0 1440 60" preserveAspectRatio="none" aria-hidden="true"><path d="${window.MineArt.EDGES[i]}" fill="currentColor"/></svg>`);
    });

    $("pause").addEventListener("click", () => {
        paused = !paused;
        document.body.classList.toggle("still", paused);
        $("pause").textContent = paused ? "Play animations" : "Pause animations";
        $("pause").setAttribute("aria-pressed", String(paused));
    });

    // The marker beside the links rides to wherever the reader is.
    const lift = $("lift");
    lift.innerHTML = `<i aria-hidden="true"></i>${layers.map((l) => `<a href="#${l.id}">${l.dataset.stop}</a>`).join("")}`;
    const stops = [...lift.querySelectorAll("a")], cage = lift.querySelector("i");
    function ride() {
        const eye = window.innerHeight * 0.45;
        let at = 0;
        layers.forEach((layer, i) => {
            const box = layer.getBoundingClientRect();
            if (box.top <= eye) at = i + Math.min(0.999, (eye - box.top) / box.height);
        });
        cage.style.transform = `translateY(${Math.min(at, layers.length - 1) * 52}px)`;
        lift.classList.toggle("on", layers[0].getBoundingClientRect().top < eye);
        stops.forEach((a, i) => (i === Math.floor(at) ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
    }
    let riding = false;
    window.addEventListener("scroll", () => {
        if (riding) return;
        riding = true;
        requestAnimationFrame(() => { riding = false; ride(); });
    }, { passive: true });
    ride();

    window.Page = { $, whole, moving, seen, watch, fit, glide };
})();
