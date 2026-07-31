/* ==========================================================================
   DAYFLOW — Productivity Dashboard
   Vanilla JavaScript. No frameworks, no build step.

   Structure of this file:
     1.  Config & constants
     2.  Generic utilities (storage, DOM helpers, formatting)
     3.  Toast notifications
     4.  Theme (light/dark) module
     5.  Navigation module (dashboard <-> fullscreen feature views)
     6.  Clock + dynamic background module
     7.  Todo List module
     8.  Daily Planner module
     9.  Daily Goals module
     10. Motivation Quotes module
     11. Pomodoro Timer module
     12. Weather module
     13. App init
   ========================================================================== */

/* --------------------------------------------------------------------------
   1. CONFIG & CONSTANTS
   -------------------------------------------------------------------------- */
const CONFIG = {
    // Weather runs on Open-Meteo (forecast + geocoding) and BigDataCloud (reverse
    // geocoding) — both are free and require NO API key or signup, so the
    // feature works immediately with zero setup.
    WEATHER_FORECAST_URL: "https://api.open-meteo.com/v1/forecast",
    WEATHER_GEOCODE_URL: "https://geocoding-api.open-meteo.com/v1/search",
    WEATHER_REVERSE_GEOCODE_URL: "https://api.bigdatacloud.net/data/reverse-geocode-client",
    WEATHER_UNITS: "metric", // "metric" = Celsius + km/h, "imperial" = Fahrenheit + mph
    FALLBACK_CITY: "London",

    QUOTE_API_URL: "https://api.quotable.io/random",

    PLANNER_START_HOUR: 6,  // 6 AM
    PLANNER_END_HOUR: 23,   // 11 PM (inclusive)
};

const STORAGE_KEYS = {
    THEME: "dayflow:theme",
    TODOS: "dayflow:todos",
    PLANNER: "dayflow:planner",
    GOALS: "dayflow:goals",
    POMODORO_COUNT: "dayflow:pomodoroCount",
};

// A small curated set of quotes used whenever the live API can't be reached,
// so Motivation never shows a broken/empty card.
const OFFLINE_QUOTES = [
    { text: "The secret of getting ahead is getting started.", author: "Mark Twain" },
    { text: "Focus on being productive instead of busy.", author: "Tim Ferriss" },
    { text: "Well done is better than well said.", author: "Benjamin Franklin" },
    { text: "You don't have to be great to start, but you have to start to be great.", author: "Zig Ziglar" },
    { text: "Small daily improvements are the key to staggering long-term results.", author: "Robin Sharma" },
    { text: "Discipline is choosing between what you want now and what you want most.", author: "Abraham Lincoln" },
    { text: "Action is the foundational key to all success.", author: "Pablo Picasso" },
];

/* --------------------------------------------------------------------------
   2. GENERIC UTILITIES
   -------------------------------------------------------------------------- */
const qs = (selector, scope = document) => scope.querySelector(selector);
const qsa = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));

/** Pads a number to two digits: 7 -> "07" */
const pad2 = (n) => String(n).padStart(2, "0");

/** Reads and JSON-parses a Local Storage key. Returns fallback on any failure. */
function loadJSON(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch (err) {
        console.error(`Dayflow: failed to read "${key}" from storage`, err);
        return fallback;
    }
}

/** JSON-stringifies and writes a value to Local Storage. */
function saveJSON(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
        console.error(`Dayflow: failed to save "${key}" to storage`, err);
    }
}

/** Debounce: delays calling fn until `wait` ms after the last call. */
function debounce(fn, wait = 400) {
    let timeoutId;
    return (...args) => {
        clearTimeout(timeoutId);
        timeoutId = setTimeout(() => fn(...args), wait);
    };
}

/** Generates a reasonably unique id for list items. */
function makeId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Escapes text before inserting as HTML, so user input can never break markup. */
function escapeHTML(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
}

/* --------------------------------------------------------------------------
   3. TOAST NOTIFICATIONS
   -------------------------------------------------------------------------- */
const toastContainer = qs("#toastContainer");

/**
 * Shows a temporary toast message.
 * @param {string} message
 * @param {"default"|"success"|"error"} type
 */
function showToast(message, type = "default") {
    const toast = document.createElement("div");
    toast.className = `toast${type !== "default" ? ` toast--${type}` : ""}`;
    toast.textContent = message;
    toastContainer.appendChild(toast);

    setTimeout(() => {
        toast.classList.add("is-leaving");
        toast.addEventListener("animationend", () => toast.remove(), { once: true });
    }, 3800);
}

/* --------------------------------------------------------------------------
   4. THEME MODULE
   -------------------------------------------------------------------------- */
const ThemeModule = (() => {
    const toggleBtn = qs("#themeToggle");

    function apply(theme) {
        document.body.setAttribute("data-theme", theme);
        toggleBtn.setAttribute("aria-pressed", String(theme === "light"));
        toggleBtn.setAttribute("aria-label", theme === "light" ? "Switch to dark mode" : "Switch to light mode");
    }

    function init() {
        // Respect a previously saved choice; otherwise default to dark (per spec).
        const saved = localStorage.getItem(STORAGE_KEYS.THEME);
        apply(saved === "light" ? "light" : "dark");

        toggleBtn.addEventListener("click", () => {
            const next = document.body.getAttribute("data-theme") === "dark" ? "light" : "dark";
            apply(next);
            localStorage.setItem(STORAGE_KEYS.THEME, next);
        });
    }

    return { init };
})();

/* --------------------------------------------------------------------------
   5. NAVIGATION MODULE
   Handles the dashboard <-> fullscreen feature view swap.
   Only one .view is ever visible; toggling [hidden] also updates aria-hidden.
   -------------------------------------------------------------------------- */
const NavigationModule = (() => {
    let activeView = "dashboard";
    let isTransitioning = false; // guards against rapid double-clicks

    // Called by other modules right before a feature view is shown, so they
    // can lazy-load data (e.g. fetch a quote only the first time it's opened).
    const onOpenCallbacks = {};

    function registerOnOpen(feature, callback) {
        onOpenCallbacks[feature] = callback;
    }

    function showView(name) {
        if (isTransitioning || name === activeView) return;
        isTransitioning = true;

        const current = qs(`[data-view="${activeView}"]`);
        const next = qs(`[data-view="${name}"]`);
        if (!next) { isTransitioning = false; return; }

        if (current) {
            current.hidden = true;
            current.setAttribute("aria-hidden", "true");
        }
        next.hidden = false;
        next.setAttribute("aria-hidden", "false");

        activeView = name;
        window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });

        if (onOpenCallbacks[name]) onOpenCallbacks[name]();

        // Small guard window so a second click can't fire mid-transition.
        setTimeout(() => { isTransitioning = false; }, 200);
    }

    function init() {
        // Event delegation: one listener handles every feature card.
        qs("#cardsGrid").addEventListener("click", (e) => {
            const card = e.target.closest("[data-feature]");
            if (card) showView(card.dataset.feature);
        });

        // Event delegation: one listener handles every "Back" button.
        document.addEventListener("click", (e) => {
            if (e.target.closest("[data-back]")) showView("dashboard");
        });

        // Escape key returns to dashboard from anywhere.
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && activeView !== "dashboard") showView("dashboard");
        });
    }

    return { init, showView, registerOnOpen };
})();

/* --------------------------------------------------------------------------
   6. CLOCK + DYNAMIC BACKGROUND MODULE
   Drives: topbar mini clock, dashboard hero date, fullscreen clock view,
   and the aurora background's time-of-day period.
   -------------------------------------------------------------------------- */
const ClockModule = (() => {
    const topbarTime = qs("#topbarTime");
    const topbarDate = qs("#topbarDate");
    const heroGreeting = qs("#heroGreeting");
    const heroDateFull = qs("#heroDateFull");
    const clockGreeting = qs("#clockGreeting");
    const clockFullTime = qs("#clockFullTime");
    const clockFullDate = qs("#clockFullDate");
    const statDatetime = qs("#stat-datetime");
    const auroraBg = qs("#auroraBg");

    const dateFormatter = new Intl.DateTimeFormat(undefined, {
        weekday: "long", day: "numeric", month: "long", year: "numeric",
    });
    const shortDateFormatter = new Intl.DateTimeFormat(undefined, {
        weekday: "short", day: "numeric", month: "short",
    });

    function getGreeting(hour) {
        if (hour < 5) return "Still up?";
        if (hour < 12) return "Good morning";
        if (hour < 17) return "Good afternoon";
        if (hour < 21) return "Good evening";
        return "Good night";
    }

    function getPeriod(hour) {
        if (hour >= 5 && hour < 12) return "morning";
        if (hour >= 12 && hour < 17) return "afternoon";
        if (hour >= 17 && hour < 21) return "evening";
        return "night"; // covers 21:00 - 4:59, no gaps across all 24 hours
    }

    function formatTime12(date) {
        let hours = date.getHours();
        const minutes = pad2(date.getMinutes());
        const seconds = pad2(date.getSeconds());
        const ampm = hours >= 12 ? "PM" : "AM";
        hours = hours % 12 || 12;
        return { short: `${pad2(hours)}:${minutes} ${ampm}`, full: `${pad2(hours)}:${minutes}:${seconds} ${ampm}` };
    }

    function tick() {
        const now = new Date();
        const { short, full } = formatTime12(now);
        const hour = now.getHours();

        topbarTime.textContent = short;
        topbarDate.textContent = shortDateFormatter.format(now);

        const greeting = getGreeting(hour);
        heroGreeting.textContent = greeting;
        heroDateFull.textContent = dateFormatter.format(now);

        clockGreeting.textContent = greeting;
        clockFullTime.textContent = full;
        clockFullDate.textContent = dateFormatter.format(now);

        statDatetime.textContent = short;

        auroraBg.dataset.period = getPeriod(hour);
    }

    let intervalId = null;

    function init() {
        // Avoid ever starting a second interval if init() is somehow called twice.
        if (intervalId) clearInterval(intervalId);
        tick();                      // run once immediately so nothing waits a full second
        intervalId = setInterval(tick, 1000);
    }

    return { init };
})();

/* --------------------------------------------------------------------------
   7. TODO LIST MODULE
   -------------------------------------------------------------------------- */
const TodoModule = (() => {
    const form = qs("#todoForm");
    const input = qs("#todoInput");
    const list = qs("#todoList");
    const emptyState = qs("#todoEmptyState");
    const meta = qs("#todoMeta");
    const cardStat = qs("#stat-todo");

    let todos = loadJSON(STORAGE_KEYS.TODOS, []);

    function persist() {
        saveJSON(STORAGE_KEYS.TODOS, todos);
    }

    function iconCheck() {
        return `<svg viewBox="0 0 24 24" fill="none"><path stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>`;
    }
    function iconStar(filled) {
        return `<svg viewBox="0 0 24 24" fill="${filled ? "currentColor" : "none"}"><path stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.9L12 3.5Z"/></svg>`;
    }
    function iconTrash() {
        return `<svg viewBox="0 0 24 24" fill="none"><path stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m-8 0 1 12a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1l1-12"/></svg>`;
    }

    function render() {
        list.innerHTML = "";

        // Important + incomplete tasks first, then everything else, oldest first within each group.
        const sorted = [...todos].sort((a, b) => {
            if (a.completed !== b.completed) return a.completed ? 1 : -1;
            if (a.important !== b.important) return a.important ? -1 : 1;
            return 0;
        });

        sorted.forEach((todo) => {
            const li = document.createElement("li");
            li.className = `list-item${todo.completed ? " is-complete" : ""}`;
            li.dataset.id = todo.id;
            li.innerHTML = `
        <button class="list-item__check" data-action="complete" aria-label="${todo.completed ? "Mark as not complete" : "Mark as complete"}">${iconCheck()}</button>
        <span class="list-item__text">${escapeHTML(todo.text)}</span>
        <button class="list-item__icon-btn${todo.important ? " is-active" : ""}" data-action="important" aria-label="Mark as important">${iconStar(todo.important)}</button>
        <button class="list-item__icon-btn" data-action="delete" aria-label="Delete task">${iconTrash()}</button>
      `;
            list.appendChild(li);
        });

        emptyState.hidden = todos.length > 0;

        const completedCount = todos.filter((t) => t.completed).length;
        meta.textContent = `${todos.length} task${todos.length === 1 ? "" : "s"}`;

        const remaining = todos.length - completedCount;
        cardStat.textContent = todos.length === 0
            ? "No tasks yet"
            : remaining === 0
                ? "All done \u{1F389}"
                : `${remaining} task${remaining === 1 ? "" : "s"} left`;
    }

    function addTodo(text) {
        const trimmed = text.trim();
        if (!trimmed) return;
        todos.push({ id: makeId(), text: trimmed, completed: false, important: false });
        persist();
        render();
    }

    function updateTodo(id, changes) {
        todos = todos.map((t) => (t.id === id ? { ...t, ...changes } : t));
        persist();
        render();
    }

    function removeTodo(id) {
        const el = list.querySelector(`[data-id="${id}"]`);
        if (el) {
            el.classList.add("is-removing");
            el.addEventListener("transitionend", () => {
                todos = todos.filter((t) => t.id !== id);
                persist();
                render();
            }, { once: true });
        } else {
            todos = todos.filter((t) => t.id !== id);
            persist();
            render();
        }
    }

    function init() {
        render();

        form.addEventListener("submit", (e) => {
            e.preventDefault();
            addTodo(input.value);
            input.value = "";
            input.focus();
        });

        // Event delegation for complete / important / delete — one listener for the whole list.
        list.addEventListener("click", (e) => {
            const actionBtn = e.target.closest("[data-action]");
            if (!actionBtn) return;
            const id = actionBtn.closest("[data-id]").dataset.id;
            const todo = todos.find((t) => t.id === id);
            if (!todo) return;

            if (actionBtn.dataset.action === "complete") updateTodo(id, { completed: !todo.completed });
            if (actionBtn.dataset.action === "important") updateTodo(id, { important: !todo.important });
            if (actionBtn.dataset.action === "delete") removeTodo(id);
        });
    }

    return { init };
})();

/* --------------------------------------------------------------------------
   8. DAILY PLANNER MODULE
   Hour rows are generated in JS (not hardcoded in HTML) to avoid duplication.
   -------------------------------------------------------------------------- */
const PlannerModule = (() => {
    const container = qs("#plannerList");
    let plan = loadJSON(STORAGE_KEYS.PLANNER, {}); // { "6": "text", "14": "text", ... }

    function persist() {
        saveJSON(STORAGE_KEYS.PLANNER, plan);
    }

    function formatHourLabel(hour) {
        const period = hour >= 12 ? "PM" : "AM";
        const displayHour = hour % 12 || 12;
        return `${displayHour}:00 ${period}`;
    }

    function buildRows() {
        container.innerHTML = "";
        const currentHour = new Date().getHours();

        for (let hour = CONFIG.PLANNER_START_HOUR; hour <= CONFIG.PLANNER_END_HOUR; hour++) {
            const row = document.createElement("div");
            row.className = `planner-row${hour === currentHour ? " is-current" : ""}`;
            row.setAttribute("role", "listitem");
            row.innerHTML = `
        <span class="planner-row__hour">${formatHourLabel(hour)}</span>
        <input
        class="planner-row__input"
        type="text"
        maxlength="120"
        placeholder="Nothing planned"
        aria-label="Plan for ${formatHourLabel(hour)}"
        value="${escapeHTML(plan[hour] || "")}"
        data-hour="${hour}"
        />
    `;
            container.appendChild(row);
        }
    }

    const debouncedSave = debounce((hour, value) => {
        if (value.trim() === "") {
            delete plan[hour];
        } else {
            plan[hour] = value;
        }
        persist();
    }, 350);

    function init() {
        buildRows();

        // Event delegation on the container, since inputs are generated dynamically.
        container.addEventListener("input", (e) => {
            const input = e.target.closest(".planner-row__input");
            if (!input) return;
            debouncedSave(input.dataset.hour, input.value);
        });
    }

    return { init };
})();

/* --------------------------------------------------------------------------
   9. DAILY GOALS MODULE
   -------------------------------------------------------------------------- */
const GoalsModule = (() => {
    const form = qs("#goalForm");
    const input = qs("#goalInput");
    const list = qs("#goalsList");
    const emptyState = qs("#goalsEmptyState");
    const meta = qs("#goalsMeta");
    const progressBar = qs("#goalsProgressBar");
    const progressFill = qs("#goalsProgressFill");
    const progressText = qs("#goalsProgressText");
    const cardStat = qs("#stat-goals");

    let goals = loadJSON(STORAGE_KEYS.GOALS, []);

    function persist() {
        saveJSON(STORAGE_KEYS.GOALS, goals);
    }

    function iconCheck() {
        return `<svg viewBox="0 0 24 24" fill="none"><path stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>`;
    }
    function iconTrash() {
        return `<svg viewBox="0 0 24 24" fill="none"><path stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m-8 0 1 12a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1l1-12"/></svg>`;
    }

    function updateProgress() {
        const total = goals.length;
        const done = goals.filter((g) => g.completed).length;
        const percent = total === 0 ? 0 : Math.round((done / total) * 100);

        progressFill.style.width = `${percent}%`;
        progressBar.setAttribute("aria-valuenow", String(percent));
        progressText.textContent = `${done} of ${total} completed`;
        meta.textContent = `${done} of ${total}`;
        cardStat.textContent = `${done} of ${total} completed`;
    }

    function render() {
        list.innerHTML = "";

        goals.forEach((goal) => {
            const li = document.createElement("li");
            li.className = `list-item${goal.completed ? " is-complete" : ""}`;
            li.dataset.id = goal.id;
            li.innerHTML = `
        <button class="list-item__check" data-action="complete" aria-label="${goal.completed ? "Mark as not complete" : "Mark as complete"}">${iconCheck()}</button>
        <span class="list-item__text">${escapeHTML(goal.text)}</span>
        <button class="list-item__icon-btn" data-action="delete" aria-label="Delete goal">${iconTrash()}</button>
      `;
            list.appendChild(li);
        });

        emptyState.hidden = goals.length > 0;
        updateProgress();
    }

    function addGoal(text) {
        const trimmed = text.trim();
        if (!trimmed) return;
        goals.push({ id: makeId(), text: trimmed, completed: false });
        persist();
        render();
    }

    function toggleGoal(id) {
        goals = goals.map((g) => (g.id === id ? { ...g, completed: !g.completed } : g));
        persist();
        render();
    }

    function removeGoal(id) {
        goals = goals.filter((g) => g.id !== id);
        persist();
        render();
    }

    function init() {
        render();

        form.addEventListener("submit", (e) => {
            e.preventDefault();
            addGoal(input.value);
            input.value = "";
            input.focus();
        });

        list.addEventListener("click", (e) => {
            const actionBtn = e.target.closest("[data-action]");
            if (!actionBtn) return;
            const id = actionBtn.closest("[data-id]").dataset.id;

            if (actionBtn.dataset.action === "complete") toggleGoal(id);
            if (actionBtn.dataset.action === "delete") removeGoal(id);
        });
    }

    return { init };
})();

/* --------------------------------------------------------------------------
   10. MOTIVATION QUOTES MODULE
   -------------------------------------------------------------------------- */
const QuotesModule = (() => {
    const card = qs("#quoteCard");
    const textEl = qs("#quoteText");
    const authorEl = qs("#quoteAuthor");
    const errorEl = qs("#quoteError");
    const newQuoteBtn = qs("#newQuoteBtn");
    const cardStat = qs("#stat-quotes");

    let hasLoadedOnce = false;

    function setLoading(isLoading) {
        card.classList.toggle("is-loading", isLoading);
    }

    function showQuote({ text, author }) {
        textEl.textContent = text;
        authorEl.textContent = author ? `— ${author}` : "";
        errorEl.hidden = true;
        cardStat.textContent = "Tap for inspiration";
    }

    function showError() {
        errorEl.hidden = false;
        textEl.textContent = "";
        authorEl.textContent = "";
    }

    async function fetchQuote() {
        setLoading(true);
        newQuoteBtn.disabled = true;

        try {
            const response = await fetch(CONFIG.QUOTE_API_URL);
            if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
            const data = await response.json();

            const text = data.content || data.quote || data.text;
            const author = data.author;
            if (!text) throw new Error("Unexpected response shape");

            showQuote({ text, author });
        } catch (err) {
            console.error("Dayflow: quote fetch failed, using offline quote instead", err);
            // Graceful degradation: pick a random local quote instead of leaving the UI blank.
            const offline = OFFLINE_QUOTES[Math.floor(Math.random() * OFFLINE_QUOTES.length)];
            showQuote(offline);
            showToast("You're offline.Showing saved quotes.", "error");

            setTimeout(() => {
                const toast = document.querySelector(".toast");
                if (toast) {
                    toast.remove();
                }
            }, 3000);
        } finally {
            setLoading(false);
            newQuoteBtn.disabled = false;
        }
    }

    function init() {
        newQuoteBtn.addEventListener("click", fetchQuote);

        // Lazy-load: only fetch the first time the Motivation view is opened.
        NavigationModule.registerOnOpen("quotes", () => {
            if (!hasLoadedOnce) {
                hasLoadedOnce = true;
                fetchQuote();
            }
        });
    }

    return { init };
})();

/* --------------------------------------------------------------------------
   11. POMODORO TIMER MODULE
   -------------------------------------------------------------------------- */
const PomodoroModule = (() => {
    const tabs = qsa(".session-tab");
    const ring = qs("#timerRing");
    const display = qs("#timerDisplay");
    const sessionLabel = qs("#sessionLabel");
    const startPauseBtn = qs("#startPauseBtn");
    const resetBtn = qs("#resetBtn");
    const meta = qs("#pomodoroMeta");
    const cardStat = qs("#stat-pomodoro");

    const RING_CIRCUMFERENCE = 2 * Math.PI * 90; // r=90, matches the SVG circle

    let totalSeconds = 1500;   // current session length (25 min default)
    let remainingSeconds = totalSeconds;
    let currentLabel = "Focus Session";
    let intervalId = null;      // guarded so only one interval can ever run
    let isRunning = false;
    let sessionsCompleted = loadJSON(STORAGE_KEYS.POMODORO_COUNT, 0);

    ring.style.strokeDasharray = String(RING_CIRCUMFERENCE);

    function formatMMSS(totalSecs) {
        const m = Math.floor(totalSecs / 60);
        const s = totalSecs % 60;
        return `${pad2(m)}:${pad2(s)}`;
    }

    function updateDisplay() {
        display.textContent = formatMMSS(remainingSeconds);
        const progress = remainingSeconds / totalSeconds;
        ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - progress));
        cardStat.textContent = isRunning ? `${formatMMSS(remainingSeconds)} running` : `${formatMMSS(remainingSeconds)} ready`;
    }

    function updateMeta() {
        meta.textContent = `${sessionsCompleted} session${sessionsCompleted === 1 ? "" : "s"} today`;
    }

    function stopInterval() {
        // Always clear before (re)starting, so duplicate intervals never stack up.
        if (intervalId !== null) {
            clearInterval(intervalId);
            intervalId = null;
        }
    }

    function tick() {
        remainingSeconds -= 1;
        updateDisplay();

        if (remainingSeconds <= 0) {
            stopInterval();
            isRunning = false;
            startPauseBtn.textContent = "Start";

            if (currentLabel === "Focus Session") {
                sessionsCompleted += 1;
                saveJSON(STORAGE_KEYS.POMODORO_COUNT, sessionsCompleted);
                updateMeta();
            }

            showToast(`${currentLabel} complete! Time for a change of pace.`, "success");
            playChime();
        }
    }

    function start() {
        if (isRunning) return;
        isRunning = true;
        startPauseBtn.textContent = "Pause";
        stopInterval(); // safety: never allow two intervals at once
        intervalId = setInterval(tick, 1000);
    }

    function pause() {
        isRunning = false;
        startPauseBtn.textContent = "Start";
        stopInterval();
        updateDisplay();
    }

    function reset() {
        pause();
        remainingSeconds = totalSeconds;
        updateDisplay();
    }

    function selectSession(tab) {
        tabs.forEach((t) => {
            t.classList.remove("is-active");
            t.setAttribute("aria-selected", "false");
        });
        tab.classList.add("is-active");
        tab.setAttribute("aria-selected", "true");

        totalSeconds = Number(tab.dataset.duration);
        currentLabel = tab.dataset.label;
        sessionLabel.textContent = currentLabel;

        pause();
        remainingSeconds = totalSeconds;
        updateDisplay();
    }

    /** Synthesizes a short two-tone chime with the Web Audio API — no audio file needed. */
    function playChime() {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            const ctx = new AudioCtx();
            [880, 660].forEach((freq, i) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = "sine";
                osc.frequency.value = freq;
                gain.gain.setValueAtTime(0.001, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + i * 0.25 + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.25 + 0.3);
                osc.connect(gain).connect(ctx.destination);
                osc.start(ctx.currentTime + i * 0.25);
                osc.stop(ctx.currentTime + i * 0.25 + 0.32);
            });
        } catch (err) {
            // Some browsers block audio until a user gesture; that's fine, the
            // toast notification still communicates completion.
            console.warn("Dayflow: chime playback unavailable", err);
        }
    }

    function init() {
        updateDisplay();
        updateMeta();

        tabs.forEach((tab) => tab.addEventListener("click", () => selectSession(tab)));
        startPauseBtn.addEventListener("click", () => (isRunning ? pause() : start()));
        resetBtn.addEventListener("click", reset);
    }

    return { init };
})();

/* --------------------------------------------------------------------------
   12. WEATHER MODULE
   -------------------------------------------------------------------------- */
const WeatherModule = (() => {
    const loadingEl = qs("#weatherLoading");
    const errorEl = qs("#weatherError");
    const errorMsg = qs("#weatherErrorMsg");
    const contentEl = qs("#weatherContent");
    const locationEl = qs("#weatherLocation");
    const tempEl = qs("#weatherTemp");
    const conditionEl = qs("#weatherCondition");
    const feelsLikeEl = qs("#weatherFeelsLike");
    const humidityEl = qs("#weatherHumidity");
    const windEl = qs("#weatherWind");
    const retryBtn = qs("#weatherRetryBtn");
    const useLocationBtn = qs("#useLocationBtn");
    const cityForm = qs("#citySearchForm");
    const cityInput = qs("#cityInput");
    const cardStat = qs("#stat-weather");

    let hasLoadedOnce = false;

    // WMO weather codes (used by Open-Meteo) mapped to a plain-language description.
    // Reference: https://open-meteo.com/en/docs — "Weather variable documentation".
    const WEATHER_CODES = {
        0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast",
        45: "Fog", 48: "Depositing rime fog",
        51: "Light drizzle", 53: "Moderate drizzle", 55: "Dense drizzle",
        56: "Light freezing drizzle", 57: "Dense freezing drizzle",
        61: "Slight rain", 63: "Moderate rain", 65: "Heavy rain",
        66: "Light freezing rain", 67: "Heavy freezing rain",
        71: "Slight snow fall", 73: "Moderate snow fall", 75: "Heavy snow fall", 77: "Snow grains",
        80: "Slight rain showers", 81: "Moderate rain showers", 82: "Violent rain showers",
        85: "Slight snow showers", 86: "Heavy snow showers",
        95: "Thunderstorm", 96: "Thunderstorm with slight hail", 99: "Thunderstorm with heavy hail",
    };

    function describeWeatherCode(code) {
        return WEATHER_CODES[code] || "Conditions unavailable";
    }

    function setState(state) {
        // state: "loading" | "error" | "content"
        loadingEl.hidden = state !== "loading";
        errorEl.hidden = state !== "error";
        contentEl.hidden = state !== "content";
    }

    function unitSuffix() {
        return CONFIG.WEATHER_UNITS === "imperial" ? "°F" : "°C";
    }
    function windSuffix() {
        return CONFIG.WEATHER_UNITS === "imperial" ? "mph" : "km/h";
    }

    function render(current, locationLabel) {
        locationEl.textContent = locationLabel;
        tempEl.textContent = `${Math.round(current.temperature_2m)}${unitSuffix()}`;
        conditionEl.textContent = describeWeatherCode(current.weather_code);
        feelsLikeEl.textContent = `${Math.round(current.apparent_temperature)}${unitSuffix()}`;
        humidityEl.textContent = `${Math.round(current.relative_humidity_2m)}%`;
        windEl.textContent = `${Math.round(current.wind_speed_10m)} ${windSuffix()}`;

        cardStat.textContent = `${Math.round(current.temperature_2m)}${unitSuffix()} · ${locationLabel}`;
        setState("content");
    }

    function renderError(message) {
        errorMsg.textContent = message;
        cardStat.textContent = "Unavailable";
        setState("error");
    }

    /** Fetches current conditions for a lat/lon pair from Open-Meteo (no key required). */
    async function fetchCurrentWeather(lat, lon) {
        const tempUnit = CONFIG.WEATHER_UNITS === "imperial" ? "fahrenheit" : "celsius";
        const windUnit = CONFIG.WEATHER_UNITS === "imperial" ? "mph" : "kmh";
        const params = new URLSearchParams({
            latitude: lat,
            longitude: lon,
            current: "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m",
            temperature_unit: tempUnit,
            wind_speed_unit: windUnit,
            timezone: "auto",
        });

        const response = await fetch(`${CONFIG.WEATHER_FORECAST_URL}?${params}`);
        if (!response.ok) throw new Error("Weather service returned an error. Please try again shortly.");
        const data = await response.json();
        if (!data.current) throw new Error("Unexpected response from weather service.");
        return data.current;
    }

    /** Turns a city name into coordinates + a display label using Open-Meteo's geocoder. */
    async function geocodeCity(city) {
        const params = new URLSearchParams({ name: city, count: "1", language: "en", format: "json" });
        const response = await fetch(`${CONFIG.WEATHER_GEOCODE_URL}?${params}`);
        if (!response.ok) throw new Error("Location search failed. Please try again.");
        const data = await response.json();
        const match = data.results?.[0];
        if (!match) throw new Error("City not found. Check the spelling and try again.");

        const label = [match.name, match.admin1, match.country].filter(Boolean).slice(0, 2).join(", ");
        return { lat: match.latitude, lon: match.longitude, label };
    }

    /** Turns coordinates into a human-readable place name using BigDataCloud (no key required). */
    async function reverseGeocode(lat, lon) {
        try {
            const params = new URLSearchParams({ latitude: lat, longitude: lon, localityLanguage: "en" });
            const response = await fetch(`${CONFIG.WEATHER_REVERSE_GEOCODE_URL}?${params}`);
            if (!response.ok) throw new Error("reverse geocode failed");
            const data = await response.json();
            const place = data.city || data.locality || data.principalSubdivision;
            return [place, data.countryName].filter(Boolean).join(", ") || "Your location";
        } catch (err) {
            console.warn("Dayflow: reverse geocoding unavailable, showing coordinates instead", err);
            return "Your location";
        }
    }

    async function loadByCity(city) {
        setState("loading");
        try {
            const { lat, lon, label } = await geocodeCity(city);
            const current = await fetchCurrentWeather(lat, lon);
            render(current, label);
        } catch (err) {
            console.error("Dayflow: weather-by-city failed", err);
            renderError(err.message || "Couldn't load weather right now.");
        }
    }

    async function loadByCoords(lat, lon) {
        setState("loading");
        try {
            const [current, label] = await Promise.all([
                fetchCurrentWeather(lat, lon),
                reverseGeocode(lat, lon),
            ]);
            render(current, label);
        } catch (err) {
            console.error("Dayflow: weather-by-coords failed", err);
            renderError(err.message || "Couldn't load weather right now.");
        }
    }

    function useGeolocation() {
        setState("loading");

        if (!("geolocation" in navigator)) {
            loadByCity(CONFIG.FALLBACK_CITY);
            return;
        }

        navigator.geolocation.getCurrentPosition(
            (position) => loadByCoords(position.coords.latitude, position.coords.longitude),
            (geoErr) => {
                // Permission denied, timeout, or position unavailable — fall back to a default city
                // rather than leaving the widget stuck or broken.
                console.warn("Dayflow: geolocation unavailable, using fallback city", geoErr.message);
                loadByCity(CONFIG.FALLBACK_CITY);
            },
            { timeout: 8000 }
        );
    }

    function init() {
        retryBtn.addEventListener("click", useGeolocation);
        useLocationBtn.addEventListener("click", useGeolocation);

        cityForm.addEventListener("submit", (e) => {
            e.preventDefault();
            const city = cityInput.value.trim();
            if (city) loadByCity(city);
        });

        // Lazy-load: fetch once, the first time the Weather view (or dashboard, for the
        // card preview) actually needs data.
        NavigationModule.registerOnOpen("weather", () => {
            if (!hasLoadedOnce) {
                hasLoadedOnce = true;
                useGeolocation();
            }
        });

        // Also kick off a fetch shortly after load so the dashboard card preview
        // isn't stuck on "Fetching…" until the user opens the feature.
        setTimeout(() => {
            if (!hasLoadedOnce) {
                hasLoadedOnce = true;
                useGeolocation();
            }
        }, 1200);
    }

    return { init };
})();

/* --------------------------------------------------------------------------
   13. APP INIT
   -------------------------------------------------------------------------- */
document.addEventListener("DOMContentLoaded", () => {
    ThemeModule.init();
    NavigationModule.init();
    ClockModule.init();
    TodoModule.init();
    PlannerModule.init();
    GoalsModule.init();
    QuotesModule.init();
    PomodoroModule.init();
    WeatherModule.init();
});