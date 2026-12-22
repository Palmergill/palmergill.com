(function () {
    const form = document.getElementById("loginForm");
    const status = document.getElementById("loginStatus");
    const username = document.getElementById("username");
    const password = document.getElementById("password");
    const button = form.querySelector("button[type='submit']");

    function safeNextPath() {
        const params = new URLSearchParams(window.location.search);
        const next = params.get("next") || "/";
        try {
            const url = new URL(next, window.location.origin);
            if (url.origin !== window.location.origin) {
                return "/";
            }
            if (url.pathname === "/login" || url.pathname === "/login/") {
                return "/";
            }
            return `${url.pathname}${url.search}${url.hash}`;
        } catch {
            return "/";
        }
    }

    function setStatus(message, isSuccess) {
        status.textContent = message;
        status.classList.toggle("is-success", Boolean(isSuccess));
    }

    function setBusy(isBusy) {
        button.disabled = isBusy;
        button.querySelector("span").textContent = isBusy ? "Signing in" : "Sign in";
    }

    form.addEventListener("submit", async (event) => {
        event.preventDefault();

        const userValue = username.value.trim();
        const passwordValue = password.value;
        if (!userValue || !passwordValue) {
            setStatus("Enter both username and password.");
            return;
        }

        setBusy(true);
        setStatus("");

        try {
            const response = await fetch("/login/session", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                credentials: "same-origin",
                body: JSON.stringify({
                    username: userValue,
                    password: passwordValue,
                    next: safeNextPath(),
                }),
            });

            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                window.pgAnalytics?.track?.("login_failed", { status: response.status });
                throw new Error(data.error || "Unable to sign in.");
            }

            window.pgAnalytics?.track?.("login_success", { role: data.role });
            setStatus("Signed in. Opening page.", true);
            window.location.assign(data.redirect || safeNextPath());
        } catch (error) {
            setStatus(error.message || "Unable to sign in.");
            password.select();
        } finally {
            setBusy(false);
        }
    });

    // Discover signup availability from the API so this remains compatible
    // with deployments that have not picked up the open-signup backend yet.
    async function revealSignupPrompt() {
        const prompt = document.getElementById("signupPrompt");
        if (!prompt) return;

        try {
            const response = await fetch("/login/signup", {
                credentials: "same-origin",
                cache: "no-store",
                headers: { "Accept": "application/json" },
            });
            if (!response.ok) return;
            const data = await response.json();
            if (data.enabled) prompt.hidden = false;
        } catch {
            // Signup discovery is progressive enhancement — a failed check
            // just leaves the prompt hidden.
        }
    }

    // Passkeys: a browser that has used one here gets the passkey prompt
    // straight away; otherwise the username field's autofill lists any saved
    // passkey, and the button opens the prompt by hand. Only one request can
    // be pending, so each new one aborts the last.
    const passkeys = window.Passkeys;
    const passkeySection = document.getElementById("passkeySection");
    const passkeyButton = document.getElementById("passkeyButton");
    let autofillRequest = null;

    function passkeySignedIn(data) {
        window.pgAnalytics?.track?.("login_success", { role: data.role, method: "passkey" });
        setStatus("Signed in. Opening page.", true);
        window.location.assign(data.redirect || safeNextPath());
    }

    function focusUsername() {
        if (!document.activeElement || document.activeElement === document.body) username.focus();
    }

    async function startPasskeyAutofill() {
        if (!(await passkeys.conditionalSupported())) {
            focusUsername();
            return;
        }
        autofillRequest = new AbortController();
        try {
            passkeySignedIn(await passkeys.signIn({
                next: safeNextPath(),
                conditional: true,
                signal: autofillRequest.signal,
                onWaiting: focusUsername,
            }));
        } catch (error) {
            if (passkeys.isCancelled(error)) return;
            // Nobody asked for this request, so only a passkey the server turned
            // down is worth a message; a browser that can't do it stays quiet.
            if (error.status === 401) setStatus(error.message);
            focusUsername();
            // A passkey the server turned down: offer the list again so
            // another can be picked. Anything else (the options request
            // failing) would only fail again, so stop there.
            if (error.status === 401) startPasskeyAutofill();
        }
    }

    async function openRememberedPasskey() {
        const request = new AbortController();
        autofillRequest = request;
        try {
            passkeySignedIn(await passkeys.signIn({ next: safeNextPath(), signal: request.signal }));
            return;
        } catch (error) {
            // The button took over; it restarts autofill when it finishes.
            if (request.signal.aborted) return;
            if (error.status) setStatus(error.message || "Unable to sign in with a passkey.");
        }
        startPasskeyAutofill();
    }

    if (passkeys?.supported()) {
        passkeySection.hidden = false;
        passkeyButton.addEventListener("click", async () => {
            autofillRequest?.abort();
            passkeyButton.disabled = true;
            setStatus("");
            try {
                passkeySignedIn(await passkeys.signIn({ next: safeNextPath() }));
            } catch (error) {
                if (!passkeys.isCancelled(error)) {
                    window.pgAnalytics?.track?.("login_failed", { status: error.status, method: "passkey" });
                    // Without a status it's the browser's own wording, not ours.
                    setStatus((error.status && error.message) || "Unable to sign in with a passkey.");
                }
                // The click aborted the autofill request; put it back so the
                // username field offers passkeys again.
                startPasskeyAutofill();
            } finally {
                passkeyButton.disabled = false;
            }
        });
        if (passkeys.deviceHasPasskey()) openRememberedPasskey();
        else startPasskeyAutofill();
    } else {
        username.focus();
    }

    revealSignupPrompt();
})();
