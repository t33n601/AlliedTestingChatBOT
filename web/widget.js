/* KB Helper chat widget: one <script> tag puts a chat launcher in the bottom-right corner of any website.
 *
 *   <script src="https://YOUR-KB-HELPER/static/widget.js" data-title="Allied Testing" defer></script>
 *
 * Options (data-* attributes on the script tag):
 *   data-title   name in the header and the teaser    (default "KB Helper")
 *   data-icon    avatar picture, shown in a rhombus      (default: the KB Helper hammer, /static/assets/hammer-128.webp)
 *   data-server  KB Helper address                     (default: where widget.js was loaded from)
 *   data-teaser  "false" to hide the greeting bubble next to the launcher
 *   data-open    "true" to open the chat on page load
 *   data-lang    en / ru / ro: interface language (default: the visitor's browser language)
 * Design: pen.dev file "KB Helper · chat widget" (components, motion spec). Everything lives in a shadow root,
 * so the host page's CSS cannot break the widget and the widget cannot break the page.
 */
(function () {
  "use strict";
  if (window.__kbWidget) return;
  window.__kbWidget = true;

  const me = document.currentScript || [...document.scripts].find((s) => /widget\.js/.test(s.src));
  const opt = (k, d) => (me && me.dataset[k]) || d;
  const SERVER = opt("server", me ? new URL(me.src, location.href).origin : location.origin).replace(/\/$/, "");
  const TITLE = opt("title", "KB Helper");
  const ICON = opt("icon", SERVER + "/static/assets/hammer-128.webp");
  const AV = (cls) => `<span class="kb-av ${cls}" aria-hidden="true"><span class="shape"><img src="${esc(ICON)}" alt="" draggable="false"></span></span>`;
  const lang = ["en", "ru", "ro"].includes(opt("lang", "")) ? opt("lang", "") :
    /^(ru|uk|be)/i.test(navigator.language || "") ? "ru" : /^(ro|mo)/i.test(navigator.language || "") ? "ro" : "en";
  const T = {
    en: { hi: "Hi! Ask me about the company, its services, products, people or offices.",
          teaser: "Questions about QA for financial apps? Ask me — I answer from our knowledge base.",
          ph: "Your question…", err: "Couldn't get an answer. Please try again.", src: "SOURCES", today: "TODAY",
          status: "Online · knowledge base", open: "Open chat", close: "Close chat", reset: "New chat",
          min: "Minimize", dismiss: "Dismiss", send: "Send", powered: "Powered by KB Helper · answers from our knowledge base",
          quick: [["briefcase", "Services", "What services do you offer?"], ["package", "Products", "List all your products"],
                   ["users", "People", "Who is the Managing Director?"], ["pin", "Offices", "Where are your offices?"],
                   ["sparkles", "Careers", "What training do new employees get?"]] },
    ru: { hi: "Здравствуйте! Спросите меня о компании, её услугах, продуктах, людях или офисах.",
          teaser: "Вопросы о тестировании финансовых приложений? Спросите — я отвечаю по базе знаний.",
          ph: "Ваш вопрос…", err: "Не удалось получить ответ. Попробуйте ещё раз.", src: "ИСТОЧНИКИ", today: "СЕГОДНЯ",
          status: "Онлайн · база знаний", open: "Открыть чат", close: "Закрыть чат", reset: "Новый чат",
          min: "Свернуть", dismiss: "Скрыть", send: "Отправить", powered: "KB Helper · ответы по базе знаний",
          quick: [["briefcase", "Услуги", "Какие услуги вы предлагаете?"], ["package", "Продукты", "Какие у вас продукты?"],
                  ["users", "Люди", "Кто управляющий директор?"], ["pin", "Офисы", "Где находятся офисы компании?"],
                  ["sparkles", "Карьера", "Какое обучение проходят новые сотрудники?"]] },
    ro: { hi: "Bună! Întrebați-mă despre companie, servicii, produse, oameni sau birouri.",
          teaser: "Întrebări despre testarea aplicațiilor financiare? Întrebați-mă — răspund din baza de cunoștințe.",
          ph: "Întrebarea dvs…", err: "Nu am primit un răspuns. Încercați din nou.", src: "SURSE", today: "AZI",
          status: "Online · baza de cunoștințe", open: "Deschide chatul", close: "Închide chatul", reset: "Chat nou",
          min: "Minimizează", dismiss: "Ascunde", send: "Trimite", powered: "KB Helper · răspunsuri din baza de cunoștințe",
          quick: [["briefcase", "Servicii", "Ce servicii oferiți?"], ["package", "Produse", "Ce produse aveți?"],
                  ["users", "Oameni", "Cine este directorul general?"], ["pin", "Birouri", "Unde sunt birourile companiei?"],
                  ["sparkles", "Cariere", "Ce instruire primesc angajații noi?"]] },
  }[lang];

  /* lucide icons, inline so the widget needs nothing else */
  const P = {
    chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/><path d="M8 12h.01M12 12h.01M16 12h.01"/>',
    down: '<path d="m6 9 6 6 6-6"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', minus: '<path d="M5 12h14"/>',
    reset: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    up: '<path d="m5 12 7-7 7 7M12 19V5"/>',
    doc: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M10 9H8M16 13H8M16 17H8"/>',
    briefcase: '<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/>',
    package: '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12M3.3 7l8.7 5 8.7-5"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    pin: '<path d="M20 10c0 4.99-5.54 10.19-7.4 11.8a1 1 0 0 1-1.2 0C9.54 20.19 4 14.99 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
    sparkles: '<path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.13-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.13a.5.5 0 0 1 .96 0L14.06 8.5A2 2 0 0 0 15.5 9.94l6.13 1.58a.5.5 0 0 1 0 .96L15.5 14.06a2 2 0 0 0-1.44 1.44l-1.58 6.13a.5.5 0 0 1-.96 0z"/>',
  };
  const icon = (n, s = 16, w = 2) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${P[n]}</svg>`;
  const star = '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.2 6.6L21 11l-6.8 2.4L12 20l-2.2-6.6L3 11l6.8-2.4z"/></svg>';

  const KEY = "kbWidget:" + SERVER;
  const store = { get(k, d) { try { const v = sessionStorage.getItem(KEY + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
                  set(k, v) { try { sessionStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };
  let history = store.get(":h", []);          // [{role, content, sources?}]
  let busy = false;
  const sessionId = "w-" + Math.random().toString(36).slice(2, 10);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* the fonts of the design: Titillium Web for text, Teko for titles (shadow roots cannot load fonts themselves) */
  if (!document.querySelector('link[data-kb-fonts]')) {
    const l = document.createElement("link");
    l.rel = "stylesheet"; l.dataset.kbFonts = "";
    l.href = "https://fonts.googleapis.com/css2?family=Teko:wght@500;600;700&family=Titillium+Web:wght@400;600;700&display=swap";
    document.head.appendChild(l);
  }

  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
<style>
  :host { all: initial; }
  .kb { --accent:#9C4434; --accent-hi:#C25A40; --accent-lo:#8A3527; --accent-deep:#6E2C20; --brand-dark:#48433E;
        --surface:#FFFFFF; --chat-bg:#F6F2EE; --line:#E8E1DA; --ink:#231F1C; --muted:#7A716A; --faint:#A39A92; --online:#4CC38A;
        --spring:cubic-bezier(.2,.9,.3,1.15); --standard:cubic-bezier(.4,0,.2,1);
        --font:"Titillium Web",system-ui,-apple-system,"Segoe UI",sans-serif; --display:"Teko","Titillium Web",sans-serif;
        position:fixed; right:24px; bottom:20px; z-index:2147483000; font-family:var(--font); color:var(--ink); }
  * { box-sizing:border-box; }
  button { font:inherit; }

  .kb-launcher { position:relative; width:60px; height:60px; border-radius:50%; border:0; cursor:pointer; color:#fff;
    background:linear-gradient(135deg,var(--accent-hi),var(--accent-lo)); display:grid; place-items:center;
    box-shadow:inset 0 0 0 1px rgba(255,255,255,.2),0 10px 28px rgba(156,68,52,.4),0 2px 6px rgba(0,0,0,.15);
    transition:transform .25s var(--spring),box-shadow .25s var(--standard),opacity .2s; }
  .kb-launcher:hover { transform:translateY(-2px) scale(1.06); box-shadow:inset 0 0 0 1px rgba(255,255,255,.25),0 16px 36px rgba(156,68,52,.5),0 2px 6px rgba(0,0,0,.15); }
  .kb-launcher:active { transform:scale(.94); }
  .kb-launcher:focus-visible { outline:3px solid rgba(156,68,52,.35); outline-offset:4px; }
  .kb-launcher::before,.kb-launcher::after { content:""; position:absolute; inset:0; border-radius:50%; border:1.5px solid var(--accent);
    pointer-events:none; animation:kb-pulse 2.4s var(--standard) infinite; }
  .kb-launcher::after { animation-delay:1.2s; }
  .kb.is-open .kb-launcher::before,.kb.is-open .kb-launcher::after { animation:none; opacity:0; }
  @keyframes kb-pulse { 0% { transform:scale(1); opacity:.55; } 100% { transform:scale(1.65); opacity:0; } }
  .ic { position:absolute; display:grid; place-items:center; transition:transform .42s var(--spring),opacity .2s var(--standard); }
  .ic-close { transform:rotate(-90deg) scale(.6); opacity:0; }
  .kb.is-open .ic-chat { transform:rotate(90deg) scale(.6); opacity:0; }
  .kb.is-open .ic-close { transform:none; opacity:1; }
  .kb-badge { position:absolute; z-index:2; top:-4px; right:-4px; min-width:20px; height:20px; border-radius:10px; background:#fff; color:var(--accent);
    font:700 11px/20px var(--font); text-align:center; box-shadow:0 2px 6px rgba(0,0,0,.15); animation:kb-pop .5s var(--spring) 2.2s both; }
  .kb.is-open .kb-badge,.kb.seen .kb-badge { display:none; }

  .kb-teaser { position:absolute; right:0; bottom:76px; width:248px; padding:14px 16px 14px 14px; background:var(--surface);
    border-radius:18px 18px 4px 18px; border:1px solid #fff; cursor:pointer; transform-origin:100% 100%;
    box-shadow:0 14px 36px rgba(42,20,14,.15),0 1px 3px rgba(0,0,0,.06); animation:kb-teaser-in .55s var(--spring) 1.8s both; }
  .kb-teaser.hide,.kb.is-open .kb-teaser { animation:kb-teaser-out .22s var(--standard) both; pointer-events:none; }
  .kb.seen .kb-teaser:not(.hide) { display:none; }
  @keyframes kb-teaser-in { from { opacity:0; transform:translateY(12px) scale(.9); } to { opacity:1; transform:none; } }
  @keyframes kb-teaser-out { to { opacity:0; transform:translateY(8px) scale(.94); visibility:hidden; } }
  .kb-teaser-head { display:flex; align-items:center; gap:8px; margin-bottom:8px; }
  .kb-teaser-head .who { flex:1; font:600 16px/1 var(--display); letter-spacing:1.2px; padding-top:3px; text-transform:uppercase; }
  .kb-teaser p { margin:0; font-size:13.5px; line-height:1.45; }
  .kb-teaser .x { border:0; background:none; color:var(--faint); cursor:pointer; padding:2px; border-radius:6px; display:grid; }
  .kb-teaser .x:hover { color:var(--ink); background:var(--chat-bg); }
  .wave { display:inline-block; transform-origin:70% 70%; animation:kb-wave 1.6s ease-in-out 2.4s 2; }
  @keyframes kb-wave { 0%,60%,100% { transform:rotate(0); } 10%,30% { transform:rotate(14deg); } 20%,40% { transform:rotate(-8deg); } }

  /* the KB Helper hammer in a rhombus, as in the main interface */
  .kb-av { width:28px; height:28px; flex:none; display:grid; place-items:center; }
  .kb-av .shape { display:block; width:20px; height:20px; overflow:hidden; transform:rotate(45deg); border-radius:4px;
    border:1.5px solid var(--accent); background:var(--accent); box-shadow:0 2px 6px rgba(58,34,26,.2); }
  .kb-av img { display:block; width:141%; height:141%; margin:-20.5%; object-fit:cover; transform:rotate(-45deg); }
  .kb-av.sm { width:24px; height:24px; }
  .kb-av.sm .shape { width:17px; height:17px; border-radius:3px; }
  .kb-av.lg { width:42px; height:42px; }
  .kb-av.lg .shape { width:30px; height:30px; border-radius:6px; border:2px solid rgba(255,255,255,.9); box-shadow:0 4px 12px rgba(40,14,8,.35); }

  .kb-panel { position:absolute; right:0; bottom:76px; width:384px; height:min(652px,calc(100vh - 120px)); display:flex; flex-direction:column;
    overflow:hidden; background:var(--surface); border-radius:20px; border:1px solid #fff;
    box-shadow:0 24px 60px rgba(42,20,14,.22),0 2px 8px rgba(0,0,0,.08); transform-origin:calc(100% - 30px) calc(100% + 40px);
    opacity:0; transform:translateY(16px) scale(.92); pointer-events:none; visibility:hidden;
    transition:opacity .22s var(--standard),transform .42s var(--spring),visibility 0s linear .42s; }
  .kb.is-open .kb-panel { opacity:1; transform:none; pointer-events:auto; visibility:visible;
    transition:opacity .22s var(--standard),transform .42s var(--spring),visibility 0s; }

  .kb-head { position:relative; padding:16px 14px 16px 16px; color:#fff; overflow:hidden; isolation:isolate; flex:none; background:#8E3B2C; }
  .kb-head canvas { position:absolute; inset:0; width:100%; height:100%; z-index:-1; }
  .kb-head-row { display:flex; align-items:center; gap:12px; }
  .logo { position:relative; width:42px; height:42px; flex:none; display:grid; place-items:center; }
  .logo::after { content:""; position:absolute; right:-1px; bottom:-1px; width:12px; height:12px; border-radius:50%;
    background:var(--online); border:2px solid #8E3B2C; animation:kb-online 2s ease-in-out infinite; }
  @keyframes kb-online { 0%,100% { box-shadow:0 0 0 0 rgba(76,195,138,.6); } 50% { box-shadow:0 0 0 5px rgba(76,195,138,0); } }
  .titles { flex:1; min-width:0; }
  .titles h2 { margin:0; font:600 24px/1 var(--display); letter-spacing:1.2px; padding-top:4px; text-transform:uppercase;
    white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .status { font-size:12px; opacity:.8; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .kb-ib { width:32px; height:32px; flex:none; border-radius:10px; border:0; cursor:pointer; color:#fff; background:rgba(255,255,255,.1);
    display:grid; place-items:center; transition:background .16s var(--standard),transform .25s var(--spring); }
  .kb-ib:hover { background:rgba(255,255,255,.22); }
  .kb-ib:active { transform:scale(.9); }
  .kb-ib.spin svg { animation:kb-spin .6s var(--standard); }
  @keyframes kb-spin { to { transform:rotate(-360deg); } }

  .kb-msgs { flex:1; overflow-y:auto; background:var(--chat-bg); padding:14px 14px 16px; display:flex; flex-direction:column; gap:12px;
    scroll-behavior:smooth; scrollbar-width:thin; scrollbar-color:#d8cfc7 transparent; }
  .kb-day { display:flex; align-items:center; gap:10px; color:var(--faint); font:500 14px/1 var(--display); letter-spacing:2px; padding-top:3px; }
  .kb-day::before,.kb-day::after { content:""; flex:1; height:1px; background:var(--line); }
  .kb-row { display:flex; gap:8px; align-items:flex-end; animation:kb-in-left .26s var(--standard) both; }
  .kb-row.bot { padding-right:28px; }
  .kb-row.user { justify-content:flex-end; padding-left:48px; animation-name:kb-in-right; }
  @keyframes kb-in-left { from { opacity:0; transform:translate(-6px,8px); } to { opacity:1; transform:none; } }
  @keyframes kb-in-right { from { opacity:0; transform:translate(10px,8px) scale(.96); } to { opacity:1; transform:none; } }
  .kb-row .kb-av { animation:kb-pop .4s var(--spring) both; }
  .bubble { font-size:14px; line-height:1.5; padding:10px 14px; border-radius:16px; overflow-wrap:anywhere; }
  .bot .bubble { background:var(--surface); border:1px solid #EDE6DF; border-radius:4px 16px 16px 16px; box-shadow:0 2px 8px rgba(58,34,26,.06); min-width:0; }
  .user .bubble { color:#fff; font-weight:600; border-radius:16px 16px 4px 16px; background:linear-gradient(135deg,#B04E3A,#8E3B2C);
    box-shadow:0 4px 12px rgba(156,68,52,.2); white-space:pre-wrap; }
  .bubble.err { background:#FFF4F0; border-color:#F1C4B8; }
  .bubble ul { margin:4px 0; padding-left:18px; }
  .bubble li { margin:1px 0; }
  .bubble sup { color:var(--accent); font-size:10px; font-weight:700; margin-left:1px; }
  .caret { display:inline-block; width:2px; height:1.05em; background:var(--accent); vertical-align:-2px; margin-left:2px; border-radius:1px;
    animation:kb-blink .8s steps(2) infinite; }
  @keyframes kb-blink { 50% { opacity:0; } }
  .sources { display:flex; flex-wrap:wrap; align-items:center; gap:5px; margin-top:10px; padding-top:10px; border-top:1px solid var(--line); }
  .sources .lbl { font:500 13px/1 var(--display); letter-spacing:1.5px; color:var(--faint); padding-top:3px; margin-right:2px; }
  .chip { display:inline-flex; align-items:center; gap:4px; padding:3px 9px 3px 7px; border-radius:999px; background:#fff;
    border:1px solid var(--line); font-size:11px; font-weight:600; color:var(--ink); animation:kb-pop .32s var(--spring) both;
    transition:border-color .16s,background .16s,transform .2s var(--spring); }
  .chip:hover { border-color:rgba(156,68,52,.5); background:#FBF5F2; transform:translateY(-1px); }
  .chip svg { color:var(--accent); }
  @keyframes kb-pop { from { opacity:0; transform:scale(.6); } to { opacity:1; transform:none; } }
  .quick { display:flex; flex-wrap:wrap; gap:6px; padding-left:36px; }
  .qr { display:inline-flex; align-items:center; gap:6px; padding:7px 13px; border-radius:999px; cursor:pointer; background:#fff;
    border:1px solid rgba(156,68,52,.35); color:var(--accent); font:600 13px/1.2 var(--font); animation:kb-in-left .3s var(--standard) both;
    transition:background .16s var(--standard),color .16s var(--standard),box-shadow .16s var(--standard),transform .2s var(--spring),border-color .16s; }
  .qr:hover { background:var(--accent); border-color:var(--accent); color:#fff; box-shadow:0 4px 10px rgba(156,68,52,.35); transform:translateY(-1px); }
  .qr:active { transform:scale(.96); background:var(--accent-deep); }
  .typing { display:inline-flex; gap:5px; padding:14px 16px; }
  .typing i { width:7px; height:7px; border-radius:50%; background:var(--accent); animation:kb-dot 1.2s ease-in-out infinite; }
  .typing i:nth-child(2) { animation-delay:.15s; } .typing i:nth-child(3) { animation-delay:.3s; }
  @keyframes kb-dot { 0%,60%,100% { transform:translateY(0); opacity:.35; } 30% { transform:translateY(-5px); opacity:1; } }

  .kb-comp { flex:none; padding:12px 14px 10px; border-top:1px solid var(--line); background:var(--surface); margin:0; }
  .kb-input { display:flex; align-items:center; gap:8px; height:48px; padding:0 6px 0 16px; border-radius:999px; background:var(--chat-bg);
    border:1.5px solid var(--line); transition:border-color .2s var(--standard),box-shadow .25s var(--standard),background .2s; }
  .kb-input:focus-within { border-color:rgba(156,68,52,.5); background:#fff; box-shadow:0 0 0 4px rgba(156,68,52,.12); }
  .kb-input input { flex:1; min-width:0; border:0; outline:0; background:none; font:14px var(--font); color:var(--ink); }
  .kb-input input::placeholder { color:var(--faint); }
  .kb-send { width:36px; height:36px; flex:none; border:0; border-radius:50%; cursor:pointer; color:#fff; display:grid; place-items:center;
    background:linear-gradient(135deg,var(--accent-hi),var(--accent-lo)); box-shadow:0 4px 10px rgba(156,68,52,.35);
    transition:transform .3s var(--spring),opacity .2s,filter .2s; }
  .kb-send:disabled { opacity:.35; transform:scale(.85); box-shadow:none; cursor:default; filter:grayscale(.4); }
  .kb-send:not(:disabled):hover { transform:scale(1.08); }
  .kb-send.fly svg { animation:kb-fly .45s var(--standard); }
  @keyframes kb-fly { 0% { transform:none; } 45% { transform:translateY(-22px); opacity:0; } 46% { transform:translateY(16px); opacity:0; } 100% { transform:none; opacity:1; } }
  .kb-foot { display:flex; justify-content:center; align-items:center; gap:4px; margin-top:8px; font-size:10.5px; color:var(--faint); }
  .kb-foot svg { color:var(--accent); animation:kb-twinkle 3s ease-in-out infinite; }
  @keyframes kb-twinkle { 0%,100% { transform:scale(1) rotate(0); } 50% { transform:scale(1.25) rotate(15deg); } }

  @media (max-width:520px) {
    .kb { right:16px; bottom:16px; }
    .kb-panel { position:fixed; inset:0; width:auto; height:auto; border-radius:0; border:0; transform-origin:50% 100%; transform:translateY(40px); }
    .kb.is-open .kb-launcher { opacity:0; pointer-events:none; transform:scale(.6); }
    .kb-head { padding-top:max(16px,env(safe-area-inset-top)); }
    .kb-comp { padding-bottom:max(10px,env(safe-area-inset-bottom)); }
    .kb-ib.min { display:none; }
  }
  @media (prefers-reduced-motion:reduce) {
    *,*::before,*::after { animation-duration:1ms !important; animation-iteration-count:1 !important; transition-duration:1ms !important; }
  }
</style>
<div class="kb" part="widget">
  <div class="kb-teaser" role="button" tabindex="0" aria-label="${T.open}">
    <div class="kb-teaser-head">${AV("sm")}<span class="who">${esc(TITLE)}</span>
      <button class="x" type="button" aria-label="${T.dismiss}">${icon("x", 14)}</button></div>
    <p><span class="wave">👋</span> ${esc(T.teaser)}</p>
  </div>
  <section class="kb-panel" role="dialog" aria-label="${esc(TITLE)}">
    <div class="kb-head"><canvas aria-hidden="true"></canvas>
      <div class="kb-head-row">
        <div class="logo">${AV("lg")}</div>
        <div class="titles"><h2>${esc(TITLE)}</h2><div class="status">${T.status}</div></div>
        <button class="kb-ib new" type="button" title="${T.reset}" aria-label="${T.reset}">${icon("reset")}</button>
        <button class="kb-ib min" type="button" title="${T.min}" aria-label="${T.min}">${icon("minus")}</button>
        <button class="kb-ib close" type="button" title="${T.close}" aria-label="${T.close}">${icon("x")}</button>
      </div>
    </div>
    <div class="kb-msgs" aria-live="polite"></div>
    <form class="kb-comp" autocomplete="off">
      <div class="kb-input"><input type="text" maxlength="2000" placeholder="${T.ph}" aria-label="${T.ph}">
        <button class="kb-send" type="submit" aria-label="${T.send}" disabled>${icon("up", 18, 2.2)}</button></div>
      <div class="kb-foot">${star}${esc(T.powered)}</div>
    </form>
  </section>
  <button class="kb-launcher" type="button" aria-label="${T.open}" aria-expanded="false">
    <span class="ic ic-chat">${icon("chat", 28)}</span><span class="ic ic-close">${icon("down", 26, 2.2)}</span>
    <span class="kb-badge">1</span>
  </button>
</div>`;

  const $ = (s) => root.querySelector(s);
  const kb = $(".kb"), panel = $(".kb-panel"), msgs = $(".kb-msgs"), form = $("form"), input = $("input"), sendBtn = $(".kb-send");
  const launcher = $(".kb-launcher"), teaser = $(".kb-teaser");
  if (store.get(":seen", false) || opt("teaser", "") === "false") kb.classList.add("seen");

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  /* the answer's markdown, small subset: bold, bullet lists, line breaks, [1] citations */
  function render(text) {
    const lines = esc(text).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\s*\[(\d+)\]/g, "<sup>$1</sup>").split("\n");
    let html = "", list = false;
    for (const line of lines) {
      const li = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/);
      if (li) { if (!list) { html += "<ul>"; list = true; } html += `<li>${li[1]}</li>`; continue; }
      if (list) { html += "</ul>"; list = false; }
      if (line.trim()) html += line + "<br>";
    }
    return (list ? html + "</ul>" : html).replace(/(<br>)+$/, "");
  }
  /* the sources the answer cites ([5] -> the 5th passage), in the order they are cited; the first ones if none */
  function cited(answer, sources) {
    const used = [...new Set([...answer.matchAll(/\[(\d+)\]/g)].map((m) => +m[1] - 1))].map((i) => sources[i]).filter(Boolean);
    return used.length ? used : sources;
  }
  function sourcesHtml(sources) {
    const names = [...new Set((sources || []).map((s) => (s.heading || s.source || "").split(" › ").pop()).filter(Boolean))].slice(0, 3);
    return names.length ? `<div class="sources"><span class="lbl">${T.src}</span>${names.map((n, i) =>
      `<span class="chip" style="animation-delay:${i * 70}ms">${icon("doc", 11, 2.2)}${esc(n)}</span>`).join("")}</div>` : "";
  }
  function scroll() { msgs.scrollTop = msgs.scrollHeight; }
  function row(role, html) {
    const r = document.createElement("div");
    r.className = "kb-row " + role;
    r.innerHTML = (role === "bot" ? AV("") : "") + `<div class="bubble">${html}</div>`;
    msgs.appendChild(r); scroll();
    return r.querySelector(".bubble");
  }
  function quickReplies() {
    const q = document.createElement("div");
    q.className = "quick";
    q.innerHTML = T.quick.map(([ic, label], i) => `<button class="qr" type="button" data-i="${i}" style="animation-delay:${120 + i * 60}ms">${icon(ic, 13)}${esc(label)}</button>`).join("");
    q.addEventListener("click", (e) => {
      const b = e.target.closest(".qr");
      if (!b || busy) return;
      q.remove();
      ask(T.quick[+b.dataset.i][2]);
    });
    msgs.appendChild(q);
  }
  function redraw() {
    msgs.innerHTML = "";
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    msgs.insertAdjacentHTML("beforeend", `<div class="kb-day">${T.today} · ${esc(time)}</div>`);
    row("bot", esc(T.hi));
    if (!history.length) quickReplies();
    for (const m of history) row(m.role === "user" ? "user" : "bot", m.role === "user" ? esc(m.content) : render(m.content) + sourcesHtml(m.sources));
  }

  async function ask(question) {
    busy = true; sendBtn.disabled = true;
    msgs.querySelector(".quick")?.remove();
    history.push({ role: "user", content: question });
    row("user", esc(question));
    const out = row("bot", '<span class="typing"><i></i><i></i><i></i></span>');
    out.style.padding = "0";
    let text = "", sources = [], card = "";
    const show = () => { out.style.padding = ""; out.innerHTML = render(card || text) + '<span class="caret"></span>'; scroll(); };
    try {
      const r = await fetch(SERVER + "/kb/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-KB-Client": "widget" },
        body: JSON.stringify({ messages: history.slice(-8).map(({ role, content }) => ({ role, content })), think: false, session_id: sessionId }),
      });
      if (!r.ok || !r.body) throw new Error("HTTP " + r.status);
      const reader = r.body.getReader(), dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let cut;
        while ((cut = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, cut); buf = buf.slice(cut + 2);
          const ev = (block.match(/^event: (.*)$/m) || [])[1], data = (block.match(/^data: (.*)$/m) || [])[1];
          if (!ev || !data) continue;
          const x = JSON.parse(data);
          if (ev === "token") text += x.t;
          else if (ev === "replace") text = x.text;
          else if (ev === "sources") sources = x.sources || [];
          else if (ev === "no_answer") card = x.text || "";
          else if (ev === "declined") sources = [];
          else if (ev === "error") throw new Error(x.detail || "error");
          if (text || card) show();
        }
      }
      const answer = (card || text).trim();
      if (!answer) throw new Error("empty");
      const shown = card ? [] : cited(answer, sources);
      out.style.padding = "";
      out.innerHTML = render(answer) + sourcesHtml(shown);
      history.push({ role: "assistant", content: answer, sources: shown.map((s) => ({ source: s.source, heading: s.heading })) });
    } catch (e) {
      history.pop();                       // the question can be asked again, it is not answered twice
      out.style.padding = "";
      out.classList.add("err");
      out.textContent = T.err;
    } finally {
      store.set(":h", history.slice(-20));
      busy = false; sendBtn.disabled = !input.value.trim();
      scroll(); input.focus();
    }
  }

  /* living header: warm drifting glow and a skyline with flickering windows */
  const sky = (() => {
    const c = $("canvas"), ctx = c.getContext("2d");
    let raf = 0, t0 = performance.now(), w = 0, h = 0;
    const blds = Array.from({ length: 30 }, (_, i) => ({ h: .25 + Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1) * .5, w: 8 + (i * 7 % 5) * 3, seed: i * 1.7 }));
    function size() { const r = c.getBoundingClientRect(), d = devicePixelRatio || 1; w = r.width; h = r.height; c.width = w * d; c.height = h * d; ctx.setTransform(d, 0, 0, d, 0, 0); }
    function frame(now) {
      const t = (now - t0) / 1000;
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#9A4331"); g.addColorStop(1, "#5A271D");
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      const gx = w * (.82 + .06 * Math.sin(t * .5)), gy = h * (.15 + .1 * Math.cos(t * .4));
      const rg = ctx.createRadialGradient(gx, gy, 0, gx, gy, w * .55);
      rg.addColorStop(0, "rgba(232,137,110,.75)"); rg.addColorStop(1, "rgba(232,137,110,0)");
      ctx.fillStyle = rg; ctx.fillRect(0, 0, w, h);
      const rg2 = ctx.createRadialGradient(w * (.2 + .05 * Math.cos(t * .3)), h, 0, w * .2, h, w * .4);
      rg2.addColorStop(0, "rgba(208,103,74,.35)"); rg2.addColorStop(1, "rgba(208,103,74,0)");
      ctx.fillStyle = rg2; ctx.fillRect(0, 0, w, h);
      let x = -4;
      for (const b of blds) {
        const bh = b.h * h * .9, by = h - bh;
        ctx.fillStyle = "rgba(60,24,17,.32)"; ctx.fillRect(x, by, b.w, bh);
        for (let wy = by + 4; wy < h - 3; wy += 6) for (let wx = x + 2; wx < x + b.w - 2; wx += 4) {
          if (Math.sin(wx * 3.1 + wy * 1.7 + Math.floor(t * .8 + b.seed)) > .82) { ctx.fillStyle = "rgba(255,196,160,.28)"; ctx.fillRect(wx, wy, 1.5, 2); }
        }
        x += b.w + 2;
        if (x > w) break;
      }
      raf = reduce ? 0 : requestAnimationFrame(frame);
    }
    return { start() { size(); cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); }, stop() { setTimeout(() => cancelAnimationFrame(raf), 450); } };
  })();

  function toggle(open) {
    kb.classList.toggle("is-open", open);
    launcher.setAttribute("aria-expanded", String(open));
    launcher.setAttribute("aria-label", open ? T.close : T.open);
    if (open) {
      kb.classList.add("seen"); store.set(":seen", true);
      if (!msgs.children.length) redraw();
      sky.start();
      setTimeout(() => input.focus(), 60);
    } else sky.stop();
  }
  launcher.addEventListener("click", () => toggle(!kb.classList.contains("is-open")));
  teaser.addEventListener("click", (e) => { if (!e.target.closest(".x")) toggle(true); });
  teaser.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(true); } });
  $(".kb-teaser .x").addEventListener("click", () => { teaser.classList.add("hide"); kb.classList.add("seen"); store.set(":seen", true); });
  $(".close").addEventListener("click", () => toggle(false));
  $(".min").addEventListener("click", () => toggle(false));
  $(".new").addEventListener("click", (e) => {
    const b = e.currentTarget;
    b.classList.remove("spin"); void b.offsetWidth; b.classList.add("spin");
    history = []; store.set(":h", history); redraw(); input.focus();
  });
  input.addEventListener("input", () => { sendBtn.disabled = busy || !input.value.trim(); });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q || busy) return;
    input.value = "";
    sendBtn.classList.remove("fly"); void sendBtn.offsetWidth; sendBtn.classList.add("fly");
    ask(q);
  });
  root.addEventListener("keydown", (e) => { if (e.key === "Escape" && kb.classList.contains("is-open")) toggle(false); });
  addEventListener("resize", () => kb.classList.contains("is-open") && sky.start());

  (document.body ? Promise.resolve() : new Promise((r) => document.addEventListener("DOMContentLoaded", r)))
    .then(() => { document.body.appendChild(host); if (opt("open", "") === "true") toggle(true); });
})();
