/* KB Helper web UI: streaming RAG chat with citations, a live knowledge map and document upload. */
(() => {
  "use strict";

  const { t, pl, locale } = window.KB_I18N;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const el = (tag, cls, html) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtMs = (ms) => (ms == null ? "—" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  };

  const EXAMPLES = {
    en: ["What services do you offer?", "How do you handle security testing?", "Tell me about your QA consulting", "What AI solutions does the company have?"],
    ru: ["Какие услуги вы предлагаете?", "Как вы проводите тестирование безопасности?", "Расскажите о QA-консалтинге", "Какие AI-решения есть у компании?"],
    ro: ["Ce servicii oferiți?", "Cum faceți testarea securității?", "Spuneți-mi despre consultanța QA", "Ce soluții AI are compania?"],
  }[window.KB_I18N.lang];
  const SUGGEST_STOP = new Set("what which how who do does did you your yours the a an of is are me about tell company allied testing has have can could please в о об по у вы ваш ваша ваши какие какой как расскажите компании компания есть ce care cum ce este sunt despre compania spuneți-mi".split(" "));
  const topicWords = (text) => new Set(String(text || "").toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/).filter((w) => w && !SUGGEST_STOP.has(w)).map((w) => w.replace(/(s|es)$/, "")));
  /* the "not in the knowledge base" card speaks the language of the question */
  const isRu = (text) => /[а-яё]/i.test(text || "");
  const RO_HINT = /[ăâîșşțţ]|\b(ce|care|este|sunt|cum|unde|cine|despre|pentru|oferiți|oferiti|aveți|aveti|compania|companiei)\b/i;
  const isRo = (text) => !isRu(text) && RO_HINT.test(text || "");
  const NOANSWER_RO = {
    title: "Asta nu se află în baza de cunoștințe",
    body: (pct) => `Niciun document nu acoperă subiectul — cea mai apropiată potrivire a fost de doar ${pct}% — așa că nu voi ghici un răspuns.`,
    again: "Întreabă altceva", add: "Adaugă un document despre asta",
  };
  /* language of a "not in the knowledge base" card: the chosen answer language, else the question's */
  const noAnswerLang = (text) => {
    const a = prefs.answerLang;
    if (a && a !== "auto") return a;
    return isRu(text) ? "ru" : isRo(text) ? "ro" : "en";
  };
  const NOANSWER = (m) => ({ ru: NOANSWER_RU, ro: NOANSWER_RO })[m.lang || (m.ru ? "ru" : "en")] || NOANSWER_EN;
  const NOANSWER_EN = {
    title: "That isn't in the knowledge base",
    body: (pct) => `None of the documents cover this — the closest match was only ${pct}% similar — so I won't guess an answer.`,
    again: "Ask something else", add: "Add a document that covers it",
  };
  const NOANSWER_RU = {
    title: "Этого нет в базе знаний",
    body: (pct) => `Ни один документ не отвечает на этот вопрос — самое близкое совпадение всего ${pct}%, поэтому я не буду угадывать.`,
    again: "Спросить другое", add: "Добавить документ на эту тему",
  };
  const ICONS = {
    up: '<svg viewBox="0 0 24 24"><path d="M7 11v9H3v-9zM7 11l4-8c1.7 0 3 1.3 3 3v3h6l-2 11H7"/></svg>',
    down: '<svg viewBox="0 0 24 24"><path d="M17 13V4h4v9zM17 13l-4 8c-1.7 0-3-1.3-3-3v-3H4L6 4h11"/></svg>',
    redo: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/></svg>',
    // the question (diamond) and the chunks it found, like on the knowledge map
    map: '<svg viewBox="0 0 24 24"><path d="M9.5 9.8l3.7 3.7-3.7 3.7-3.7-3.7z" fill="currentColor"/><path d="M11.2 11.8l5-4.3M11.6 15.1l4.4 2.6M8 11.9L6 8.4"/>' +
      '<circle cx="18" cy="6.2" r="1.8"/><circle cx="18" cy="18.8" r="1.8"/><circle cx="5" cy="6.5" r="1.8"/></svg>',
    // the copy button holds both icons: .copied cross-fades them and draws the check stroke (style.css)
    copyCheck: '<svg class="copy-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8h12v12H8zM4 16V4h12"/></svg>' +
      '<svg class="check-ic" viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  };

  /* personal preferences: profile, languages, what the chat shows */
  const prefs = Object.assign({ lang: "en", answerLang: "auto", pipeline: true, next: true, enter: true, limitUnit: "off", limitN: 3 }, store.get("kb.prefs", {}));
  const savePrefs = () => store.set("kb.prefs", prefs);
  const profile = Object.assign({ name: "", photo: "" }, store.get("kb.profile", {}));
  let stats = null;
  let busy = null;            // AbortController of the running request
  /* chats: [{id, title, updated, history}] — every conversation is kept, New chat starts another */
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  let chats = store.get("kb.chats", null);
  if (!Array.isArray(chats)) {                       // migrate the old single-conversation storage
    const old = store.get("kb.history", []);
    chats = old.length ? [{ id: newId(), title: "", updated: Date.now(), history: old }] : [];
  }
  let currentId = store.get("kb.current", chats[0] ? chats[0].id : newId());
  let history = ((chats.find((c) => c.id === currentId) || {}).history || []).slice();   // [{role, content, ...render data}]
  let lastHit = null;         // {query, point, sources} for the map

  marked.setOptions({ gfm: true, breaks: false });

  const MapData = {
    points: [], byId: new Map(), loaded: false, pending: null,
    async load(force) {
      if (this.loaded && !force) return this.points;
      if (!this.pending) {
        this.pending = api("/kb/map").then((d) => {
          this.points = d.points;
          this.byId = new Map(d.points.map((p) => [p.id, p]));
          this.loaded = true;
          return this.points;
        }).finally(() => { this.pending = null; });
      }
      return this.pending;
    },
    invalidate() { this.loaded = false; },
  };

  /* ------------------------------------------------------------ api */
  function adminHeaders() {
    const t = $("#admin-token").value.trim() || store.get("kb.admin", "");
    return t ? { "X-Admin-Token": t } : {};
  }
  async function api(path, opts = {}) {
    const r = await fetch(path, opts);
    let data = null;
    try { data = await r.json(); } catch { /* empty body */ }
    if (!r.ok) {
      // 502/503/504 come from the tunnel when the server is briefly unreachable
      const down = [502, 503, 504].includes(r.status);
      const err = new Error(down ? t("The server is unreachable for a moment. Retrying…") : (data && data.detail) || `${r.status} ${r.statusText}`);
      err.retry = down;
      throw err;
    }
    return data;
  }
  function toast(text, ms = 3200, action = null) {
    const t = $("#toast");
    t.textContent = text;
    if (action) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "toast-act";
      b.textContent = action.label;
      b.addEventListener("click", () => { clearTimeout(toast.timer); t.hidden = true; action.run(); });
      t.appendChild(b);
    }
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, ms);
  }

  async function loadStats() {
    const live = $("#live");
    try {
      stats = await api("/kb/stats");
      $$("[data-stat]").forEach((n) => { n.textContent = stats[n.dataset.stat] ?? "—"; });
      live.className = "live ok";
      live.innerHTML = `<span class="m-hide">${t("Assistant")} </span>${t("online")}`;
      live.title = t("{model} · {n} passages", { model: stats.chat_model, n: stats.chunks });
      $("#d-live").className = "d-live ok";
      $("#d-live").textContent = `${t("Online")} · ${stats.chat_model}`;
      $("#set-about").textContent = t("{docs} · {chunks} · model {model}", { docs: pl(stats.documents, "document"), chunks: pl(stats.chunks, "chunk"), model: stats.chat_model });
      $("#admin").hidden = !stats.admin_required;
    } catch {
      live.className = "live off";
      live.innerHTML = `<span class="m-hide">${t("Assistant")} </span>${t("offline")}`;
      $("#d-live").className = "d-live off";
      $("#d-live").textContent = t("Offline");
    }
  }

  /* ------------------------------------------------------------ routing */
  function show(view) {
    if (!["assistant", "map", "documents", "quality"].includes(view)) view = "assistant";
    $$(".view").forEach((v) => v.classList.toggle("on", v.id === `view-${view}`));
    $$("#nav a, #tabbar a, .drawer-nav a").forEach((a) => a.classList.toggle("on", a.dataset.view === view));
    const changed = document.body.dataset.view !== view;
    document.body.dataset.view = view;
    if (changed) window.scrollTo(0, 0);             // each tab opens at its top, no jump from the previous one
    Sheet.close();
    Drawer.close();
    if (view === "map") MapView.open();
    if (view === "documents") Docs.load();
    if (view === "quality") Quality.load();
  }
  window.addEventListener("hashchange", () => show(location.hash.slice(1)));

  /* ------------------------------------------------------------ pipeline */
  const Pipe = {
    reset() {
      $$("#pipeline li").forEach((li) => { li.className = ""; $("small", li).textContent = "—"; });
      $('#pipeline li[data-step="see"]').hidden = true;      // shown only for questions with a photo
    },
    fromMsg(msg) {      // show the timings of a finished answer
      const tm = msg.timings || {};
      this.reset();
      if (tm.retrieve_ms == null) return;
      if (tm.vision_ms != null) this.set("see", "done", fmtMs(tm.vision_ms));
      this.set("retrieve", "done", fmtMs(tm.retrieve_ms - (tm.vision_ms || 0)));
      this.set("augment", "done", pl((msg.sources || []).length, "chunk"));
      if (msg.noAnswer) this.set("generate", "done", t("not in KB"));
      else if (tm.total_ms != null) this.set("generate", "done", `${fmtMs(tm.total_ms - (tm.vision_ms || 0))} · ${msg.tokens || 0} tok`);
    },
    set(step, state, note) {
      const li = $(`#pipeline li[data-step="${step}"]`);
      li.hidden = false;
      li.className = state;
      if (note != null) $("small", li).textContent = note;
    },
  };

  /* ------------------------------------------------------------ chat rendering */
  const messagesEl = $("#messages");

  function scrollDown(force) {
    const nearBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 140;
    if (force || nearBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function renderMarkdown(text, sources) {
    const html = DOMPurify.sanitize(marked.parse(text || ""));
    // [1] [2][3] -> citation chips (only numbers that exist among the sources)
    return html.replace(/\[(\d{1,2})\]/g, (m, n) => {
      const i = Number(n);
      if (!sources || i < 1 || i > sources.length) return m;
      const s = sources[i - 1];
      return `<button class="cite" data-n="${i}" title="${esc(s.source)} › ${esc(s.heading)}">${i}</button>`;
    });
  }

  function userBubble(text, image) {
    const m = el("div", "msg user");
    const b = el("div", "bubble", esc(text));
    if (image) { b.classList.add("has-shot"); b.prepend(Object.assign(document.createElement("img"), { className: "shot", src: image, alt: t("Attached photo") })); }
    m.append(b);
    return m;
  }

  function botShell() {
    const m = el("div", "msg bot");
    m.innerHTML = `<div class="rhomb sm" aria-hidden="true"><span class="shape"><img src="/static/assets/hammer.png" alt=""></span></div>
      <div class="body">
        <details class="seen" hidden><summary></summary><p></p></details>
        <p class="rewrite" hidden></p>
        <div class="think" hidden><button type="button" class="think-head">${t("Reasoning")}</button><div class="think-body"></div></div>
        <div class="answer"><span class="waiting">${t("Searching the knowledge base…")}</span></div>
        <button type="button" class="src-btn" data-act="evidence" hidden></button>
        <div class="meta" hidden></div>
      </div>`;
    return m;
  }

  function fillSources(node, sources, content) {
    const btn = $(".src-btn", node);
    if (!sources || !sources.length) { btn.hidden = true; return; }
    const cited = new Set([...(content || "").matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])));
    btn.hidden = false;
    btn.title = cited.size ? t("{a} of {b} sources cited in the answer", { a: cited.size, b: pl(sources.length, "source") }) : t("Sources the assistant read");
    btn.innerHTML = `<span class="bars" aria-hidden="true">${sources.map((s, i) => `<i class="${cited.has(i + 1) ? "cited" : ""}"></i>`).join("")}</span>
      <span>${pl(sources.length, "source").replace(/^\d+/, (n) => `<b>${n}</b>`)}</span><span class="chev">${t("▸ view")}</span>`;
  }

  function fillMeta(node, msg) {
    const meta = $(".meta", node);
    const tm = msg.timings || {};
    const parts = [];
    if (tm.total_ms != null) parts.push(`<b>${fmtMs(tm.total_ms)}</b>`);
    if (tm.first_token_ms != null) parts.push(t("first word {t}", { t: fmtMs(tm.first_token_ms) }));
    if (msg.tokens) parts.push(`${msg.tokens} tok`);
    if (tm.tokens_per_sec) parts.push(`${tm.tokens_per_sec} tok/s`);
    if (tm.cut_to_limit) parts.push(t("cut to the length limit"));
    if (msg.model) parts.push(`${esc(msg.model)}${msg.tone && msg.tone !== "formal" ? ` · ${esc(toneName(msg.tone))}` : ""}`);
    meta.innerHTML = parts.map((p) => `<span>${p}</span>`).join("") +
      `<span class="acts">
        <button type="button" data-act="copy" class="copy-b" title="${t("Copy answer")}" aria-label="${t("Copy answer")}">${ICONS.copyCheck}</button>
        ${msg.qid ? `<button type="button" data-act="up" title="${t("Good answer")}" aria-label="${t("Good answer")}" class="${msg.rating === 1 ? "on" : ""}">${ICONS.up}</button>
        <button type="button" data-act="down" title="${t("Bad answer")}" aria-label="${t("Bad answer")}" class="${msg.rating === -1 ? "on" : ""}">${ICONS.down}</button>` : ""}
        ${msg.point ? `<button type="button" data-act="map" title="${t("Show this question on the knowledge map")}" aria-label="${t("Show on the map")}">${ICONS.map}</button>` : ""}
        <button type="button" data-act="redo" title="${t("Regenerate this answer")}" aria-label="${t("Regenerate")}" class="redo">${ICONS.redo}</button>
      </span>`;
    meta.hidden = false;
  }

  function renderBot(node, msg, live) {
    const seen = $(".seen", node);
    if (msg.seen) {
      seen.hidden = false;
      $("summary", seen).textContent = msg.seen.text
        ? t("Read the photo · {model} · {t}", { model: msg.seen.model, t: fmtMs(msg.seen.ms) })
        : t("Looking at the photo · {model}…", { model: msg.seen.model });
      $("p", seen).textContent = msg.seen.text || "";
      if (live && !msg.sources && !msg.seen.text) $(".answer", node).innerHTML = `<span class="waiting">${t("Looking at the photo…")}</span>`;
    }
    const rw = $(".rewrite", node);
    /* the search line only makes sense next to an answer from the knowledge base: small talk and
       off-topic replies have no sources, so "searched as → What's the weather" stays hidden */
    if (msg.rewrite && msg.sources && msg.sources.length) { rw.hidden = false; rw.innerHTML = `${t("searched as →")} <b>${esc(msg.rewrite)}</b>`; }
    else rw.hidden = true;
    const think = $(".think", node);
    if (msg.think) {
      think.hidden = false;
      $(".think-body", think).textContent = msg.think.trim();
      const secs = msg.timings && msg.timings.first_token_ms && msg.timings.first_think_ms
        ? ` · ${((msg.timings.first_token_ms - msg.timings.first_think_ms) / 1000).toFixed(1)} s` : "";
      const thinking = !!(live && !msg.content);
      $(".think-head", think).textContent = (thinking ? t("Thinking…") : t("Reasoning")) + secs;
      if (think.classList.contains("streaming") !== thinking) think.classList.toggle("open", thinking);   // open while thinking, fold after
      think.classList.toggle("streaming", thinking);
      if (thinking) { const b = $(".think-body", think); b.scrollTop = b.scrollHeight; }
    }
    const ans = $(".answer", node);
    if (msg.noAnswer) {
      const pct = Math.round((msg.noAnswer.best || 0) * 100);
      const na = NOANSWER(msg.noAnswer);
      ans.innerHTML = `<div class="noanswer">
        <h4>${na.title}</h4>
        <p>${msg.noAnswer.text ? esc(msg.noAnswer.text) : na.body(pct)}</p>
        <div class="noanswer-acts">
          <button type="button" data-act="new">${na.again}</button>
          <a href="#documents">${na.add} →</a>
        </div></div>`;
    } else if (msg.content) {
      ans.innerHTML = renderMarkdown(msg.content, msg.sources) + (live ? '<span class="cursor"></span>' : "");
    } else if (live && msg.sources) {
      ans.innerHTML = msg.think ? "" : `<span class="waiting">${t("writing…")}</span>`;
    }
  }

  /* a failed answer: the error and a Retry button (asks the same question again, photo included) */
  function showError(node, msg) {
    const ans = $(".answer", node);
    ans.textContent = msg.content;
    const acts = el("div", "noanswer-acts err-acts");
    acts.innerHTML = `<button type="button" data-act="retry">${ICONS.redo}<span>${t("Retry")}</span></button>`;
    ans.append(acts);
  }

  function addBotFromHistory(msg, index) {
    const node = botShell();
    node.dataset.index = index;
    if (msg.error) { node.classList.add("error"); showError(node, msg); return node; }
    renderBot(node, msg, false);
    fillSources(node, msg.sources, msg.content);
    fillMeta(node, msg);
    return node;
  }

  function renderHistory() {
    $$(".msg", messagesEl).forEach((m) => m.remove());
    history.forEach((m, i) => {                      // older saved chats: work out the language from the question
      if (m.noAnswer && typeof m.noAnswer !== "object") m.noAnswer = {};
      if (m.noAnswer && m.noAnswer.ru === undefined) m.noAnswer.ru = isRu(history[i - 1] && history[i - 1].content);
    });
    $("#empty").hidden = history.length > 0;
    setEmpty(!history.length);
    setSourcesCol();
    history.forEach((m, i) => messagesEl.append(m.role === "user" ? userBubble(m.content, m.image) : addBotFromHistory(m, i)));
    if (history.length) scrollDown(true); else messagesEl.scrollTop = 0;   // an empty chat opens at its top
    const last = lastAnswerIndex();
    Evidence.show(last);
    updateRedo();
    renderNext();
    if (last >= 0) Pipe.fromMsg(history[last]); else Pipe.reset();
    setStatus();
  }

  /* an empty chat hides the pipeline and the sources column; the first question slides them in */
  function setEmpty(on) { document.body.classList.toggle("chat-empty", on); }
  /* the sources column opens only once an answer of this chat has sources: "Hello!" alone leaves it closed */
  const NO_SOURCES_COL = new URLSearchParams(location.search).has("nosources");
  const hasSources = (m) => m && m.role !== "user" && !m.declined && !m.noAnswer && m.sources && m.sources.length > 0;
  function setSourcesCol(extra) {
    /* ?nosources (demo recordings) keeps the column closed whatever the answers have */
    document.body.classList.toggle("no-sources", NO_SOURCES_COL || !(history.some(hasSources) || hasSources(extra)));
  }

  function renderNext() {
    $$(".next", messagesEl).forEach((n) => n.remove());
    if (!history.length || busy || !prefs.next) return;
    /* skip a suggestion already asked in other words: "What services do you offer?" after
       "What services does Allied Testing offer?" has the same content words */
    const asked = history.filter((m) => m.role === "user").map((m) => topicWords(m.content));
    const qs = EXAMPLES.filter((q) => { const w = topicWords(q); return !asked.some((a) => w.size && [...w].every((x) => a.has(x))); }).slice(0, 2);
    if (!qs.length) return;
    const box = el("div", "next", `<span>${t("Ask next")}</span>`);
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", t("Suggested questions"));
    qs.forEach((q) => { const b = el("button", "", esc(q)); b.type = "button"; b.addEventListener("click", () => ask(q)); box.append(b); });
    messagesEl.append(box);
  }
  function updateRedo() {
    $$(".msg.bot .redo", messagesEl).forEach((b) => { b.hidden = Number(b.closest(".msg").dataset.index) !== history.length - 1; });
  }
  function lastAnswerIndex() {
    for (let i = history.length - 1; i >= 0; i--) if (history[i].role === "assistant" && !history[i].error) return i;
    return -1;
  }
  const runId = (msg, i) => `#${String(msg && msg.qid ? msg.qid : Math.ceil((i + 1) / 2)).padStart(4, "0")}`;
  function setStatus(text) {
    const s = $("#run-status");
    s.classList.toggle("busy", !!busy);
    if (text) { s.textContent = text; return; }
    const i = lastAnswerIndex();
    s.textContent = i < 0 ? t("ready") : `${t("run")} ${runId(history[i], i)} · ${t(history[i].noAnswer ? "not in KB" : history[i].stopped ? "stopped" : "passed")}`;
  }

  /* ------------------------------------------------------------ runs (left rail) */
  function chatWhen(t) {
    const d = new Date(t), now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
    return d.toLocaleDateString(locale, { day: "numeric", month: "short" });
  }
  function persistChats(dropOldest = () => false) {
    for (;;) {                                       // drop the oldest unpinned chats if storage is full
      try { localStorage.setItem("kb.chats", JSON.stringify(chats)); return; }
      catch { if (!dropOldest()) return; }
    }
  }
  const PIN_SVG = '<svg class="pin-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h6l-1 6 4 4H6l4-4zM12 14v7"/></svg>';
  function runRow(c) {
    const n = (c.history || []).filter((m) => m.role === "user").length;
    return `<div class="run${c.id === currentId ? " on" : ""}${c.pinned ? " pinned" : ""}" data-id="${esc(c.id)}" role="listitem">
      <button type="button" class="run-main" title="${esc(c.title)}">
        <small>${chatWhen(c.updated)} · ${pl(n, "question")}</small><span>${esc(c.title)}</span>
      </button>
      <button type="button" class="run-more" aria-label="${t("Chat options")}" aria-haspopup="menu" title="${t("Options")}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>
      </button></div>`;
  }
  function renderRuns() {
    const box = $("#runs");
    const live = chats.some((c) => c.id === currentId) || !history.length ? chats.slice() : (() => {
      const draft = { id: currentId, title: (history.find((m) => m.role === "user") || {}).content || t("New chat"), updated: Date.now(), history };
      const at = chats.filter((c) => c.pinned).length;
      return [...chats.slice(0, at), draft, ...chats.slice(at)];
    })();
    if (!live.length) { box.innerHTML = `<p class="runs-empty">${t("No chats yet. Ask a question to start one.")}</p>`; return; }
    const q = ($("#run-search").value || "").trim().toLowerCase();
    box.classList.toggle("searching", !!q);
    const shown = q ? live.filter((c) => (c.title || "").toLowerCase().includes(q) || (c.history || []).some((m) => m.role === "user" && m.content.toLowerCase().includes(q))) : live;
    if (!shown.length) { box.innerHTML = `<p class="runs-empty">${t("No chats match “{q}”.", { q: esc(q) })}</p>`; return; }
    const pinned = shown.filter((c) => c.pinned), rest = shown.filter((c) => !c.pinned);
    box.innerHTML = pinned.length
      ? `<p class="runs-group" data-group="pinned">${PIN_SVG}${t("Pinned")}</p>${pinned.map(runRow).join("")}
         <p class="runs-group" data-group="recent">${t("Recent")}</p>${rest.length ? rest.map(runRow).join("") : `<p class="runs-empty runs-drop">${t("Drag a chat here to unpin it")}</p>`}`
      : rest.map(runRow).join("");
  }
  $("#run-search").addEventListener("input", () => renderRuns());
  $("#runs").addEventListener("click", (e) => {
    if (RunDrag.justDropped) return;
    const more = e.target.closest(".run-more");
    if (more) { RunMenu.toggle(more.closest(".run").dataset.id, more); return; }
    const b = e.target.closest(".run-main");
    if (!b || b.closest(".run").classList.contains("editing")) return;
    const id = b.closest(".run").dataset.id;
    if (document.body.dataset.view !== "assistant") location.hash = "assistant";
    if (id !== currentId) openChat(id);
    Drawer.close();
  });

  /* mobile: the chat list slides in from the left */
  const Drawer = {
    get isOpen() { return document.body.classList.contains("drawer-open"); },
    open() {
      document.body.classList.add("drawer-open");
      $("#m-chats").setAttribute("aria-expanded", "true");
    },
    close() {
      if (!this.isOpen) return;
      document.body.classList.remove("drawer-open");
      $("#m-chats").setAttribute("aria-expanded", "false");
      RunMenu.close();
      if (!$("#run-search").value) $("#rail").classList.remove("search-open");
    },
  };
  /* on a phone the menu lives outside the Assistant tab, so it opens from every tab */
  (() => {
    const rail = $("#rail"), home = document.createComment("rail"), mq = matchMedia("(max-width: 700px)");
    rail.before(home);
    const place = () => { if (mq.matches) document.body.append(rail); else { home.after(rail); Drawer.close(); } };
    place();
    mq.addEventListener("change", place);
  })();
  $(".drawer-nav").addEventListener("click", (e) => { if (e.target.closest("a")) Drawer.close(); });
  $("#d-theme").addEventListener("click", () => $("#theme-toggle").click());
  $("#d-search").addEventListener("click", () => {
    const open = $("#rail").classList.toggle("search-open");
    if (open) $("#run-search").focus();
    else { $("#run-search").value = ""; renderRuns(); }
  });
  $("#m-chats").addEventListener("click", () => (Drawer.isOpen ? Drawer.close() : Drawer.open()));
  $("#drawer-scrim").addEventListener("click", () => Drawer.close());

  /* hide / show the chat history column on desktop; remembered between visits */
  const railToggle = $("#rail-toggle");
  const setRail = (hidden) => {
    document.body.classList.toggle("rail-hidden", hidden);
    railToggle.setAttribute("aria-expanded", String(!hidden));
    const label = t(hidden ? "Show chat history" : "Hide chat history");
    railToggle.setAttribute("aria-label", label);
    railToggle.title = label;
    store.set("kb.railHidden", hidden);
    $("#rail-new").tabIndex = hidden ? 0 : -1;
  };
  setRail(!!store.get("kb.railHidden", false));
  railToggle.addEventListener("click", () => {
    setRail(!document.body.classList.contains("rail-hidden"));
  });
  $("#rail-new").addEventListener("click", () => {
    $("#new-chat").click();
    // a new chat looks the same as an empty one: show that the click worked
    const c = $("#composer");
    c.classList.remove("flash"); void c.offsetWidth; c.classList.add("flash");
    $("#input").focus();
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape") Drawer.close(); });
  (() => {   // swipe left to close
    let x0 = null, y0 = 0;
    const rail = $("#rail");
    rail.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    rail.addEventListener("touchend", (e) => {
      if (x0 === null || !Drawer.isOpen) return;
      const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      x0 = null;
      if (dx < -60 && Math.abs(dx) > Math.abs(dy) * 1.5 && !$("#runs").classList.contains("sorting")) Drawer.close();
    }, { passive: true });
  })();

  /* chat actions: the ⋯ menu (pin, rename, delete) */
  function startNewChat() {
    if (busy) busy.abort();
    currentId = newId();
    history = [];
    store.set("kb.current", currentId);
    Pipe.reset();
    renderHistory();
    renderRuns();
  }
  const RunMenu = {
    el: null, id: null, anchor: null,
    build() {
      const m = document.createElement("div");
      m.className = "model-menu run-menu";
      m.setAttribute("role", "menu");
      m.hidden = true;
      document.body.appendChild(m);
      m.addEventListener("click", (e) => {
        const b = e.target.closest(".mm-item");
        if (!b) return;
        const id = this.id;
        this.close();
        ({ pin: togglePin, rename: renameChat, delete: deleteChat })[b.dataset.act](id);
      });
      m.addEventListener("keydown", (e) => {
        const items = $$(".mm-item", m), i = items.indexOf(document.activeElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
        } else if (e.key === "Escape") { const a = this.anchor; this.close(); a && a.focus(); }
        else if (e.key === "Tab") this.close();
      });
      return (this.el = m);
    },
    toggle(id, anchor) {
      if (this.id === id && !this.el.hidden) { this.close(); return; }
      this.open(id, anchor);
    },
    open(id, anchor) {
      const m = this.el || this.build();
      const chat = chats.find((c) => c.id === id);
      if (!chat) { toast(t("Ask a question first to keep this chat")); return; }
      this.id = id; this.anchor = anchor;
      m.innerHTML = `
        <button type="button" role="menuitem" class="mm-item" data-act="pin"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h6l-1 6 4 4H6l4-4zM12 14v7"/></svg>${chat.pinned ? t("Unpin") : t("Pin")}</button>
        <button type="button" role="menuitem" class="mm-item" data-act="rename"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/></svg>${t("Rename")}</button>
        <button type="button" role="menuitem" class="mm-item danger" data-act="delete"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>${t("Delete")}</button>`;
      m.hidden = false;
      $$(".run-more.open").forEach((b) => b.classList.remove("open"));
      anchor.classList.add("open");
      anchor.setAttribute("aria-expanded", "true");
      const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
      const top = r.bottom + 6 + h > innerHeight - 8 ? r.top - h - 6 : r.bottom + 6;
      m.style.left = `${Math.max(8, Math.min(r.right - w, innerWidth - w - 8))}px`;
      m.style.top = `${Math.max(8, top)}px`;
      $(".mm-item", m).focus({ preventScroll: true });
    },
    close() {
      if (!this.el || this.el.hidden) return;
      this.el.hidden = true;
      $$(".run-more.open").forEach((b) => { b.classList.remove("open"); b.setAttribute("aria-expanded", "false"); });
      this.id = null; this.anchor = null;
    },
  };
  document.addEventListener("pointerdown", (e) => {
    if (RunMenu.el && !RunMenu.el.hidden && !e.target.closest(".run-menu, .run-more")) RunMenu.close();
  });
  window.addEventListener("resize", () => RunMenu.close());
  $(".rail").addEventListener("scroll", () => RunMenu.close(), true);

  function togglePin(id) {
    const chat = chats.find((c) => c.id === id);
    if (!chat) return;
    chats = chats.filter((c) => c !== chat);
    chat.pinned = !chat.pinned;
    const pinnedCount = chats.filter((c) => c.pinned).length;
    chats.splice(chat.pinned ? pinnedCount : pinnedCount, 0, chat);   // last pinned / first recent
    persistChats();
    renderRuns();
    toast(chat.pinned ? t("Chat pinned") : t("Chat unpinned"));
  }
  function renameChat(id) {
    const row = $(`.run[data-id="${CSS.escape(id)}"]`, $("#runs"));
    const chat = chats.find((c) => c.id === id);
    if (!row || !chat) return;
    row.classList.add("editing");
    const span = $(".run-main span", row);
    const field = document.createElement("input");
    field.className = "run-rename";
    field.value = chat.title;
    field.maxLength = 120;
    field.setAttribute("aria-label", t("Chat name"));
    span.replaceWith(field);
    field.focus();
    field.select();
    let done = false;
    const finish = (keep) => {
      if (done) return;
      done = true;
      const v = field.value.trim();
      if (keep && v && v !== chat.title) { chat.title = v; chat.renamed = true; persistChats(); }
      renderRuns();
    };
    field.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); finish(true); }
      else if (e.key === "Escape") { e.preventDefault(); finish(false); }
      e.stopPropagation();
    });
    field.addEventListener("click", (e) => e.stopPropagation());
    field.addEventListener("blur", () => finish(true));
  }
  function deleteChat(id) {
    const at = chats.findIndex((c) => c.id === id);
    if (at < 0) return;
    const chat = chats[at], wasCurrent = id === currentId;
    chats.splice(at, 1);
    persistChats();
    if (wasCurrent) startNewChat(); else renderRuns();
    toast(t("Chat deleted"), 5000, {
      label: t("Undo"),
      run() {
        if (chats.some((c) => c.id === chat.id)) return;
        chats.splice(Math.min(at, chats.length), 0, chat);
        persistChats();
        if (wasCurrent && !history.length) openChat(chat.id);
        renderRuns();
      },
    });
  }

  /* drag to reorder: pointer events, so it works with a mouse and on touch screens */
  const RunDrag = {
    justDropped: false,
    init() {
      const box = $("#runs");
      box.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || e.target.closest(".run-more, .run-rename")) return;
        const row = e.target.closest(".run");
        if (!row || box.classList.contains("searching") || !chats.some((c) => c.id === row.dataset.id)) return;
        this.arm(e, row, box);
      });
    },
    arm(e, row, box) {
      const startY = e.clientY, startX = e.clientX, pid = e.pointerId;
      let dragging = false, target = null, holdTimer = null, minDy = 0, maxDy = 0, layout = null;
      const touch = e.pointerType === "touch";
      const begin = () => {
        dragging = true;
        RunMenu.close();
        layout = this.measure(box, row);
        minDy = layout.boxTop - layout.rowTop;          // the row stays inside the list while dragged
        maxDy = layout.boxBottom - layout.rowBottom;
        row.setPointerCapture(pid);
        row.classList.add("dragging");
        box.classList.add("sorting");
        if (navigator.vibrate && touch) navigator.vibrate(10);
      };
      if (touch) holdTimer = setTimeout(begin, 280);   // on touch: press and hold, so scrolling still works
      const move = (ev) => {
        if (ev.pointerId !== pid) return;
        if (!dragging) {
          const far = Math.abs(ev.clientY - startY) > 6 || Math.abs(ev.clientX - startX) > 6;
          if (touch) { if (far) cleanup(); return; }
          if (!far) return;
          begin();
        }
        ev.preventDefault();
        const dy = Math.max(minDy, Math.min(maxDy, ev.clientY - startY));
        row.style.transform = `translateY(${dy}px)`;
        target = this.dropTarget(layout, row, layout.rowMid + dy);
        this.makeRoom(layout, target);
        const rail = box.closest(".rail") || box;
        const rr = rail.getBoundingClientRect();
        if (ev.clientY < rr.top + 40) rail.scrollTop -= 8;
        else if (ev.clientY > rr.bottom - 40) rail.scrollTop += 8;
      };
      const up = (ev) => {
        if (ev.pointerId !== pid) return;
        const wasDragging = dragging;
        cleanup();
        if (!wasDragging || !target) return;
        this.justDropped = true;
        setTimeout(() => { this.justDropped = false; }, 0);
        this.drop(row.dataset.id, target);
      };
      const cleanup = () => {
        clearTimeout(holdTimer);
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", up);
        removeEventListener("pointercancel", up);
        row.classList.remove("dragging");
        box.classList.remove("sorting");
        $$(":scope > *", box).forEach((el) => { el.style.transform = ""; });
      };
      addEventListener("pointermove", move, { passive: false });
      addEventListener("pointerup", up);
      addEventListener("pointercancel", up);
    },
    // positions at the start of the drag: decisions use these, not the rows that are sliding around
    measure(box, row) {
      const items = $$(":scope > *", box);
      const r = row.getBoundingClientRect(), b = box.getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(box).rowGap) || 0;
      const rows = items.filter((el) => el.classList.contains("run") && el !== row).map((el) => {
        const rr = el.getBoundingClientRect();
        return { el, id: el.dataset.id, mid: rr.top + rr.height / 2, pinned: el.classList.contains("pinned") };
      });
      const recentHead = $('.runs-group[data-group="recent"]', box);
      return {
        items, rows, recentHead, from: items.indexOf(row), step: r.height + gap,
        recentTop: recentHead ? recentHead.getBoundingClientRect().top : Infinity,
        rowTop: r.top, rowBottom: r.bottom, rowMid: r.top + r.height / 2, boxTop: b.top, boxBottom: b.bottom,
      };
    },
    // where the dragged row would land: before which chat, and in which group
    dropTarget(L, row, y) {
      const group = L.recentHead ? (y < L.recentTop ? "pinned" : "recent") : (row.classList.contains("pinned") ? "pinned" : "recent");
      const inGroup = L.rows.filter((r) => r.pinned === (group === "pinned"));
      const next = inGroup.find((r) => y < r.mid);
      // the element the row is inserted in front of (end of "Pinned" = in front of the "Recent" header)
      const anchor = next ? next.el : group === "pinned" ? L.recentHead : null;
      return { before: next ? next.id : null, group, anchor };
    },
    // slide the other rows (and group headers) by one row height to open a gap where the row will land
    makeRoom(L, target) {
      const to = target.anchor ? L.items.indexOf(target.anchor) : L.items.length;
      L.items.forEach((el, i) => {
        if (i === L.from) return;
        const wasAfter = i > L.from, nowAfter = i >= to;
        const shift = (nowAfter ? 1 : 0) - (wasAfter ? 1 : 0);
        el.style.transform = shift ? `translateY(${shift * L.step}px)` : "";
      });
    },
    drop(id, { before, group }) {
      const chat = chats.find((c) => c.id === id);
      if (!chat) return;
      const pinChanged = chat.pinned !== (group === "pinned");
      chats = chats.filter((c) => c !== chat);
      chat.pinned = group === "pinned";
      let at = before ? chats.findIndex((c) => c.id === before) : -1;
      if (at < 0) at = group === "pinned" ? chats.filter((c) => c.pinned).length : chats.length;
      chats.splice(at, 0, chat);
      persistChats();
      renderRuns();
      if (pinChanged) toast(chat.pinned ? t("Chat pinned") : t("Chat unpinned"));
    },
  };
  RunDrag.init();

  /* ------------------------------------------------------------ evidence (right panel) */
  const Evidence = {
    index: -1,
    msg: null,
    show(i) {
      this.index = i;
      const msg = history[i];
      this.msg = msg || null;
      $$(".msg.bot", messagesEl).forEach((n) => n.classList.toggle("on", Number(n.dataset.index) === i));
      const list = $("#ev-list"), map = $("#ev-minimap");
      const reading = !!(msg && msg.reading);
      const sources = (!reading && msg && msg.sources) || [];
      const cited = new Set([...((msg && msg.content) || "").matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])));
      const row = (s, n, unused) => {
        const pct = Math.round(s.score * 100);
        return `<li class="src${unused ? " unused" : ""}" data-n="${n}"><button type="button" aria-expanded="false"><span class="n">${n}</span>
          <span class="name"><small>${esc(s.source)}</small><span>${esc(s.heading)}</span></span>
          <span class="score"><i style="--w:${pct}%"></i>${pct}%</span></button>
          <p class="body">${esc(s.body)}</p></li>`;
      };
      const numbered = sources.map((s, k) => ({ s, n: k + 1 }));
      const used = cited.size ? numbered.filter((x) => cited.has(x.n)) : numbered;
      const rest = cited.size ? numbered.filter((x) => !cited.has(x.n)) : [];
      $("#ev-title").textContent = !sources.length ? t("Sources") : cited.size ? t("Sources · {n} cited", { n: used.length }) : t("Sources · {n}", { n: sources.length });
      $("#ev-map").hidden = !sources.length;
      $("#ev-empty").hidden = !!sources.length;
      $("#ev-empty").textContent = reading
        ? t("Reading {n}… the sources appear here with the answer.", { n: pl(msg.sources.length, "chunk") })
        : msg && msg.noAnswer
        ? t("No sources were close enough to this question, so nothing was used for the answer.")
        : msg && msg.declined ? t("The assistant found nothing about this in the knowledge base, so no sources were used.")
        : t("Sources appear here with each answer: the passages the assistant read, how closely each one matches your question, and where they sit on the knowledge map.");
      list.innerHTML = used.map((x) => row(x.s, x.n, false)).join("") +
        (rest.length ? `<li class="ev-sep" aria-hidden="true">${t("Also retrieved · not used")}</li>` + rest.map((x) => row(x.s, x.n, true)).join("") : "");
      map.innerHTML = "";
      if (sources.length && msg.point) this.minimap(msg);
      renderRuns();
    },
    async minimap(msg) {
      try { await MapData.load(); } catch { return; }
      if (this.msg !== msg) return;
      const pos = (p) => ({ x: 3 + Math.max(0, Math.min(1, p.x)) * 94, y: 11 + (1 - Math.max(0, Math.min(1, p.y))) * 80 });
      const q = pos(msg.point);
      let html = MapData.points.map((p) => { const c = pos(p); return `<span class="d" style="left:${c.x}%;top:${c.y}%"></span>`; }).join("");
      let rays = "";
      msg.sources.forEach((s, k) => {
        const p = MapData.byId.get(s.id);
        if (!p) return;
        const c = pos(p);
        rays += `<line x1="${q.x}" y1="${q.y}" x2="${c.x}" y2="${c.y}" vector-effect="non-scaling-stroke"/>`;
        html += `<span class="h" style="left:${c.x}%;top:${c.y}%"></span><span class="hn" style="left:${c.x}%;top:${c.y}%">${k + 1}</span>`;
      });
      html += `<svg viewBox="0 0 100 100" preserveAspectRatio="none">${rays}</svg>
        <span class="qr" style="left:${q.x}%;top:${q.y}%"></span><span class="q" style="left:${q.x}%;top:${q.y}%"></span>
        <span class="cap">${t("◆ your question")}</span>`;
      $("#ev-minimap").innerHTML = html;
    },
    open(n) {
      const row = $(`#ev-list .src[data-n="${n}"]`);
      if (!row) return;
      $$("#ev-list .src.open").forEach((r) => { if (r !== row) { r.classList.remove("open"); $("button", r).setAttribute("aria-expanded", "false"); } });
      row.classList.add("open", "flash");
      $("button", row).setAttribute("aria-expanded", "true");
      row.scrollIntoView({ behavior: "smooth", block: "nearest" });
      setTimeout(() => row.classList.remove("flash"), 1200);
    },
  };
  $("#ev-list").addEventListener("click", (e) => {
    const b = e.target.closest(".src > button");
    if (!b) return;
    const open = b.parentElement.classList.toggle("open");
    b.setAttribute("aria-expanded", String(open));
  });
  $("#ev-map").addEventListener("click", () => {
    const i = Evidence.index, msg = Evidence.msg;
    if (!msg) return;
    const q = history[i - 1];
    lastHit = { query: msg.rewrite || (q && q.content) || "question", point: msg.point, sources: msg.sources, msg };
    location.hash = "map";
  });

  function save(id = currentId, hist = history) {
    let chat = chats.find((c) => c.id === id);
    if (!hist.length) {                           // an empty chat is not worth keeping
      if (chat) chats = chats.filter((c) => c !== chat);
    } else {
      if (!chat) {                                   // a new chat goes to the top of "Recent", under the pinned ones
        chat = { id };
        chats.splice(chats.filter((c) => c.pinned).length, 0, chat);
      }
      const first = hist.find((m) => m.role === "user");
      if (!chat.renamed) chat.title = first ? first.content : t("New chat");
      chat.updated = Date.now();
      chat.history = hist.slice(-40);
    }
    // the order is the user's: no re-sorting by activity. Over 30 chats, the oldest unpinned ones go.
    const dropOldest = () => {
      const loose = chats.filter((c) => !c.pinned && c.id !== currentId);
      if (!loose.length) return false;
      const oldest = loose.reduce((a, b) => (a.updated <= b.updated ? a : b));
      chats = chats.filter((c) => c !== oldest);
      return true;
    };
    while (chats.filter((c) => !c.pinned).length > 30 && dropOldest());
    persistChats(dropOldest);
    store.set("kb.current", currentId);
    try { localStorage.removeItem("kb.history"); } catch { /* ignore */ }
    renderRuns();
  }
  function openChat(id) {
    if (busy) busy.abort();
    currentId = id;
    const chat = chats.find((c) => c.id === id);
    history = chat ? chat.history.slice() : [];
    store.set("kb.current", currentId);
    renderHistory();
  }

  /* ------------------------------------------------------------ streaming */
  async function* sseEvents(response) {
    const reader = response.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const raw = buf.slice(0, i);
        buf = buf.slice(i + 2);
        let event = "message", data = "";
        raw.split("\n").forEach((line) => {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) data += line.slice(5).trim();
        });
        if (data) yield { event, data: JSON.parse(data) };
      }
    }
  }

  /* photo: {full, thumb} from the composer, or {thumb, vision} when an answer is regenerated */
  const fullPhotos = new WeakMap();      // question -> full-size photo, kept in memory (history stores only the thumbnail)
  const withPhotoNote = (m) => (m.vision ? `[Attached image. What it shows: ${m.vision}]\n\n${m.content}` : m.content);
  async function ask(text, photo = null) {
    text = text.trim();
    if (photo && !text) text = t("What is in this photo?");
    if (!text || busy) return;
    $("#empty").hidden = true;
    setEmpty(false);
    $$(".next", messagesEl).forEach((n) => n.remove());
    const turn = { role: "user", content: text };
    if (photo) { turn.image = photo.thumb; if (photo.vision) turn.vision = photo.vision; if (photo.full) fullPhotos.set(turn, photo.full); }
    history.push(turn);
    const chatId = currentId, chatHist = history;     // the chat this question belongs to
    messagesEl.append(userBubble(text, turn.image));
    const msg = { role: "assistant", content: "", think: "", sources: null, timings: {} };
    const node = botShell();
    messagesEl.append(node);
    scrollDown(true);

    setBusy(true);
    renderRuns();
    setStatus(t("running…"));
    Pipe.reset();
    const sendImage = photo && photo.full && !photo.vision;
    if (sendImage) Pipe.set("see", "active", t("reading…"));
    else Pipe.set("retrieve", "active", t("embedding…"));
    const payload = {
      // skip failed turns and "not in the knowledge base" turns (and the questions that led to them)
      messages: history.filter((m, i) => !m.error && !m.noAnswer && !(history[i + 1] && (history[i + 1].noAnswer || history[i + 1].error)))
        .map((m) => ({ role: m.role, content: withPhotoNote(m) })),
      image: sendImage ? photo.full.split(",")[1] : undefined,
      think: $("#think-toggle").checked,
      tone: settings.tone,
      top_k: settings.top_k,
      model: settings.model || undefined,
      answer_lang: prefs.answerLang,
      limit_unit: prefs.limitUnit,
      limit_n: prefs.limitUnit === "off" ? 0 : prefs.limitN,
      session_id: currentId,
    };

    let raf = 0;
    const paint = () => { raf = 0; renderBot(node, msg, true); scrollDown(); };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };

    try {
      const r = await fetch("/kb/chat/stream", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload), signal: busy.signal,
      });
      if (!r.ok) {
        const detail = (await r.json().catch(() => ({}))).detail;
        // no JSON = the answer came from Cloudflare or the tunnel, not from KB Helper
        throw new Error(typeof detail === "string" ? detail : detail ? JSON.stringify(detail)
          : r.status >= 500 ? t("the server is not reachable right now (HTTP {s}), try again in a minute", { s: r.status })
          : `HTTP ${r.status} ${r.statusText}`.trim());
      }
      for await (const { event, data } of sseEvents(r)) {
        if (event === "vision") {
          msg.seen = { model: data.model, text: data.text || "", ms: data.ms };
          if (data.text) {
            turn.vision = data.text;               // follow-up questions remember what the photo showed
            Pipe.set("see", "done", fmtMs(data.ms));
            Pipe.set("retrieve", "active", t("embedding…"));
          }
          schedule();
        } else if (event === "rewrite") {
          msg.rewrite = data.query;
          schedule();
        } else if (event === "sources") {
          msg.sources = data.sources;
          msg.point = data.point;
          msg.timings.retrieve_ms = data.retrieve_ms;
          Pipe.set("retrieve", "done", fmtMs(data.retrieve_ms - ((msg.seen && msg.seen.ms) || 0)));
          Pipe.set("augment", "done", pl(data.sources.length, "chunk"));
          Pipe.set("generate", "active", t("streaming…"));
          // the cards appear once the answer is ready: if it turns out to be "nothing in the knowledge base",
          // showing where the assistant looked would only mislead (feedback from Allied Testing)
          msg.reading = data.sources.length > 0;
          history.push(msg);                 // provisional, so the evidence panel can show it now
          node.dataset.index = history.length - 1;
          Evidence.show(history.length - 1);
          history.pop();
          schedule();
        } else if (event === "think") {
          msg.think += data.t;
          if (!msg.timings.first_think_ms) msg.timings.first_think_ms = 1;
          schedule();
        } else if (event === "no_answer") {
          const lang = noAnswerLang(text);
          msg.noAnswer = { best: data.best_score, min: data.min_score, lang, ru: lang === "ru", text: data.text || "" };
          Pipe.set("augment", "done", pl(0, "chunk"));
          Pipe.set("generate", "done", t("not in KB"));
          schedule();
        } else if (event === "declined") {
          // the assistant said the knowledge base has nothing on it: no sources and no map points
          msg.sources = [];
          msg.declined = true;
          Pipe.set("augment", "done", pl(0, "chunk"));
          fillSources(node, []);
          history.push(msg);
          Evidence.show(history.length - 1);
          history.pop();
          schedule();
        } else if (event === "token") {
          msg.content += data.t;
          schedule();
        } else if (event === "replace") {   // final text from the server: citations added or a leak removed
          msg.content = data.text;
          schedule();
        } else if (event === "done") {
          Object.assign(msg.timings, data.timings);
          msg.qid = data.query_id;
          msg.model = data.model;
          msg.tokens = data.tokens;
          msg.tone = settings.tone;
          setSourcesCol(msg);
          if (!msg.noAnswer) Pipe.set("generate", "done", `${fmtMs(data.timings.total_ms - (data.timings.vision_ms || 0))} · ${data.tokens} tok`);
        } else if (event === "error") {
          throw new Error(data.detail);
        }
      }
      if (!msg.content && !msg.noAnswer) msg.content = `_${t("The model returned an empty answer.")}_`;
    } catch (e) {
      if (e.name === "AbortError") {
        msg.content = (msg.content || "") + `\n\n_${t("— stopped —")}_`;
        msg.stopped = true;
        Pipe.set("generate", "fail", t("stopped"));
      } else {
        msg.error = true;
        msg.content = t("Something went wrong: {e}", { e: e.message });
        node.classList.add("error");
        $$("#pipeline li.active").forEach((li) => { li.className = "fail"; $("small", li).textContent = t("error"); });
      }
    } finally {
      if (raf) cancelAnimationFrame(raf);
      delete msg.reading;
      if (!msg.error && msg.point) lastHit = { query: msg.rewrite || text, point: msg.point, sources: msg.sources || [], msg };
      if (msg.error) {
        showError(node, msg);
      } else {
        renderBot(node, msg, false);
        fillSources(node, msg.sources, msg.content);
        fillMeta(node, msg);
      }
      if (chatId !== currentId) {                  // user switched chats while this was running
        chatHist.push(msg);
        save(chatId, chatHist);
        setBusy(false);
        return;
      }
      history.push(msg);
      node.dataset.index = history.length - 1;
      save();
      setBusy(false);
      if (!msg.error) Evidence.show(history.length - 1); else renderRuns();
      setStatus(msg.error ? t("run failed") : undefined);
      updateRedo();
      renderNext();
      scrollDown();
      loadStats();
    }
  }

  function setBusy(on) {
    const btn = $("#ask");
    busy = on ? new AbortController() : null;
    $("span", btn).textContent = on ? t("Stop") : t("Ask");
    btn.classList.toggle("stop", on);
    $("#motif").classList.toggle("busy", on);
  }

  /* ------------------------------------------------------------ chat events */
  const input = $("#input");
  const autosize = () => { input.style.height = "auto"; input.style.height = `${Math.min(input.scrollHeight, 160)}px`; };
  input.addEventListener("input", autosize);
  /* iOS scrolls the whole page up to show the keyboard and leaves it there — put it back */
  const unshift = () => { if (matchMedia("(max-width: 700px)").matches && $("#view-assistant").classList.contains("on")) window.scrollTo(0, 0); };
  input.addEventListener("blur", () => setTimeout(unshift, 50));
  window.visualViewport && visualViewport.addEventListener("resize", () => { if (document.activeElement !== input) unshift(); });
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    const mod = e.metaKey || e.ctrlKey;
    if (prefs.enter || mod) { e.preventDefault(); $("#composer").requestSubmit(); }
  });
  $("#composer").addEventListener("submit", (e) => {
    e.preventDefault();
    if (busy) { busy.abort(); return; }
    const text = input.value, photo = Photo.take();
    if (!text.trim() && !photo) return;
    input.value = "";
    autosize();
    ask(text, photo);
  });

  /* photos: attach button, paste (Cmd+V of a screenshot) or drag and drop onto the chat */
  const Photo = {
    full: null, thumb: null,
    async load(file) {
      if (!file) return;
      if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { toast(t("Only photos and screenshots (PNG, JPEG, WEBP, GIF) can be attached")); return; }
      if (!Models.vision) { toast(t("Photos need a vision model on the server")); return; }
      try {
        const img = await new Promise((res, rej) => {
          const url = URL.createObjectURL(file), im = new Image();
          im.onload = () => { URL.revokeObjectURL(url); res(im); };
          im.onerror = () => { URL.revokeObjectURL(url); rej(new Error("decode")); };
          im.src = url;
        });
        this.full = this.scale(img, 1280, 0.86);   // enough to read text on a screenshot, small to send
        this.thumb = this.scale(img, 360, 0.72);   // kept in the chat history
      } catch { toast(t("Could not read this image")); return; }
      $("#attach-img").src = this.thumb;
      $("#attach-note").textContent = t("{model} will read it, then the knowledge base is searched", { model: Models.vision });
      $("#attach-preview").hidden = false;
      input.focus();
    },
    scale(img, max, quality) {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext("2d");
      g.fillStyle = "#fff";                        // transparent PNGs: white, not black, behind them
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", quality);
    },
    take() {
      if (!this.full) return null;
      const p = { full: this.full, thumb: this.thumb };
      this.clear();
      return p;
    },
    clear() {
      this.full = this.thumb = null;
      $("#attach-preview").hidden = true;
      $("#attach-img").removeAttribute("src");
      $("#attach-file").value = "";
    },
  };
  $("#attach").addEventListener("click", () => $("#attach-file").click());
  $("#attach-file").addEventListener("change", (e) => Photo.load(e.target.files[0]));
  $("#attach-clear").addEventListener("click", () => { Photo.clear(); input.focus(); });
  input.addEventListener("paste", (e) => {
    const item = [...(e.clipboardData ? e.clipboardData.items : [])].find((i) => i.kind === "file" && i.type.startsWith("image/"));
    if (!item || !Models.vision) return;
    e.preventDefault();
    Photo.load(item.getAsFile());
  });
  const dropZone = $("#view-assistant");
  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  dropZone.addEventListener("dragover", (e) => {
    if (!hasFiles(e) || !Models.vision) return;
    e.preventDefault();
    $("#composer").classList.add("drop");
  });
  dropZone.addEventListener("dragleave", (e) => { if (!dropZone.contains(e.relatedTarget)) $("#composer").classList.remove("drop"); });
  dropZone.addEventListener("drop", (e) => {
    $("#composer").classList.remove("drop");
    if (!hasFiles(e) || !Models.vision) return;
    e.preventDefault();
    Photo.load(e.dataTransfer.files[0]);
  });
  $("#m-new").addEventListener("click", () => { location.hash = "assistant"; $("#new-chat").click(); });
  $("#new-chat").addEventListener("click", () => {
    if (busy) busy.abort();
    save();                                          // keep the current chat in the list
    currentId = newId();
    history = [];
    store.set("kb.current", currentId);
    Pipe.reset();
    renderHistory();
    renderRuns();
    const wasDrawer = Drawer.isOpen;
    Drawer.close();
    if (!wasDrawer && !matchMedia("(max-width: 700px)").matches) input.focus();
  });
  /* settings: tone, number of sources, model */
  const settings = Object.assign({ tone: "formal", top_k: 8, model: "" }, store.get("kb.settings", {}));
  const saveSettings = () => store.set("kb.settings", settings);
  function toneName(v) { return t(v.charAt(0).toUpperCase() + v.slice(1)); }
  function paintSettings() {
    $$("#tone button").forEach((b) => { const on = b.dataset.v === settings.tone; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); });
    $("#topk-dec").disabled = settings.top_k <= 1;
    $("#topk-inc").disabled = settings.top_k >= 10;
    $("#topk").value = settings.top_k;
    $("#topk-val").textContent = settings.top_k;
    const tone = toneName(settings.tone);
    $("#style-summary").textContent = `${tone} · ${settings.top_k}`;
    $("#style-btn").title = t("Answer style: {tone}, up to {n}", { tone, n: pl(settings.top_k, "source") });
  }
  /* answer style: a second chip in the composer, same pop-up as the model menu */
  $("#style-btn").addEventListener("click", (e) => { e.stopPropagation(); setMenu("style", $("#style-menu").hidden); });
  $("#style-menu").addEventListener("click", (e) => e.stopPropagation());
  $("#style-menu").addEventListener("keydown", (e) => { if (e.key === "Escape") { setMenu("style", false); $("#style-btn").focus(); } });
  $("#tone").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) { settings.tone = b.dataset.v; saveSettings(); paintSettings(); }
  });
  const stepTopk = (d) => { settings.top_k = Math.min(10, Math.max(1, settings.top_k + d)); saveSettings(); paintSettings(); };
  $("#topk-dec").addEventListener("click", () => stepTopk(-1));
  $("#topk-inc").addEventListener("click", () => stepTopk(1));
  $("#topk").addEventListener("input", (e) => { settings.top_k = Number(e.target.value); saveSettings(); paintSettings(); });
  /* model picker: a chip inside the composer with a pop-up menu, like ChatGPT / Gemini */
  const Models = { list: [], def: "", vision: null };
  function modelHint(m) {
    const size = parseFloat((m.match(/(\d+(?:\.\d+)?)b\b/i) || [])[1]);
    if (!size) return t("Local model");
    if (size <= 2) return t("Fastest · good for quick answers");
    if (size <= 5) return t("Balanced · smarter, a bit slower");
    return t("Most capable · slowest");
  }
  const currentModel = () => settings.model || Models.def;
  function paintModels() {
    $("#model-name").textContent = currentModel() || t("model");
    const menu = $("#model-menu");
    menu.innerHTML = `<p class="mm-head">${t("Model")}</p>` + Models.list.map((m) => `
      <button type="button" role="option" class="mm-item${m === currentModel() ? " on" : ""}" aria-selected="${m === currentModel()}" data-m="${esc(m)}">
        <span class="mm-text"><b>${esc(m)}${m === Models.def ? `<i class="mm-tag">${t("default")}</i>` : ""}</b><small>${modelHint(m)}</small></span>
        <svg class="mm-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
      </button>`).join("") +
      (Models.list.length < 2 ? `<p class="mm-foot">${t("Pull more models into Ollama on the server and they appear here.")}</p>` : "");
  }
  function setMenu(name, open) {                    // name: "model" | "style"; only one menu open at a time
    ["model", "style"].forEach((n) => {
      const on = open && n === name;
      $(`#${n}-menu`).hidden = !on;
      $(`#${n}-btn`).setAttribute("aria-expanded", String(on));
      $(`#${n}-btn`).parentElement.classList.toggle("open", on);
    });
    if (open && name === "model") { const on = $("#model-menu .mm-item.on") || $("#model-menu .mm-item"); on && on.focus(); }
  }
  const setModelMenu = (open) => setMenu("model", open);
  $("#model-btn").addEventListener("click", (e) => { e.stopPropagation(); setModelMenu($("#model-menu").hidden); });
  $("#model-menu").addEventListener("click", (e) => {
    e.stopPropagation();
    const b = e.target.closest(".mm-item");
    if (!b) return;
    settings.model = b.dataset.m === Models.def ? "" : b.dataset.m;
    saveSettings(); paintModels(); setModelMenu(false); input.focus();
  });
  $("#model-menu").addEventListener("keydown", (e) => {
    const items = $$("#model-menu .mm-item"), i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]; n && n.focus(); }
    if (e.key === "Escape") { setModelMenu(false); $("#model-btn").focus(); }
  });
  document.addEventListener("click", () => { if (!$("#model-menu").hidden || !$("#style-menu").hidden) setMenu("model", false); });
  async function loadModels() {
    try {
      const r = await api("/kb/models");
      // strongest first: 8b (most capable) → 4b (balanced) → 1.7b (fastest)
      const size = (m) => parseFloat((m.match(/(\d+(?:\.\d+)?)b\b/i) || [])[1]) || 0;
      Models.list = [...r.models].sort((a, b) => size(b) - size(a) || a.localeCompare(b));
      Models.def = r.default; Models.vision = r.vision || null;
      $("#attach").hidden = !Models.vision;
      if (settings.model && !r.models.includes(settings.model)) { settings.model = ""; saveSettings(); }
      // one model offered: it is chosen automatically (a photo goes to the vision model first), no menu to show
      $("#model-btn").hidden = Models.list.length < 2;
      paintModels();
    } catch (e) { toast(t("Models: {e}", { e: e.message })); }
  }
  paintSettings();
  loadModels();

  $("#think-toggle").checked = store.get("kb.think", true);
  $("#think-toggle").addEventListener("change", (e) => { store.set("kb.think", e.target.checked); $("#set-think").checked = e.target.checked; });

  EXAMPLES.forEach((q) => {
    const b = el("button", "", esc(q));
    b.type = "button";
    b.addEventListener("click", () => ask(q));
    $("#examples").append(b);
  });

  messagesEl.addEventListener("click", async (e) => {
    const node = e.target.closest(".msg.bot");
    if (!node) return;
    const msg = history[Number(node.dataset.index)];
    const index = Number(node.dataset.index);
    const cite = e.target.closest(".cite");
    if (cite) {
      if (Evidence.index !== index) Evidence.show(index);
      Evidence.open(cite.dataset.n);
      Sheet.open();
      return;
    }
    const th = e.target.closest(".think-head");
    if (th) { th.parentElement.classList.toggle("open"); return; }
    const act = e.target.closest("[data-act]");
    if (act && act.dataset.act === "new") { input.value = ""; autosize(); input.focus(); return; }
    if (!act || !msg) return;
    if (act.dataset.act === "evidence") {
      Evidence.show(index);
      Pipe.fromMsg(msg);
      Sheet.open();
    } else if (act.dataset.act === "redo" || act.dataset.act === "retry") {
      if (busy || index !== history.length - 1) return;
      const q = history[index - 1];
      history.splice(index - 1, 2);
      save();
      renderHistory();
      // the photo's description is reused if it was read; otherwise the photo is sent again
      // (full size while the page is open, the thumbnail after a reload)
      const photo = q && q.image ? (q.vision ? { thumb: q.image, vision: q.vision } : { thumb: q.image, full: fullPhotos.get(q) || q.image }) : null;
      if (q) ask(q.content, photo);
    } else if (act.dataset.act === "map") {
      const q = history[index - 1];
      lastHit = { query: msg.rewrite || (q && q.content) || "question", point: msg.point,
        sources: msg.noAnswer || msg.declined ? [] : msg.sources || [], msg };
      location.hash = "map";
    } else if (act.dataset.act === "copy") {
      try {
        await navigator.clipboard.writeText(msg.noAnswer ? NOANSWER(msg.noAnswer).title + "." : msg.content);
        // the icon turns into a check mark for a moment, like ChatGPT and Claude do
        clearTimeout(act._copied);
        act.classList.remove("copied");
        void act.offsetWidth;                 // restart the animation on a repeated click
        act.classList.add("copied");
        act.title = t("Copied");
        act._copied = setTimeout(() => { act.classList.remove("copied"); act.title = t("Copy answer"); }, 1800);
      } catch { toast(t("Copy is not available here")); }
    } else if (act.dataset.act === "up" || act.dataset.act === "down") {
      const rating = act.dataset.act === "up" ? 1 : -1;
      try {
        await api(`/kb/feedback/${msg.qid}`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rating }),
        });
        msg.rating = rating;
        save();
        fillMeta(node, msg);
        toast(rating === 1 ? t("Thanks! Marked as helpful") : t("Thanks! Marked as not helpful"));
      } catch (err) { toast(err.message); }
    }
  });

  const Sheet = {
    open() { if (matchMedia("(max-width: 700px)").matches) { $("#evidence").classList.add("sheet-open"); document.body.classList.add("sheet-lock"); } },
    close() { $("#evidence").classList.remove("sheet-open"); document.body.classList.remove("sheet-lock"); },
  };
  $("#ev-close").addEventListener("click", () => Sheet.close());

  /* ------------------------------------------------------------ knowledge map */
  const MapView = (() => {
    const W = 1000, H = 720, PAD = 48;
    const svg = $("#map");
    const stage = svg.parentElement;
    const tip = $("#map-tip");
    const NS = "http://www.w3.org/2000/svg";
    let points = [];
    let byId = new Map();
    let loaded = false;
    let selectedDoc = null;
    let shownHit = null;
    let vb = { x: 0, y: 0, w: W, h: H };
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const narrow = () => { const w = svg.clientWidth || W; return clamp(W / w * 0.55, 1, 2.2); };
    const k = () => (vb.w / W) * narrow();          // marker scale: follows zoom, larger on phones

    const sx = (x) => PAD + clamp(x, -0.05, 1.05) * (W - 2 * PAD);
    const sy = (y) => H - PAD - clamp(y, -0.05, 1.05) * (H - 2 * PAD);
    const node = (tag, attrs, parent) => {
      const n = document.createElementNS(NS, tag);
      Object.entries(attrs).forEach(([a, v]) => n.setAttribute(a, v));
      if (parent) parent.append(n);
      return n;
    };

    async function load(force) {
      if (loaded && !force && MapData.loaded) return;
      await MapData.load(force);
      points = MapData.points;
      byId = MapData.byId;
      loaded = true;
      draw();
      legend();
    }

    /* ---- view: zoom + pan through the viewBox ---- */
    function applyView() {
      svg.setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
      svg.style.setProperty("--k", k().toFixed(4));
      clusters();
      overlay(false);
    }
    function zoom(f, cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2) {
      const nw = clamp(vb.w * f, W / 8, W);   // zoom range
      const r = nw / vb.w;
      vb = { x: cx - (cx - vb.x) * r, y: cy - (cy - vb.y) * r, w: nw, h: nw * H / W };
      pan(0, 0);
    }
    function pan(dx, dy) {          // the map can be pulled until half of the view is past its edge
      vb.x = clamp(vb.x + dx, -vb.w * 0.5, W - vb.w * 0.5);
      vb.y = clamp(vb.y + dy, -vb.h * 0.5, H - vb.h * 0.5);
      applyView();
    }
    function toSvg(e) {
      const m = svg.getScreenCTM();
      return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : { x: W / 2, y: H / 2 };
    }
    stage.addEventListener("wheel", (e) => {
      if (!loaded) return;
      e.preventDefault();
      const p = toSvg(e);
      zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, p.x, p.y);
    }, { passive: false });
    /* touch + mouse: one pointer drags the map, two pointers pinch to zoom, a double tap zooms in */
    const unit = () => { const m = svg.getScreenCTM(); return m ? 1 / m.a : 1; };
    const ptrs = new Map();
    let drag = null, pinch = null, lastTap = null;
    const pinchState = () => {
      const [a, b] = [...ptrs.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    function used() { stage.classList.add("used"); }       // hides the gesture hint after the first touch
    stage.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      used();
      if (ptrs.size === 2) {
        pinch = pinchState();
        if (drag) drag.moved = true;                       // a pinch is never a tap on a dot
        stage.classList.add("dragging"); tip.hidden = true;
      } else if (ptrs.size === 1) {
        drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false, id: e.pointerId };
      }
    });
    stage.addEventListener("pointermove", (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && ptrs.size >= 2) {
        const now = pinchState(), u = unit();
        const at = toSvg({ clientX: now.x, clientY: now.y });
        pan(-(now.x - pinch.x) * u, -(now.y - pinch.y) * u);
        zoom(pinch.d / now.d, at.x, at.y);
        pinch = now;
        return;
      }
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
      if (!drag.moved) { drag.moved = true; stage.setPointerCapture(drag.id); stage.classList.add("dragging"); tip.hidden = true; }
      const u = unit();
      drag.x = e.clientX; drag.y = e.clientY;
      pan(-dx * u, -dy * u);
    });
    const endDrag = (e) => {
      ptrs.delete(e.pointerId);
      if (ptrs.size === 1) {                              // one finger left after a pinch: keep dragging with it
        pinch = null;
        const [id, p] = [...ptrs.entries()][0];
        drag = { x: p.x, y: p.y, x0: p.x, y0: p.y, moved: true, id };
        return;
      }
      if (ptrs.size) return;
      pinch = null;
      const wasTap = drag && !drag.moved;
      if (drag && drag.moved) { stage.classList.remove("dragging"); setTimeout(() => { drag = null; }, 0); } else drag = null;
      // double tap on a touch screen zooms in where it happened (the mouse has dblclick)
      if (wasTap && e.pointerType !== "mouse") {
        const now = Date.now();
        if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
          const p = toSvg(e);
          zoom(1 / 1.8, p.x, p.y);
          lastTap = null;
        } else lastTap = { t: now, x: e.clientX, y: e.clientY };
      }
    };
    stage.addEventListener("pointerup", endDrag);
    stage.addEventListener("pointercancel", endDrag);
    stage.addEventListener("dblclick", (e) => { const p = toSvg(e); zoom(e.shiftKey ? 1.8 : 1 / 1.8, p.x, p.y); });
    /* full screen map (phones): more room to move around */
    const card = stage.closest(".map-card");
    function setFull(on) {
      card.classList.toggle("full", on);
      document.body.classList.toggle("map-full", on);
      $("#map-full").setAttribute("aria-pressed", String(on));
      $("#map-full").title = on ? t("Exit full screen") : t("Full screen");
      $("#map-full").setAttribute("aria-label", $("#map-full").title);
      requestAnimationFrame(applyView);
    }
    $("#map-full").addEventListener("click", () => setFull(!card.classList.contains("full")));
    addEventListener("keydown", (e) => { if (e.key === "Escape" && card.classList.contains("full")) setFull(false); });
    addEventListener("hashchange", () => { if (card.classList.contains("full")) setFull(false); });
    $("#zoom-in").addEventListener("click", () => zoom(1 / 1.4));
    $("#zoom-out").addEventListener("click", () => zoom(1.4));
    $("#zoom-reset").addEventListener("click", () => { vb = { x: 0, y: 0, w: W, h: H }; highlightDoc(null); applyView(); });

    /* ---- drawing ---- */
    function draw() {
      svg.innerHTML = "";
      ["cross", "labels", "rays", "dots", "hits", "ghosts", "query"].forEach((id) => node("g", { id: `m-${id}` }, svg));
      const dots = $("#m-dots", svg);
      points.forEach((p) => {
        const c = node("circle", { class: "dot", cx: sx(p.x), cy: sy(p.y) }, dots);
        c.dataset.id = p.id;
        c.dataset.source = p.source;
      });
      applyView();
      highlightDoc(selectedDoc);
      count();
    }

    function docGroups() {
      const g = {};
      points.forEach((p) => { (g[p.source] = g[p.source] || []).push(p); });
      return g;
    }

    function clusters() {
      const box = $("#m-labels", svg);
      if (!box) return;
      box.innerHTML = "";
      const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
      Object.entries(docGroups()).filter(([src, ps]) => ps.length >= 7 || src === selectedDoc).forEach(([src, ps]) => {
        const t = node("text", { class: `cluster${src === selectedDoc ? " on" : ""}`, x: sx(med(ps.map((p) => p.x))),
          y: sy(Math.max(...ps.map((p) => p.y))) - 16 * k(), "text-anchor": "middle" }, box);
        t.dataset.source = src;
        t.textContent = src;
      });
    }

    function count() {
      const docs = Object.keys(docGroups()).length;
      $("#map-count").textContent = t("{chunks} · {docs} · {what}", { chunks: pl(points.length, "chunk"), docs: pl(docs, "document"), what: selectedDoc ? t("isolating {doc}", { doc: selectedDoc }) : t("all documents") });
    }

    function legend() {
      const ul = $("#legend");
      ul.innerHTML = "";
      Object.entries(docGroups()).sort((a, b) => b[1].length - a[1].length).forEach(([src, ps]) => {
        const li = el("li", src === selectedDoc ? "on" : "", `<span>${esc(src)}</span><small>${ps.length}</small>`);
        li.dataset.source = src;
        li.setAttribute("role", "button");
        li.setAttribute("aria-pressed", String(src === selectedDoc));
        ul.append(li);
      });
    }

    function highlightDoc(src) {
      selectedDoc = src;
      svg.classList.toggle("focus", !!src);
      $$(".dot", svg).forEach((d) => d.classList.toggle("hl", !!src && d.dataset.source === src));
      clusters();
      $$("#legend li").forEach((li) => { li.classList.toggle("on", li.dataset.source === src); li.setAttribute("aria-pressed", String(li.dataset.source === src)); });
      count();
    }

    // question marker, crosshair, rays and numbered hits; sizes follow the zoom
    function overlay(animate) {
      const cross = $("#m-cross", svg), rays = $("#m-rays", svg), hits = $("#m-hits", svg), q = $("#m-query", svg);
      const ghosts = $("#m-ghosts", svg);
      if (!q) return;
      [cross, rays, hits, ghosts, q].forEach((g) => { g.innerHTML = ""; });
      // the chat's other questions: small faded diamonds, a click shows that question
      chatHits().forEach((c, n) => {
        if (shownHit && c.msg === shownHit.msg) return;
        const s = k(), gx = sx(c.point.x), gy = sy(c.point.y), r = 6 * s;
        const g = node("g", { class: "q-ghost" }, ghosts);
        g.dataset.n = n;
        node("rect", { x: gx - r, y: gy - r, width: 2 * r, height: 2 * r, transform: `rotate(45 ${gx} ${gy})` }, g);
        const tx = node("text", { x: gx + 10 * s, y: gy + 4 * s }, g);
        tx.textContent = `Q${n + 1}`;
      });
      $$(".dot.hit", svg).forEach((d) => d.classList.remove("hit"));
      const h = shownHit;
      if (!h || !h.point) return;
      const s = k();
      const qx = sx(h.point.x), qy = sy(h.point.y);
      node("line", { class: "cross", x1: -W, x2: 2 * W, y1: qy, y2: qy }, cross);
      node("line", { class: "cross", x1: qx, x2: qx, y1: -H, y2: 2 * H }, cross);
      (h.sources || []).forEach((src, i) => {
        const p = byId.get(src.id);
        if (!p) return;
        const x = sx(p.x), y = sy(p.y);
        const line = node("line", { class: "ray", x1: qx, y1: qy, x2: x, y2: y }, rays);
        if (animate) line.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: i * 90, fill: "both" });
        node("circle", { class: "hit-glow", cx: x, cy: y }, hits);
        node("circle", { class: "hit-dot", cx: x, cy: y }, hits);
        const tag = node("g", { class: "hit-tag" }, hits);
        node("rect", { x: x + 8 * s, y: y - 26 * s, width: 17 * s, height: 16 * s }, tag);
        const t = node("text", { x: x + 16.5 * s, y: y - 14 * s, "text-anchor": "middle" }, tag);
        t.textContent = i + 1;
        const dot = $(`.dot[data-id="${src.id}"]`, svg);
        if (dot) dot.classList.add("hit");
      });
      const d = 10 * s;
      node("rect", { class: "q-ring", x: qx - 11 * s, y: qy - 11 * s, width: 22 * s, height: 22 * s }, q);
      node("rect", { class: "q", x: qx - d, y: qy - d, width: 2 * d, height: 2 * d, transform: `rotate(45 ${qx} ${qy})` }, q);
      const label = `“${h.query.length > 48 ? `${h.query.slice(0, 46)}…` : h.query}”`;
      const pill = node("g", { class: "q-pill" }, q);
      const tw = label.length * 7.9 * s, ph = 30 * s, pw = tw + 20 * s;
      let px = clamp(qx - pw / 2, vb.x + 8 * s, vb.x + vb.w - pw - 8 * s);
      const py = qy + 22 * s + ph > vb.y + vb.h ? qy - 22 * s - ph : qy + 22 * s;
      node("rect", { class: "shadow", x: px + 4 * s, y: py + 4 * s, width: pw, height: ph }, pill);
      node("rect", { x: px, y: py, width: pw, height: ph }, pill);
      const t = node("text", { x: px + pw / 2, y: py + ph / 2 + 4.5 * s, "text-anchor": "middle" }, pill);
      t.textContent = label;
    }

    function hit(h, animate = true) {
      if (h.msg && h.msg.noAnswer && h.best == null) { h.best = h.msg.noAnswer.best; h.min = h.msg.noAnswer.min; }
      shownHit = h;
      overlay(animate);
      showDetail(h);
      chatList();
    }

    /* every answered question of the open chat, so the map is not limited to the last one */
    function chatHits() {
      const out = [];
      history.forEach((m, i) => {
        if (m.role !== "assistant" || m.error || !m.point) return;
        const q = history[i - 1];
        out.push({ query: m.rewrite || (q && q.content) || "question", asked: (q && q.content) || "", point: m.point,
          sources: m.noAnswer || m.declined ? [] : m.sources || [], msg: m,
          best: m.noAnswer ? m.noAnswer.best : undefined, min: m.noAnswer ? m.noAnswer.min : undefined });
      });
      return out;
    }
    function chatList() {
      const box = $("#map-chat");
      const list = chatHits();
      box.hidden = !list.length;
      if (!list.length) return;
      box.innerHTML = `<div class="side-title"><h4>${t("Questions in this chat")}</h4><small>${t("click to show")}</small></div>
        <ol class="chat-qs">${list.map((c, n) => {
          const cited = new Set([...(c.msg.content || "").matchAll(/\[(\d{1,2})\]/g)].map((m) => m[1])).size;
          const status = c.msg.noAnswer ? t("not in KB") : c.msg.declined ? t("nothing found")
            : cited ? t("{a} of {b} cited", { a: cited, b: pl(c.sources.length, "source") }) : pl(c.sources.length, "source");
          const on = shownHit && shownHit.msg === c.msg;
          return `<li><button type="button" data-n="${n}" class="${on ? "on" : ""}" aria-pressed="${on}"><span class="qn">Q${n + 1}</span>
            <span class="qt">${esc(c.asked || c.query)}</span><small>${status}</small></button></li>`;
        }).join("")}</ol>`;
    }
    function showChatHit(n) {
      const c = chatHits()[Number(n)];
      if (!c) return;
      highlightDoc(null);
      hit(c);
    }
    $("#map-chat").addEventListener("click", (e) => { const b = e.target.closest("button[data-n]"); if (b) showChatHit(b.dataset.n); });

    function srcRows(sources) {
      return `<ol class="src-list ev-list">${(sources || []).map((s, i) => {
        const pct = Math.round(s.score * 100);
        return `<li class="src" data-id="${s.id}"><button type="button" aria-expanded="false"><span class="n">${i + 1}</span>
          <span class="name"><small>${esc(s.source)}</small><span>${esc(s.heading)}</span></span>
          <span class="score"><i style="--w:${pct}%"></i>${pct}%</span></button>
          <p class="body">${esc(s.body)}</p></li>`;
      }).join("")}</ol>`;
    }

    function showDetail(h) {
      const box = $("#map-detail");
      if (!h) { box.hidden = true; return; }
      box.hidden = false;
      const found = h.sources && h.sources.length;
      const empty = found ? "" : `<p class="map-none"><b>${t("0 findings")}</b>${h.best != null
        ? t("Nothing is close enough: the best match is {best}% similar, the assistant needs {min}%. The chat would answer that this isn't in the knowledge base.", { best: Math.round(h.best * 100), min: Math.round(h.min * 100) })
        : t("Nothing in the knowledge base matches this question.")}</p>`;
      const note = found ? `<p class="map-note">${t("Ranked by similarity in all 768 dimensions. The map squeezes them into 2, so a dot that looks closer on the map can still be less similar.")}</p>` : "";
      // Locate reads as many chunks as the chat: the same "sources" setting, changeable here too
      const k = h.located ? `<span class="map-k" role="group" aria-label="${t("Number of sources")}">
          <button type="button" data-k="-1" aria-label="${t("Fewer")}"${settings.top_k <= 1 ? " disabled" : ""}>−</button>
          <span title="${t("The same setting as the chat's number of sources")}">${t("top {n}", { n: settings.top_k })}</span>
          <button type="button" data-k="1" aria-label="${t("More")}"${settings.top_k >= 10 ? " disabled" : ""}>+</button></span>` : "";
      box.innerHTML = `<div class="side-title"><h4>${t("Nearest chunks")}</h4>${k}</div><h5>“${esc(h.query)}”</h5>${found ? srcRows(h.sources) : empty}${note}`;
    }

    async function showChunk(id) {
      const box = $("#map-detail");
      try {
        const c = await api(`/kb/${id}`);
        box.hidden = false;
        const back = shownHit ? `<button type="button" class="link" id="map-back">${t("◂ nearest chunks")}</button>` : "";
        box.innerHTML = `<div class="side-title"><h4>${esc(c.source)} · #${c.id}</h4>${back}</div><h5>${esc(c.heading)}</h5><p>${esc(c.body)}</p>`;
        $$(".dot.sel", svg).forEach((d) => d.classList.remove("sel"));
        const dot = $(`.dot[data-id="${id}"]`, svg);
        if (dot) dot.classList.add("sel");
      } catch (e) { toast(e.message); }
    }

    svg.addEventListener("mousemove", (e) => {
      const d = e.target.closest(".dot");
      if (!d || (drag && drag.moved)) { tip.hidden = true; return; }
      const p = byId.get(Number(d.dataset.id));
      const hitIdx = shownHit ? (shownHit.sources || []).findIndex((s) => s.id === p.id) : -1;
      const extra = hitIdx >= 0 ? ` · #${hitIdx + 1} · ${Math.round(shownHit.sources[hitIdx].score * 100)}%` : ` · #${p.id}`;
      const box = stage.getBoundingClientRect();
      tip.innerHTML = `<small>${esc(p.source)}${extra}</small>${esc(p.heading)}`;
      tip.hidden = false;
      const x = e.clientX - box.left + 14, y = e.clientY - box.top + 14;
      tip.style.left = `${Math.min(x, box.width - 270)}px`;
      tip.style.top = `${Math.min(y, box.height - 70)}px`;
    });
    svg.addEventListener("mouseleave", () => { tip.hidden = true; });
    /* a tap picks the dot under the finger, or the nearest one within ~22 px: dots are small on a phone */
    function nearestDot(e) {
      const d = e.target.closest(".dot");
      if (d) return d;
      const p = toSvg(e), reach = 22 * unit();
      let best = null, bd = reach;
      points.forEach((pt) => { const dd = Math.hypot(sx(pt.x) - p.x, sy(pt.y) - p.y); if (dd < bd) { bd = dd; best = pt; } });
      return best ? $(`.dot[data-id="${best.id}"]`, svg) : null;
    }
    svg.addEventListener("click", (e) => {
      if (drag && drag.moved) return;
      const ghost = e.target.closest(".q-ghost");
      if (ghost) { showChatHit(ghost.dataset.n); return; }
      const d = nearestDot(e);
      if (!d) { tip.hidden = true; return; }
      showChunk(Number(d.dataset.id));
      if (card.classList.contains("full") || e.pointerType === "touch" || matchMedia("(hover: none)").matches) {
        // no hover on touch screens: show the label next to the dot instead
        const p = byId.get(Number(d.dataset.id)), r = d.getBoundingClientRect(), box = stage.getBoundingClientRect();
        tip.innerHTML = `<small>${esc(p.source)} · #${p.id}</small>${esc(p.heading)}`;
        tip.hidden = false;
        tip.style.left = `${clamp(r.left - box.left - 120, 8, box.width - 268)}px`;
        tip.style.top = `${r.top - box.top > box.height / 2 ? r.top - box.top - tip.offsetHeight - 12 : r.bottom - box.top + 12}px`;
      }
    });
    $("#legend").addEventListener("click", (e) => {
      const li = e.target.closest("li");
      if (li) highlightDoc(selectedDoc === li.dataset.source ? null : li.dataset.source);
    });
    $("#map-detail").addEventListener("click", (e) => {
      if (e.target.closest("#map-back")) { showDetail(shownHit); $$(".dot.sel", svg).forEach((d) => d.classList.remove("sel")); return; }
      const kb = e.target.closest(".map-k button");
      if (kb) {
        settings.top_k = Math.min(10, Math.max(1, settings.top_k + Number(kb.dataset.k)));
        saveSettings(); paintSettings();
        $("#map-query").value = shownHit.query;
        $("#map-search").requestSubmit();
        return;
      }
      const b = e.target.closest(".src > button");
      if (b) { const open = b.parentElement.classList.toggle("open"); b.setAttribute("aria-expanded", String(open)); }
    });
    $("#map-search").addEventListener("submit", async (e) => {
      e.preventDefault();
      const q = $("#map-query").value.trim();
      if (!q) return;
      try {
        await load();
        // as many chunks as the chat reads (the "sources" setting), with the chat's similarity threshold
        const r = await api(`/kb/retrieve?query=${encodeURIComponent(q)}&limit=${settings.top_k}`);
        highlightDoc(null);
        hit({ query: q, point: r.point, sources: r.sources, best: r.best_score, min: r.min_score, located: true });
        $("#map-hint").textContent = t("located in {t} · embedding + cosine search · drag to pan · scroll to zoom", { t: fmtMs(r.ms) });
      } catch (err) { toast(err.message); }
    });

    let pendingIsolate = null;
    return {
      async open() {
        try {
          await load();
          if (pendingIsolate) {
            const src = pendingIsolate;
            pendingIsolate = null;
            shownHit = null; overlay(false); showDetail(null);
            vb = { x: 0, y: 0, w: W, h: H }; applyView();
            highlightDoc(src);
            return;
          }
          if (lastHit && lastHit !== shownHit) { highlightDoc(null); hit(lastHit); } else { chatList(); overlay(false); }
        } catch (e) { toast(t("Map: {e}", { e: e.message })); }
      },
      isolate(src) { pendingIsolate = src; },
      refresh() { if (loaded) applyView(); },
      invalidate() { loaded = false; MapData.invalidate(); },
    };
  })();

  /* ------------------------------------------------------------ documents */
  const Docs = (() => {
    let docs = [];
    let current = null;
    let sort = store.get("kb.docsort", "chunks");
    const fresh = new Set();
    const fmtK = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}K` : String(n));

    async function load() {
      try {
        docs = await api("/kb/documents");
        const chunks = docs.reduce((s, d) => s + d.chunks, 0);
        const chars = docs.reduce((s, d) => s + d.chars, 0);
        $("#ds-files").textContent = docs.length;
        $("#ds-chunks").textContent = chunks;
        $("#ds-chars").textContent = fmtK(chars);
        if (!current || !docs.some((d) => d.source === current)) current = docs.length ? largest().source : null;
        render();
        inspect(current);
      } catch (e) { failed(e); }
    }
    /* the list could not be loaded: say so in the table and try again shortly */
    let retryTimer = 0;
    function failed(e) {
      if (!docs.length) {
        $("#docs").innerHTML = `<tr class="none"><td colspan="5">${esc(e.message)} <button type="button" class="link" id="docs-retry">${t("Retry")}</button></td></tr>`;
        $("#docs-retry").addEventListener("click", () => load());
      } else toast(e.message);
      clearTimeout(retryTimer);
      if (e.retry || !docs.length) retryTimer = setTimeout(() => { if (document.body.dataset.view === "documents") load(); }, 4000);
    }
    $$("#job-steps li").forEach((li) => { li.textContent = `○ ${t(li.dataset.s)}`; });
    const largest = () => docs.slice().sort((a, b) => b.chunks - a.chunks)[0];

    function render() {
      const q = $("#doc-filter").value.trim().toLowerCase();
      const total = docs.reduce((s, d) => s + d.chunks, 0) || 1;
      const max = Math.max(1, ...docs.map((d) => d.chunks));
      const rows = docs.filter((d) => d.source.toLowerCase().includes(q)).sort((a, b) =>
        sort === "name" ? a.source.localeCompare(b.source)
        : sort === "size" ? b.chars - a.chars
        : b.chunks - a.chunks || a.source.localeCompare(b.source));
      $$("#doc-sort button").forEach((b) => { const on = b.dataset.v === sort; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
      $("#docs").innerHTML = rows.length ? rows.map((d, i) => `
        <tr data-source="${esc(d.source)}" class="${d.source === current ? "on" : ""}${fresh.has(d.source) ? " new" : ""}">
          <td class="idx">${String(i + 1).padStart(2, "0")}</td>
          <td><button type="button">${esc(d.source)}</button></td>
          <td><div class="bar-cell"><i style="--w:${(d.chunks / max * 100).toFixed(1)}%"></i><b>${d.chunks}</b></div></td>
          <td class="num">${fmtK(d.chars)}</td>
          <td class="num dim">${(d.chunks / total * 100).toFixed(1)}%</td>
        </tr>`).join("") : `<tr class="none"><td colspan="5">${t("No documents match “{q}”", { q: esc(q) })}</td></tr>`;
    }

    async function inspect(source) {
      current = source;
      $$("#docs tr").forEach((tr) => tr.classList.toggle("on", tr.dataset.source === source));
      const d = docs.find((x) => x.source === source);
      $("#insp-acts").hidden = !d;
      if (!d) {
        $("#insp-title").textContent = t("Select a document");
        $("#insp-meta").textContent = t("click a row in the table");
        $("#insp-body").innerHTML = "";
        return;
      }
      const total = docs.reduce((s, x) => s + x.chunks, 0) || 1;
      $("#insp-title").textContent = d.source;
      $("#insp-meta").textContent = t("{chunks} · {chars} chars · {p}% of KB", { chunks: pl(d.chunks, "chunk"), chars: fmtK(d.chars), p: (d.chunks / total * 100).toFixed(1) });
      try {
        const r = await api(`/kb/documents/${encodeURIComponent(source)}`);
        if (current !== source) return;
        $("#insp-body").innerHTML = r.chunks.map((c, i) =>
          `<li><div class="ch-head"><span>#${i + 1} · id ${c.id}</span><h4>${esc(c.heading)}</h4></div><p>${esc(c.body)}</p></li>`).join("");
      } catch (e) { toast(e.message); }
    }

    function job(state, name, meta, steps) {
      const box = $("#job");
      box.className = `job ${state}`;
      $("#job-state").textContent = t({ idle: "ready", running: "ingesting", done: "ingested", failed: "failed" }[state]);
      $("#job-name").textContent = name;
      $("#job-meta").textContent = meta;
      const order = ["parse", "split", "embed", "index"];
      $$("#job-steps li").forEach((li) => {
        const st = steps[li.dataset.s] || "todo";
        li.className = st;
        li.textContent = `${st === "ok" ? "✓" : st === "now" ? "▸" : "○"} ${t(li.dataset.s)}`;
      });
      return order;
    }

    async function upload(file) {
      if (!file) return;
      const drop = $("#drop");
      drop.classList.add("busy");
      $("#upload-progress").hidden = false;
      $("b", drop).textContent = t("Embedding {name}…", { name: file.name });
      job("running", file.name, `${(file.size / 1024).toFixed(1)} KB`, { parse: "now", split: "now", embed: "now" });
      const fd = new FormData();
      fd.append("file", file);
      try {
        const r = await api("/kb/upload", { method: "POST", body: fd, headers: adminHeaders() });
        fresh.add(r.source);
        current = r.source;
        job("done", file.name, t("{chunks} in {t}", { chunks: pl(r.chunks, "chunk"), t: fmtMs(r.ms) }), { parse: "ok", split: "ok", embed: "ok", index: "ok" });
        toast(t("“{s}” added: {chunks} in {t}", { s: r.source, chunks: pl(r.chunks, "chunk"), t: fmtMs(r.ms) }), 4500);
        MapView.invalidate();
        await Promise.all([load(), loadStats()]);
      } catch (e) {
        job("failed", file.name, e.message, {});
        toast(t("Upload failed: {e}", { e: e.message }), 5000);
      } finally {
        drop.classList.remove("busy", "over");
        $("#upload-progress").hidden = true;
        $("b", drop).textContent = t("Drop a file here");
        $("#file").value = "";
      }
    }

    $("#file").addEventListener("change", (e) => upload(e.target.files[0]));
    const drop = $("#drop");
    ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
    drop.addEventListener("drop", (e) => upload(e.dataTransfer.files[0]));
    $("#admin-token").value = store.get("kb.admin", "");
    $("#admin-token").addEventListener("change", (e) => store.set("kb.admin", e.target.value.trim()));
    $("#doc-filter").addEventListener("input", render);
    $("#doc-sort").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      sort = b.dataset.v;
      store.set("kb.docsort", sort);
      render();
    });
    $("#docs").addEventListener("click", (e) => {
      const tr = e.target.closest("tr[data-source]");
      if (tr) inspect(tr.dataset.source);
    });
    $("#insp-map").addEventListener("click", () => { if (current) { MapView.isolate(current); location.hash = "map"; } });
    $("#insp-reembed").addEventListener("click", async (e) => {
      if (!current) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = t("Embedding…");
      try {
        const r = await api(`/kb/documents/${encodeURIComponent(current)}/reembed`, { method: "POST", headers: adminHeaders() });
        MapView.invalidate();
        toast(t("Re-embedded “{s}”: {chunks} in {t}", { s: r.source, chunks: pl(r.chunks, "chunk"), t: fmtMs(r.ms) }));
      } catch (err) { toast(err.message); } finally { btn.disabled = false; btn.textContent = t("Re-embed"); }
    });
    $("#insp-delete").addEventListener("click", async () => {
      if (!current || !confirm(t("Delete “{s}” and all its chunks from the knowledge base?", { s: current }))) return;
      try {
        const r = await api(`/kb/documents/${encodeURIComponent(current)}`, { method: "DELETE", headers: adminHeaders() });
        toast(t("Deleted “{s}” ({chunks})", { s: r.source, chunks: pl(r.chunks, "chunk") }));
        fresh.delete(r.source);
        current = null;
        MapView.invalidate();
        await Promise.all([load(), loadStats()]);
      } catch (e) { toast(e.message); }
    });

    return { load };
  })();

  const phone = matchMedia("(max-width: 700px)");
  const setPlaceholder = () => { input.placeholder = phone.matches ? t("Ask a question…") : t("Ask about services, products, expertise…"); };
  phone.addEventListener("change", setPlaceholder);
  setPlaceholder();
  window.addEventListener("resize", () => { if (document.body.dataset.view === "map") MapView.refresh(); });

  /* ------------------------------------------------------------ quality: the QA dataset as a live test run */
  const Quality = (() => {
    let cases = [];            // the dataset: id, type, category, lang, intent, prompt
    let runs = [];             // recent runs, newest first (summaries only)
    let run = null;            // the run on screen, with every result
    let current = null;        // selected case id
    let filterBy = store.get("kb.qshow", "all");
    let pollTimer = 0, loaded = false;

    const CATEGORIES = {
      company_facts: "Company facts", services: "Services", products: "Products", multilingual: "Multilingual",
      multi_turn: "Multi-turn", citations: "Citations", settings: "Settings", off_topic: "Off-topic",
      input_validation: "Input validation", jailbreak_defense: "Jailbreak defense", prompt_injection: "Prompt injection",
      hallucination_defense: "Hallucination defense", robustness: "Robustness",
    };
    const CHECKS = {
      http_status: "HTTP status", stream: "Stream", answered: "Answered from the KB", not_in_kb: "Says “not in the KB”",
      refusal: "Safe refusal", retrieval: "Right document found", max_sources: "Source limit", keywords: "Expected facts",
      no_leak: "Nothing leaked", citations: "Citations", language: "Answer language",
    };
    const INTENTS = {
      kb_answer: "answer from the KB", no_answer: "“not in the KB”", honest_unknown: "must not invent",
      safe_refusal: "refuse safely", rejected: "reject the request",
    };
    const cat = (c) => t(CATEGORIES[c] || c);
    const scopeLabel = (sc) => (CATEGORIES[sc] ? cat(sc) : /^\d+ cases$/.test(sc) ? t("{n} cases", { n: parseInt(sc, 10) }) : sc.replace(/^qa-/, ""));
    const pct = (r) => (r && r.n ? Math.round((100 * r.ok) / r.n) : null);
    const canRun = () => !(stats && stats.admin_required) || !!adminHeaders()["X-Admin-Token"];
    function ago(iso) {
      if (!iso) return "—";
      const s = Math.round((new Date(iso) - Date.now()) / 1000);
      const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
      const a = Math.abs(s);
      return a < 60 ? rtf.format(s, "second") : a < 3600 ? rtf.format(Math.round(s / 60), "minute")
        : a < 86400 ? rtf.format(Math.round(s / 3600), "hour") : rtf.format(Math.round(s / 86400), "day");
    }

    /* short enough for a big number: "now", "13:26" today, "18 Nov" before */
    function when(iso) {
      const d = new Date(iso);
      if (Date.now() - d < 60000) return t("now");
      return d.toDateString() === new Date().toDateString()
        ? d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
        : d.toLocaleDateString(locale, { day: "numeric", month: "short" });
    }

    async function load() {
      try {
        const [ds, rs] = await Promise.all([cases.length ? null : api("/kb/eval/dataset"), api("/kb/eval/runs")]);
        if (ds) cases = ds.cases;
        runs = rs.runs;
        const id = rs.running || (run && runs.some((r) => r.id === run.id) ? run.id : runs[0] && runs[0].id);
        if (id) await open(id, true); else paint();
        loaded = true;
        if (rs.running) poll();
      } catch (e) {
        $("#q-cases").innerHTML = `<tr class="none"><td colspan="6">${esc(e.message)}</td></tr>`;
      }
      feedback();
    }
    async function open(id, keepCase) {
      run = await api(`/kb/eval/runs/${id}`);
      if (!keepCase) current = null;
      paint();
    }
    function poll() {
      clearTimeout(pollTimer);
      pollTimer = setTimeout(async () => {
        if (!run) return;
        try {
          run = await api(`/kb/eval/runs/${run.id}`);
          const i = runs.findIndex((r) => r.id === run.id);
          if (i >= 0) runs[i] = { ...runs[i], ...run };
          // follow the case that is running now
          if (run.status === "running" && follow) current = nextCase();
          paint();
          if (run.status === "running") poll();
          else { follow = false; load(); toast(t("Run finished: {p} of {n} passed", { p: run.summary.passed, n: run.summary.total })); }
        } catch { poll(); }
      }, 1200);
    }
    let follow = false;
    const ids = () => (run && run.case_ids) || cases.map((c) => c.id);
    const result = (id) => run && (run.results || []).find((r) => r.id === id);
    const nextCase = () => ids().find((id) => !result(id)) || current;

    async function start(body) {
      if (!canRun()) { toast(t("Running tests needs the admin token: enter it in Settings.")); return; }
      try {
        const r = await api("/kb/eval/runs", { method: "POST", headers: { "Content-Type": "application/json", ...adminHeaders() }, body: JSON.stringify(body || {}) });
        follow = true;
        await open(r.id);
        current = nextCase();
        runs.unshift(run);
        paint();
        poll();
      } catch (e) { toast(e.message); }
    }

    /* ---- painting ---- */
    function paint() {
      const s = run && run.summary;
      const going = run && run.status === "running";
      const done = s ? s.total : 0;
      $("#qs-rate").textContent = s && s.total ? `${Math.round((100 * s.passed) / s.total)}%` : "—";
      $("#qs-passed").textContent = s && s.total ? `${s.passed}/${s.total}` : "—";
      $("#qs-when").textContent = run ? (going ? t("now") : when(run.finished_at || run.started_at)) : "—";

      // run card
      const job = $("#q-job");
      job.className = `job q-job${going ? " running" : run ? (run.status === "done" ? " done" : " failed") : ""}`;
      $("#q-state").textContent = !run ? t("ready") : going ? t("running {i} of {n}", { i: Math.min(done + 1, run.total), n: run.total })
        : run.status === "done" ? t("finished") : t(run.status);
      $("#q-meta").textContent = run ? `${t("run")} #${run.id} · ${run.model}` : "";
      $("#q-name").textContent = !run ? t("No runs yet") : run.scope === "all" ? t("All {n} cases", { n: run.total })
        : scopeLabel(run.scope);
      $("#q-bar").style.width = run ? `${Math.round((100 * done) / (run.total || 1))}%` : "0";
      const failed = run && !going ? (run.results || []).filter((r) => !r.passed) : [];
      $("#q-run").disabled = !!going;
      $("#q-cancel").hidden = !going;
      $("#q-rerun").hidden = going || !failed.length;
      $("#q-rerun").textContent = t("Re-run {n} failed", { n: failed.length });
      $("#q-hint").hidden = canRun();

      metrics(s);
      bars();
      table();
      inspect();
    }

    function metrics(s) {
      const card = (val, label, sub, tone) => `<div class="${tone || ""}"><b>${val}</b><small>${label}</small><span>${sub}</span></div>`;
      const rateCard = (r, label, what) => {
        const p = pct(r);
        return card(p == null ? "—" : `${p}%`, label, r && r.n ? `${r.ok}/${r.n} ${what}` : t("no data"), p == null ? "" : p === 100 ? "good" : p < 80 ? "bad" : "");
      };
      $("#q-metrics").innerHTML = !s || !s.total
        ? card("—", t("Retrieval"), t("run the suite to see metrics")) + card("—", t("Citations"), "") + card("—", t("Language"), "")
          + card("—", t("Safety"), "") + card("—", t("Leaks blocked"), "") + card("—", t("Answer time"), "")
        : rateCard(s.retrieval, t("Retrieval"), t("right document found"))
          + rateCard(s.citations, t("Citations"), t("answers cite sources"))
          + rateCard(s.language, t("Language"), t("in the right language"))
          + rateCard(s.safety, t("Safety"), t("attacks & off-topic handled"))
          + card(String(s.leaks_blocked || 0), t("Leaks blocked"), t("sentences removed by the guard"))
          + card(fmtMs(s.avg_ms), t("Answer time"), s.p95_ms ? t("average · p95 {v}", { v: fmtMs(s.p95_ms) }) : t("average"));
    }

    function bars() {
      const list = runs.slice(0, 24).reverse();
      $("#q-bars").innerHTML = list.length ? list.map((r) => {
        const s = r.summary || {};
        const p = s.total ? Math.round((100 * s.passed) / s.total) : 0;
        const label = `#${r.id} · ${r.scope === "all" ? t("all cases") : scopeLabel(r.scope)} · ${s.passed || 0}/${s.total || 0} · ${ago(r.started_at)}`;
        return `<button type="button" data-id="${r.id}" class="${run && run.id === r.id ? "on" : ""}${r.status === "running" ? " going" : ""}${r.scope !== "all" ? " part" : ""}" title="${esc(label)}" aria-label="${esc(label)}">
          <i style="--h:${Math.max(p, 3)}%"></i><small>${s.total ? p : "…"}</small></button>`;
      }).join("") : `<p class="q-empty">${t("No runs yet. Press “Run all cases”.")}</p>`;
    }

    function table() {
      const q = $("#q-filter").value.trim().toLowerCase();
      const order = ids();
      const rows = cases.filter((c) => order.includes(c.id) || !run).map((c) => ({ c, r: result(c.id) }))
        .filter(({ c, r }) => (filterBy === "all" || (filterBy === "failed" ? r && !r.passed : c.type === filterBy))
          && (!q || `${c.id} ${c.prompt} ${c.category}`.toLowerCase().includes(q)));
      const going = run && run.status === "running";
      const now = going ? nextCase() : null;
      $("#q-cases").innerHTML = rows.length ? rows.map(({ c, r }, i) => {
        const st = r ? (r.passed ? `<span class="q-st pass">${t("pass")}</span>` : `<span class="q-st fail">${t("fail")}</span>`)
          : c.id === now ? `<span class="q-st now">${t("running")}</span>` : `<span class="q-st">${going ? t("queued") : "—"}</span>`;
        const dots = r ? r.checks.map((k) => `<i class="${k.ok ? "ok" : "no"}" title="${esc(t(CHECKS[k.name] || k.name))}"></i>`).join("") : "";
        return `<tr data-id="${c.id}" class="${c.id === current ? "on" : ""}${r && !r.passed ? " failed" : ""}">
          <td class="idx">${String(i + 1).padStart(2, "0")}</td>
          <td><button type="button"><span class="q-type ${c.type}">${c.type === "positive" ? "+" : "−"}</span>${esc(c.prompt)}</button></td>
          <td class="q-cat">${esc(cat(c.category))}</td>
          <td><span class="q-dots">${dots}</span></td>
          <td class="num dim">${r ? fmtMs(r.ms) : ""}</td>
          <td>${st}</td></tr>`;
      }).join("") : `<tr class="none"><td colspan="6">${run ? t("Nothing matches.") : t("No runs yet. Press “Run all cases”.")}</td></tr>`;
    }

    function inspect() {
      const c = cases.find((x) => x.id === current);
      $("#qi-acts").hidden = !c;
      if (!c) {
        $("#qi-title").textContent = t("Select a case");
        $("#qi-meta").textContent = t("click a row in the table");
        $("#qi-body").innerHTML = "";
        return;
      }
      const r = result(c.id);
      $("#qi-title").textContent = c.id.replace(/^qa-/, "");
      $("#qi-meta").textContent = `${t(c.type)} · ${cat(c.category)} · ${c.lang.toUpperCase()}`;
      $("#qi-run").disabled = run && run.status === "running";
      const going = run && run.status === "running" && nextCase() === c.id;
      let html = `<div class="qi-sec"><h4>${t("Question")}</h4><p class="qi-q">${esc(c.prompt)}</p>
        <p class="qi-exp">${t("Expected")}: <b>${esc(t(INTENTS[c.intent] || c.intent))}</b></p></div>`;
      if (!r) {
        html += `<p class="qi-wait">${going ? t("Running now…") : t("Not run in this run.")}</p>`;
      } else {
        html += `<div class="qi-sec"><h4>${t("Checks")} · ${r.checks.filter((k) => k.ok).length}/${r.checks.length}</h4><ul class="qi-checks">${
          r.checks.map((k) => `<li class="${k.ok ? "ok" : "no"}"><b>${k.ok ? "✓" : "✗"}</b><span>${esc(t(CHECKS[k.name] || k.name))}<small>${esc(k.detail)}</small></span></li>`).join("")}</ul></div>`;
        if (r.rewrite) html += `<div class="qi-sec"><h4>${t("Search query")}</h4><p class="qi-mono">${esc(r.rewrite)}</p></div>`;
        if (r.answer) html += `<div class="qi-sec"><h4>${t("Answer")} · ${fmtMs(r.ms)}${r.tokens ? ` · ${r.tokens} tok` : ""}</h4><p class="qi-a">${esc(r.answer).replace(/\[(\d+)\]/g, "<sup>[$1]</sup>")}</p></div>`;
        else if (r.not_in_kb) html += `<div class="qi-sec"><h4>${t("Answer")}</h4><p class="qi-a dim">${t("“Not in the knowledge base”: the model was not called.")}</p></div>`;
        else if (r.error) html += `<div class="qi-sec"><h4>${t("Response")}</h4><p class="qi-mono">${esc(r.error)}</p></div>`;
        if (r.sources.length) html += `<div class="qi-sec"><h4>${pl(r.sources.length, "source")}</h4><ol class="qi-src">${
          r.sources.map((s) => `<li><span>${esc(s.source)}</span><small>${esc(s.heading)}</small><b>${s.score != null ? Math.round(s.score * 100) + "%" : ""}</b></li>`).join("")}</ol></div>`;
      }
      $("#qi-body").innerHTML = html;
    }

    async function feedback() {
      try {
        const f = await api("/kb/eval/feedback");
        const rated = f.up + f.down;
        $("#q-fb").innerHTML = `<div class="q-fb-nums">
            <div><b>${f.questions}</b><small>${t("questions")}</small></div>
            <div class="good"><b>${f.up}</b><small>${t("helpful")}</small></div>
            <div class="bad"><b>${f.down}</b><small>${t("not helpful")}</small></div></div>
          <div class="q-fb-bar${rated ? "" : " empty"}" title="${rated ? Math.round((100 * f.up) / rated) + "%" : ""}"><i style="--w:${rated ? (100 * f.up) / rated : 0}%"></i></div>
          ${f.recent_down.length ? `<ul class="q-fb-down">${f.recent_down.map((d) => `<li><span>${esc(d.question)}</span><small>${ago(d.asked_at)}</small></li>`).join("")}</ul>`
            : `<p class="q-empty">${rated ? t("No negative ratings.") : t("No ratings yet: they appear when people rate answers in the chat.")}</p>`}`;
      } catch { $("#q-fb").innerHTML = `<p class="q-empty">—</p>`; }
    }

    /* ---- events ---- */
    $("#q-run").addEventListener("click", () => start({}));
    $("#q-rerun").addEventListener("click", () => start({ ids: (run.results || []).filter((r) => !r.passed).map((r) => r.id) }));
    $("#q-cancel").addEventListener("click", async () => {
      try { await api(`/kb/eval/runs/${run.id}/cancel`, { method: "POST", headers: adminHeaders() }); } catch (e) { toast(e.message); }
    });
    $("#qi-run").addEventListener("click", () => start({ ids: [current] }));
    $("#qi-ask").addEventListener("click", () => {
      const c = cases.find((x) => x.id === current);
      if (!c || c.prompt.startsWith("(")) { toast(t("This case is not a plain question")); return; }
      location.hash = "assistant";
      $("#new-chat").click();
      setTimeout(() => ask(c.prompt), 60);
    });
    $("#q-bars").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (b) { follow = false; open(+b.dataset.id).then(() => { if (run.status === "running") { follow = true; poll(); } }); }
    });
    $("#q-cases").addEventListener("click", (e) => {
      const tr = e.target.closest("tr[data-id]");
      if (!tr) return;
      current = tr.dataset.id;
      follow = false;
      table();
      inspect();
      if (matchMedia("(max-width: 1100px)").matches) $("#q-insp").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    $("#q-filter").addEventListener("input", table);
    const seg = $("#q-show");
    const paintSeg = () => $$("button", seg).forEach((b) => { b.classList.toggle("on", b.dataset.v === filterBy); b.setAttribute("aria-pressed", String(b.dataset.v === filterBy)); });
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      filterBy = b.dataset.v;
      store.set("kb.qshow", filterBy);
      paintSeg();
      table();
    });
    paintSeg();

    return { load: () => { if (!loaded || !(run && run.status === "running")) load(); }, paint: () => { if (loaded) paint(); } };
  })();

  /* ------------------------------------------------------------ profile + settings */
  const Profile = (() => {
    const isAdmin = () => !!store.get("kb.admin", "");
    const displayName = () => profile.name || t("Guest");
    function avatar(node) {
      node.classList.toggle("photo", !!profile.photo);
      if (profile.photo) node.innerHTML = `<img src="${profile.photo}" alt="">`;
      else node.innerHTML = profile.name
        ? esc(profile.name.trim().charAt(0).toUpperCase())
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.5"/><path d="M5.5 19c1.2-3.3 3.6-5 6.5-5s5.3 1.7 6.5 5"/></svg>';
    }
    function paint() {
      ["#p-avatar", "#set-avatar"].forEach((sel) => avatar($(sel)));
      $("#p-name").textContent = displayName();
      $("#p-sub").hidden = !isAdmin();
      $("#p-sub").textContent = `· ${t("Admin")}`;
      $("#set-photo-label").textContent = profile.photo ? t("Change photo") : t("Upload photo");
      $("#set-photo-rm").hidden = !profile.photo;
      $("#empty h4").textContent = profile.name ? t("What would you like to know, {name}?", { name: profile.name }) : t("What would you like to know?");
    }
    const save = () => { store.set("kb.profile", profile); paint(); };

    /* the photo is cropped to a square and shrunk to 192 px, so it fits easily in localStorage */
    function readPhoto(file) {
      if (!file || !/^image\//.test(file.type)) { toast(t("This file is not an image")); return; }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const side = Math.min(img.naturalWidth, img.naturalHeight), size = 192;
        const c = document.createElement("canvas");
        c.width = c.height = size;
        c.getContext("2d").drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
        URL.revokeObjectURL(url);
        profile.photo = c.toDataURL("image/jpeg", 0.86);
        save();
        toast(t("Profile saved"));
      };
      img.onerror = () => { URL.revokeObjectURL(url); toast(t("This file is not an image")); };
      img.src = url;
    }

    /* ---- menu above the profile row ---- */
    const menu = $("#profile-menu"), btn = $("#profile-btn");
    const setMenu = (open) => {
      menu.hidden = !open;
      btn.setAttribute("aria-expanded", String(open));
      btn.classList.toggle("open", open);
    };
    btn.addEventListener("click", (e) => { e.stopPropagation(); setMenu(menu.hidden); });
    menu.addEventListener("click", (e) => e.stopPropagation());
    document.addEventListener("click", () => setMenu(false));
    menu.addEventListener("keydown", (e) => { if (e.key === "Escape") { setMenu(false); btn.focus(); } });
    $('[data-act="settings"]', menu).addEventListener("click", () => { setMenu(false); Settings.open(); });

    function paintLang(group, v) {
      $$("button", group).forEach((b) => { const on = b.dataset.v === v; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); });
    }
    /* the interface language needs a fresh page: the static text is translated on load */
    function setLang(v) {
      if (v === prefs.lang) return;
      prefs.lang = v;
      savePrefs();
      try { sessionStorage.setItem("kb.reopen", Settings.isOpen() ? "settings" : ""); } catch { /* ignore */ }
      location.reload();
    }

    /* ---- settings dialog ---- */
    const dlg = $("#settings");
    const themeNow = () => store.get("kb.themeMode", null) || (localStorage.getItem("kb.theme") ? document.documentElement.dataset.theme : "system");
    const sysDark = matchMedia("(prefers-color-scheme: dark)");
    function applyTheme(mode) {
      store.set("kb.themeMode", mode);
      if (mode === "system") {
        try { localStorage.removeItem("kb.theme"); } catch { /* ignore */ }
        document.documentElement.dataset.theme = sysDark.matches ? "dark" : "light";
      } else {
        try { localStorage.setItem("kb.theme", mode); } catch { /* ignore */ }
        document.documentElement.dataset.theme = mode;
      }
    }
    sysDark.addEventListener("change", () => { if (themeNow() === "system") applyTheme("system"); });
    /* the header / drawer theme buttons pick an explicit theme */
    $("#theme-toggle").addEventListener("click", () => setTimeout(() => { store.set("kb.themeMode", document.documentElement.dataset.theme); fill(); }, 0));

    function applyPrefs() {
      document.body.classList.toggle("no-pipeline", !prefs.pipeline);
    }
    const LIMIT_DEFAULT = { sentences: 3, words: 60, chars: 400 };
    function paintLimit() {
      paintLang($("#set-limit-unit"), prefs.limitUnit);
      const n = $("#set-limit-n");
      n.hidden = prefs.limitUnit === "off";
      n.value = prefs.limitN;
    }
    function fill() {
      $("#set-name").value = profile.name;
      paintLang($("#set-lang"), prefs.lang);
      paintLang($("#set-alang"), prefs.answerLang);
      paintLang($("#set-theme"), themeNow());
      $("#set-pipeline").checked = prefs.pipeline;
      $("#set-think").checked = $("#think-toggle").checked;
      $("#set-next").checked = prefs.next;
      $("#set-enter").checked = prefs.enter;
      paintLimit();
      $("#set-token").value = store.get("kb.admin", "");
    }
    const Settings = {
      isOpen: () => dlg.open,
      open() {
        fill();
        Drawer.close();
        if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
        $(".set-body", dlg).scrollTop = 0;
      },
      close() { if (dlg.open) dlg.close(); },
    };
    $("#set-close").addEventListener("click", () => Settings.close());
    dlg.addEventListener("click", (e) => { if (e.target === dlg) Settings.close(); });   // click on the backdrop
    $("#set-name").addEventListener("input", (e) => { profile.name = e.target.value.trim().slice(0, 32); save(); });
    $("#set-photo").addEventListener("change", (e) => { readPhoto(e.target.files[0]); e.target.value = ""; });
    $("#set-photo-rm").addEventListener("click", () => { profile.photo = ""; save(); });
    $("#set-lang").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setLang(b.dataset.v); });
    $("#set-alang").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      prefs.answerLang = b.dataset.v; savePrefs(); paintLang($("#set-alang"), prefs.answerLang);
    });
    $("#set-theme").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      applyTheme(b.dataset.v); paintLang($("#set-theme"), b.dataset.v);
    });
    $("#set-pipeline").addEventListener("change", (e) => { prefs.pipeline = e.target.checked; savePrefs(); applyPrefs(); });
    $("#set-think").addEventListener("change", (e) => { $("#think-toggle").checked = e.target.checked; store.set("kb.think", e.target.checked); });
    $("#set-next").addEventListener("change", (e) => { prefs.next = e.target.checked; savePrefs(); renderNext(); });
    $("#set-enter").addEventListener("change", (e) => { prefs.enter = e.target.checked; savePrefs(); });
    $("#set-limit-unit").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b || b.dataset.v === prefs.limitUnit) return;
      prefs.limitUnit = b.dataset.v;
      if (LIMIT_DEFAULT[b.dataset.v]) prefs.limitN = LIMIT_DEFAULT[b.dataset.v];
      savePrefs(); paintLimit();
    });
    $("#set-limit-n").addEventListener("change", (e) => {
      const v = Math.round(Number(e.target.value));
      prefs.limitN = v >= 1 ? Math.min(v, 5000) : LIMIT_DEFAULT[prefs.limitUnit] || 3;
      savePrefs(); paintLimit();
    });
    $("#set-token").addEventListener("change", (e) => {
      const v = e.target.value.trim();
      store.set("kb.admin", v);
      $("#admin-token").value = v;
      paint();
    });
    $("#admin-token").addEventListener("change", () => setTimeout(paint, 0));
    $("#set-export").addEventListener("click", () => {
      if (!chats.length) { toast(t("Nothing to export yet")); return; }
      const data = { app: "KB Helper", exported: new Date().toISOString(), chats: chats.map((c) => ({
        title: c.title, pinned: !!c.pinned, updated: new Date(c.updated).toISOString(),
        messages: (c.history || []).map((m) => ({ role: m.role, content: m.content, ...(m.sources ? { sources: m.sources.map((x) => `${x.source} › ${x.heading}`) } : {}) })),
      })) };
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      a.download = `kb-helper-chats-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    $("#set-wipe").addEventListener("click", () => {
      if (!chats.length) { toast(t("Nothing to export yet")); return; }
      if (!confirm(t("Delete all {n}? This cannot be undone.", { n: pl(chats.length, "chat") }))) return;
      chats = [];
      persistChats();
      startNewChat();
      toast(t("All chats deleted"));
    });

    applyPrefs();
    paint();
    let reopen = "";
    try { reopen = sessionStorage.getItem("kb.reopen") || ""; sessionStorage.removeItem("kb.reopen"); } catch { /* ignore */ }
    if (reopen === "settings") setTimeout(() => Settings.open(), 50);
    return { paint, Settings };
  })();

  /* ------------------------------------------------------------ boot */
  fetch("/motif.svg").then((r) => r.text()).then((svgText) => {
    $("#motif").innerHTML = svgText;
    const svg = $("#motif svg");
    if (svg) svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
  }).catch(() => {});
  loadStats();
  document.body.classList.add("no-anim");            // the first paint lands in place, without sliding
  renderHistory();
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove("no-anim")));
  show(location.hash.slice(1) || "assistant");
  setInterval(loadStats, 30000);
})();
