"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
// Lower-case and strip accents, one character in, one out, so positions still line up
const fold = s => Array.from(s, c => { const f = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"'); return f.length === c.length ? f : c; }).join("");
const niceDate = d => new Date(d + "T12:00").toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
let ALL = [], shown = 0, hits = [];
const PAGE = 60, RANK = { post: 0, review: 1, journal: 2 };

// Turn what was typed into dates, phrases and words
function parse(raw) {
  let s = fold(raw), dates = [];
  const take = (re, fn) => { s = s.replace(re, (...m) => { const d = fn(m); if (!d) return m[0]; dates.push(d); return " "; }); };
  const p2 = n => String(n).padStart(2, "0");
  const phrases = []; s = s.replace(/"([^"]+)"/g, (_, p) => { phrases.push(p.trim()); return " "; });
  const mon = "(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
  const mi = m => { const i = MONTHS.findIndex(x => x.startsWith(m[1].slice(0, 3)) && x.startsWith(m[0].match(/[a-z]+/)[0].replace(/^sept$/, "sep"))); return i < 0 ? 0 : i + 1; };
  take(/\b(20\d\d)-(\d\d?)-(\d\d?)\b/g, m => `${m[1]}-${p2(m[2])}-${p2(m[3])}`);
  take(/\b(\d\d?)\/(\d\d?)\/(20\d\d)\b/g, m => `${m[3]}-${p2(m[1])}-${p2(m[2])}`);
  take(new RegExp(`\\b${mon}\\s+(\\d\\d?)(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b`, "g"), m => mi(m) && `${m[3]}-${p2(mi(m))}-${p2(m[2])}`);
  take(new RegExp(`\\b${mon},?\\s+(20\\d\\d)\\b`, "g"), m => mi(m) && `${m[2]}-${p2(mi(m))}`);
  take(/\b(20[01]\d)\b/g, m => m[1]);
  return { dates, terms: phrases.concat(s.split(/[^\p{L}\p{N}'-]+/u).filter(w => w.replace(/['-]/g, ""))) };
}
const count = (hay, needle) => { let n = 0, i = -1; while ((i = hay.indexOf(needle, i + 1)) >= 0) n++; return n; };

function snippet(p, terms) {
  let at = -1;
  for (const t of terms) { const i = p.ftext.indexOf(t); if (i >= 0 && (at < 0 || t.length > 6)) at = i; }
  if (at < 0) return "";
  let a = Math.max(0, at - 130), b = Math.min(p.text.length, at + 210);
  if (a) a = p.text.indexOf(" ", a) + 1;
  if (b < p.text.length) b = p.text.lastIndexOf(" ", b);
  return (a ? "… " : "") + paint(p.text.slice(a, b), terms) + (b < p.text.length ? " …" : "");
}
function paint(str, terms) {
  const f = fold(str), on = new Uint8Array(str.length);
  for (const t of terms) { let i = -1; while ((i = f.indexOf(t, i + 1)) >= 0) on.fill(1, i, i + t.length); }
  let out = "", i = 0;
  while (i < str.length) { let j = i; while (j < str.length && on[j] === on[i]) j++; const s = esc(str.slice(i, j)); out += on[i] ? `<mark>${s}</mark>` : s; i = j; }
  return out;
}

function search() {
  const { dates, terms } = parse($("q").value), kind = $("kind").value, topic = $("topic").value, from = $("from").value, to = $("to").value;
  hits = ALL.filter(p => (kind === "all" || p.kind === kind) && (!topic || p.tags.includes(topic)) && (!from || p.date >= from) && (!to || p.date <= to)
    && (!dates.length || dates.some(d => p.date.startsWith(d))) && terms.every(t => p.fall.includes(t)));
  // A bare year can also be a word in the text ("1968" style searches use the text; 20xx uses the date)
  if (!hits.length && dates.length) { const all = terms.concat(dates.filter(d => d.length === 4)); hits = all.length ? ALL.filter(p => (kind === "all" || p.kind === kind) && all.every(t => p.fall.includes(t))) : []; }
  for (const p of hits) p.score = terms.reduce((n, t) => n + 12 * count(p.ftitle, t) + 5 * p.tags.filter(x => x.includes(t)).length + Math.min(20, count(p.ftext, t)) / Math.sqrt(1 + p.words / 400), 0);
  const by = { long: (a, b) => b.words - a.words, new: (a, b) => b.date.localeCompare(a.date), old: (a, b) => a.date.localeCompare(b.date), best: (a, b) => b.score - a.score || b.words - a.words };
  hits.sort((a, b) => RANK[a.kind] - RANK[b.kind] || by[$("sort").value](a, b));
  hits.terms = terms;
  $("list").innerHTML = ""; shown = 0; more();
  const name = { review: "review", post: "post", journal: "LiveJournal entry" }[kind] || "piece";
  $("count").textContent = hits.length ? `${hits.length} ${hits.length === 1 ? name : name.replace(/y$/, "ie") + "s"}` : "Nothing matches. Try one word, choose Everything, or press Clear.";
  const st = new URLSearchParams(); for (const k of ["q", "kind", "topic", "from", "to", "sort"]) { const d = { kind: "post", sort: "long" }[k] || ""; if ($(k).value !== d) st.set(k, $(k).value); }
  try { history.replaceState(null, "", "#/" + (st.size ? "?" + st : "")); } catch {}
}
function more() {
  const html = hits.slice(shown, shown + PAGE).map(p => {
    const size = (1.05 + 2.75 * Math.min(1, Math.max(0, Math.log(Math.max(p.words, 20) / 20) / Math.log(100)))).toFixed(2);
    const href = p.kind !== "review" ? `#/${p.id}` : esc(p.url), sn = hits.terms.length ? snippet(p, hits.terms) : "";
    return `<li>${p.by && !p.by.startsWith("Frank") ? "<span></span>" : '<img class="face" src="media/frank-icon.jpg" alt="" width="72" height="72">'}<div><a class="t" style="--s:clamp(1.05rem,${(size * 1.9 + 1.2).toFixed(2)}vw + .55rem,${size}rem)" href="${href}">${paint(p.title, hits.terms)}</a>
<span class="meta"><span>${niceDate(p.date)}</span><span>${p.words ? p.words.toLocaleString() + " words" : p.status === "missing" ? "Text not recovered yet" : "Shared item"}</span>${p.status === "partial" ? "<span>Excerpt only</span>" : ""}${p.by && !p.by.startsWith("Frank") ? `<span>By ${esc(p.by)}</span>` : ""}${p.kind === "review" ? "<span>At Off Off Online</span>" : p.kind === "journal" ? "<span>LiveJournal</span>" : ""}</span>${sn || p.kind === "review" ? `<p class="snip">${sn || esc(p.opening)}</p>` : ""}</div></li>`;
  }).join("");
  $("list").insertAdjacentHTML("beforeend", html); shown += PAGE;
  $("more")?.remove();
  if (shown < hits.length) { $("list").insertAdjacentHTML("afterend", `<button id="more" type="button">Show ${Math.min(PAGE, hits.length - shown)} more</button>`); $("more").onclick = more; }
}

function read(id) {
  const p = ALL.find(x => x.id === id && x.kind !== "review");
  if (!p) { location.hash = "#/"; return; }
  const chron = ALL.filter(x => x.kind === p.kind).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)), i = chron.indexOf(p), prev = chron[i - 1], next = chron[i + 1];
  $("read").innerHTML = `<a class="back" href="${esc(lastList)}">Back to the list</a>
<h2 class="title">${esc(p.title)}</h2>
<span class="meta"><span>${niceDate(p.date)}</span>${p.words ? `<span>${p.words.toLocaleString()} words</span>` : ""}<span>By ${esc(p.by)}</span></span>
${p.tags.length ? `<span class="meta tags">${p.tags.map(t => `<a href="#/?topic=${encodeURIComponent(t)}">${esc(t)}</a>`).join("")}</span>` : ""}
<div class="body">${p.html || `<p class="gap">This post existed, but its text has not been recovered yet.</p>`}${p.status === "partial" ? `<p class="gap">Only this excerpt has been recovered.</p>` : ""}</div>
<div class="foot">First published at ${esc(p.url)}.${p.source ? ` Recovered from a copy archived ${niceDate(p.captured)}${p.source.includes("web.archive.org") ? `: <a href="${esc(p.source.replace("id_/", "/"))}">see that copy</a>` : " by Common Crawl"}.` : ""}
<nav class="pn">${prev ? `<a href="#/${prev.id}"><small>Earlier</small>${esc(prev.title)}</a>` : "<span></span>"}${next ? `<a href="#/${next.id}"><small>Later</small>${esc(next.title)}</a>` : "<span></span>"}</nav></div>`;
  const terms = hits.terms || [];
  if (terms.length) {
    const w = document.createTreeWalker($("read").querySelector(".body"), NodeFilter.SHOW_TEXT), nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
    for (const n of nodes) if (terms.some(t => fold(n.data).includes(t))) { const s = document.createElement("span"); s.innerHTML = paint(n.data, terms); n.replaceWith(...s.childNodes); }
  }
  document.title = p.title + " | Too Frank?";
}
let lastList = "#/", listY = 0, wasReading = false;
function route() {
  const h = decodeURI(location.hash.slice(2)), reading = h && !h.startsWith("?");
  const about = h === "about";
  if (reading) { if (!wasReading) listY = scrollY; if (about) document.title = "About | Too Frank?"; else read(h); }
  else {
    const st = new URLSearchParams(location.hash.slice(3));
    for (const [k, d] of [["q", ""], ["topic", ""], ["from", ""], ["to", ""], ["kind", "post"], ["sort", "long"]]) $(k).value = st.get(k) ?? d;
    search(); document.title = "Too Frank? The writing of Frank Episale";
  }
  document.body.classList.toggle("reading", !!reading); $("read").hidden = !reading || about; $("about").hidden = !about; $("browse").hidden = !!reading;
  scrollTo(0, reading ? 0 : wasReading ? listY : scrollY);
  if (reading && wasReading !== null) $("main").focus({ preventScroll: true });
  wasReading = !!reading;
}

const get = u => fetch(u, { cache: "no-cache" }).then(r => { if (!r.ok) throw 0; return r.json(); });
Promise.all([get("data/posts.json"), get("data/journal.json").catch(() => [])]).then(([d, lj]) => {
  const strip = h => { const x = new DOMParser().parseFromString(h.replace(/<(\/p|br|\/li|\/div|\/blockquote)/g, " <$1"), "text/html"); return x.body.textContent.replace(/\s+/g, " ").trim(); };
  ALL = d.posts.map(p => ({ ...p, kind: "post", text: strip(p.html) })).concat(d.reviews.map((r, i) => ({ ...r, id: "review-" + i, kind: "review", tags: ["theatre", "reviews"], text: r.opening })),
    lj.map(p => ({ ...p, kind: "journal", tags: [], by: "Frank Episale", text: strip(p.html) })));
  for (const p of ALL) { p.ftext = fold(p.text); p.ftitle = fold(p.title); p.fall = p.ftitle + " \n " + p.ftext + " \n " + p.tags.join(" ") + " " + fold(p.by || ""); }
  const n = {}; for (const p of ALL) for (const t of p.tags) n[t] = (n[t] || 0) + 1;
  $("topic").insertAdjacentHTML("beforeend", Object.keys(n).sort().map(t => `<option value="${esc(t)}">${esc(t)} (${n[t]})</option>`).join(""));
  let w; const go = () => { lastList = "#/"; search(); lastList = location.hash || "#/"; };
  $("q").addEventListener("input", () => { clearTimeout(w); w = setTimeout(() => { go(); }, 120); });
  for (const k of ["kind", "topic", "from", "to", "sort"]) $(k).addEventListener("change", go);
  $("tools").addEventListener("submit", e => { e.preventDefault(); go(); });
  $("tools").addEventListener("reset", () => setTimeout(() => { go(); }));
  addEventListener("hashchange", () => { route(); if (!wasReading) lastList = location.hash || "#/"; });
  route();
}).catch(() => { $("count").textContent = "The writing didn't load. Check your connection and refresh the page."; });
