/* Voidwerks radio: private tab. nginx injects this ONLY into the tailnet-only copy of the page.
   It reuses the page's own classes and colours so it looks native. Text from the server
   (YouTube titles etc.) is untrusted: it is only ever written with textContent. */
(() => {
  "use strict";
  const API = "/radio/private-api";
  const FILES = "/radio/private-files/";
  const $ = id => document.getElementById(id);
  const tabs = document.querySelector(".tabs"), screen = document.querySelector(".screen");
  const tabRadio = $("tab-radio"), tbRadio = $("t-radio"), tbTv = $("t-tv");
  if (!tabs || !screen || !tabRadio || !tbRadio) return;

  const style = document.createElement("style");
  style.textContent = `
    #tab-private .pv-row { padding: .7em 0; border-bottom: 1px dashed var(--line); }
    #tab-private .pv-name { overflow-wrap: anywhere; }
    #tab-private .pv-name.on { font-weight: 700; }
    #tab-private .pv-meta { font-size: .86em; color: var(--dim); margin: 2px 0 .6em; }
    #tab-private .pv-row .actions { gap: .5em; }
    #tab-private .pv-row .actions > * { flex: 1 1 5em; min-height: 40px; padding: .3em .6em; }
    #tab-private .pv-job { font-size: .86em; color: var(--dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #tab-private audio { display: block; width: 100%; margin-top: .6em; }
  `;
  document.head.appendChild(style);

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const btn = text => { const b = el("button", "", text); b.type = "button"; return b; };

  // ---- the tab: left = add + downloads + private player, right = library ----
  const tab = el("div", "radio-grid");
  tab.id = "tab-private";
  tab.setAttribute("role", "tabpanel");
  tab.hidden = true;

  const left = el("div", "player");
  const head = el("div", "row");
  head.append(el("span", "label", "private"), el("span", "dim", "tailnet only"));
  const input = el("input");
  input.type = "search";
  input.placeholder = "youtube link or playlist...";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.inputMode = "url";
  input.setAttribute("aria-label", "YouTube link");
  const addRow = el("div", "actions");
  addRow.style.marginTop = ".6em";
  const addBtn = btn("add");
  addRow.append(addBtn);
  const msg = el("div", "err");
  const jobsBox = el("div");
  const nowEl = el("div", "pv-name dim", "nothing playing");
  const audio = el("audio");
  audio.controls = true;
  audio.preload = "none";
  left.append(el("hr", "rule"), head, input, addRow, msg, jobsBox,
              el("hr", "rule dash"), el("div", "label", "private player"), nowEl, audio);

  const right = el("div", "side");
  const libHead = el("div", "row");
  const libInfo = el("span", "dim", "");
  libHead.append(el("span", "label", "library"), libInfo);
  const clearBtn = btn("clear radio queue");
  const clearRow = el("div", "actions");
  clearRow.style.margin = ".6em 0";
  clearRow.append(clearBtn);
  const libBox = el("div");
  right.append(el("hr", "rule"), libHead, clearRow, libBox);

  tab.append(left, right);
  screen.insertBefore(tab, screen.querySelector("footer"));

  // ---- third tab button; the page's own radio / tv buttons keep working ----
  const tbPriv = btn("[ private ]");
  tbPriv.id = "t-priv";
  tbPriv.setAttribute("role", "tab");
  tbPriv.setAttribute("aria-selected", "false");
  tabs.appendChild(tbPriv);
  function showPrivate(on) {
    tab.hidden = !on;
    tbPriv.classList.toggle("on", on);
    tbPriv.setAttribute("aria-selected", String(on));
  }
  tbPriv.addEventListener("click", () => {
    tbRadio.click();                 // lets the page tidy up first (it stops the tv, etc.)
    tabRadio.hidden = true;
    tbRadio.classList.remove("on");
    showPrivate(true);
    tick(true);
  });
  tbRadio.addEventListener("click", () => showPrivate(false));
  if (tbTv) tbTv.addEventListener("click", () => showPrivate(false));

  // ---- state ----
  let files = [], shared = [], playing = -1;
  let msgTimer = 0, lastSig = "", lastLib = 0, timer = 0;

  function say(text, ms) {
    msg.textContent = text;
    clearTimeout(msgTimer);
    if (ms) msgTimer = setTimeout(() => { if (msg.textContent === text) msg.textContent = ""; }, ms);
  }
  function fmtDur(s) {
    s = Math.max(0, Math.floor(s || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(x).padStart(2, "0");
  }
  function fmtSize(b) { return b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : Math.max(1, Math.round(b / 1e6)) + " MB"; }

  async function api(path, body) {
    const opt = body === undefined
      ? { cache: "no-store", signal: AbortSignal.timeout(15000) }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
          signal: AbortSignal.timeout(15000) };
    const r = await fetch(API + path, opt);
    let data = null;
    try { data = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok) throw new Error((data && data.error) || "http " + r.status);
    return data;
  }

  // the private player and the radio / tv never play at the same time
  function pauseRadio() { const p = $("play"); if (p && /pause/.test(p.textContent)) p.click(); }
  const radioAudio = $("audio"), tvVideo = $("tvv");
  if (radioAudio) radioAudio.addEventListener("playing", () => audio.pause());
  if (tvVideo) tvVideo.addEventListener("playing", () => audio.pause());

  function playIndex(i) {
    const f = files[i];
    if (!f) return;
    pauseRadio();
    playing = i;
    audio.src = FILES + encodeURIComponent(f.name);
    audio.play().catch(() => say("> press play on the player", 4000));
    nowEl.classList.remove("dim");
    nowEl.textContent = "> " + (f.title || f.name);
    renderLib();
  }
  audio.addEventListener("ended", () => { if (playing >= 0 && playing + 1 < files.length) playIndex(playing + 1); });

  async function share(f, now) {
    try {
      await api("/share", { name: f.name, now });
      say(now ? "> sent to the radio, switching in a few seconds" : "> queued on the radio, plays after the current track", 8000);
      loadLib();
    } catch (e) { say("! " + e.message, 9000); }
  }

  function delBtn(f) {
    const b = btn("x");
    let armed = false, t = 0;
    b.addEventListener("click", async () => {
      if (!armed) {
        armed = true; b.textContent = "sure?";
        t = setTimeout(() => { armed = false; b.textContent = "x"; }, 4000);
        return;
      }
      clearTimeout(t);
      try { await api("/delete", { name: f.name }); loadLib(); }
      catch (e) { say("! " + e.message, 9000); armed = false; b.textContent = "x"; }
    });
    return b;
  }

  function renderLib() {
    libBox.replaceChildren();
    files.forEach((f, i) => {
      const row = el("div", "pv-row");
      row.append(el("div", "pv-name" + (i === playing ? " on" : ""), (i === playing ? "> " : "") + (f.title || f.name)));
      const bits = [];
      if (f.artist) bits.push(f.artist);
      if (f.duration) bits.push(fmtDur(f.duration));
      bits.push(fmtSize(f.size));
      if (shared.includes(f.name)) bits.push("on radio queue");
      row.append(el("div", "pv-meta", bits.join(" \u00b7 ")));
      const bar = el("div", "actions");
      const play = btn("play");
      play.addEventListener("click", () => playIndex(i));
      const next = btn("radio: next");
      next.addEventListener("click", () => share(f, false));
      const now = btn("radio: now");
      now.addEventListener("click", () => share(f, true));
      bar.append(play, next, now, delBtn(f));
      row.append(bar);
      libBox.append(row);
    });
    if (!files.length) libBox.append(el("div", "dim", "> nothing here yet, paste a link"));
  }

  async function loadLib() {
    const d = await api("/library");
    const cur = playing >= 0 && files[playing] ? files[playing].name : null;
    files = d.files || [];
    shared = d.shared || [];
    playing = cur ? files.findIndex(f => f.name === cur) : -1;
    libInfo.textContent = files.length + " files, " + (d.bytes / 1e9).toFixed(1) + " / " + d.limit_gb + " GB";
    lastLib = Date.now();
    renderLib();
  }

  function renderJobs(jobs) {
    jobsBox.replaceChildren();
    jobs.slice(0, 4).forEach(j => {
      const tag = j.state === "done" ? "[ok] " : j.state === "error" ? "[!!] " : "[..] ";
      const text = j.state === "running" || j.state === "error" ? j.line : j.state === "queued" ? "queued" : j.url;
      const line = el("div", "pv-job", tag + text);
      line.title = j.url;
      jobsBox.append(line);
    });
  }

  async function add() {
    const url = input.value.trim();
    if (!url) return;
    addBtn.disabled = true;
    try {
      await api("/add", { url });
      input.value = "";
      say("> queued for download", 5000);
      tick(true);
    } catch (e) { say("! " + e.message, 9000); }
    addBtn.disabled = false;
  }
  addBtn.addEventListener("click", add);
  input.addEventListener("keydown", e => { if (e.key === "Enter") add(); });
  clearBtn.addEventListener("click", async () => {
    try { await api("/unshare", {}); say("> radio queue cleared (a track already playing finishes)", 7000); loadLib(); }
    catch (e) { say("! " + e.message, 9000); }
  });

  // poll only while the tab is open (jobs every 2s while downloading, otherwise every 6s)
  async function tick(force) {
    clearTimeout(timer);
    if (tab.hidden && !force) { timer = setTimeout(tick, 5000); return; }
    let busy = false;
    try {
      const j = await api("/jobs");
      renderJobs(j.jobs);
      busy = j.jobs.some(x => x.state === "queued" || x.state === "running");
      const sig = j.jobs.map(x => x.id + x.state).join();
      if (force || sig !== lastSig || Date.now() - lastLib > 20000) { lastSig = sig; await loadLib(); }
    } catch (e) {
      say("! private service not reachable", 4000);
    }
    timer = setTimeout(tick, busy ? 2000 : 6000);
  }
  tick();
})();
