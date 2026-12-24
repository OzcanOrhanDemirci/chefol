#!/usr/bin/env node
// Holds this site's legal texts to the words of the app, and puts the site live.
//
//   node .github/site/release.mjs <app>            compares, changes nothing
//   node .github/site/release.mjs <app> --write    writes the app's privacy policy into index.html and legal_texts.md
//   node .github/site/release.mjs <app> --live     compares, pushes this branch to main, waits for the site, looks at it
//
// <app> is a checkout of the app. Its docs/ai/release_1/privacy_{tr,en}.txt are the source of the policy (a test of
// the app holds them to what the app shows), its strings that of the terms and of the names of the buttons.
// main is what visitors see: every push there is live at once, so --live runs only on Özcan's word.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
const site = (option("--site") ?? "https://chefolapp.com").replace(/\/$/, ""); // another address only for a rehearsal
const [write, live] = ["--write", "--live"].map((f) => args.includes(f));
const app = args.find((a) => !a.startsWith("--"));
if (!app) { console.error("usage: node .github/site/release.mjs <app> [--write | --live]"); process.exit(2); }

const read = (file) => fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const fail = (text) => { console.error(text); process.exit(1); };
const LANGS = ["tr", "en"];

// ---- the app
const strings = Object.fromEntries(LANGS.map((l) => [l, read(path.join(app, `lib/utils/${l === "tr" ? "turkish" : "english"}_localization.dart`))]));
const long = (lang, key) => new RegExp(`'${key}': '''([\\s\\S]*?)'''`).exec(strings[lang])?.[1] ?? fail(`the app has no text ${key} (${lang})`);
const short = (lang, key) => new RegExp(`'${key}':\\s*'((?:[^'\\\\]|\\\\.)*)'`).exec(strings[lang])?.[1].replace(/\\(.)/g, "$1") ?? fail(`the app has no text ${key} (${lang})`);
const policy = Object.fromEntries(LANGS.map((l) => [l, read(path.join(app, `docs/ai/release_1/privacy_${l}.txt`)).trim()]));

// ---- words, whatever stands around them
const words = (text) => text.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/(^|\s)•(?=\s)/g, " ").split(/\s+/).filter(Boolean);
const ofHtml = (html) => words(html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&"));
const ofMarkdown = (md) => words(md.replace(/<(https?:[^>]+)>/g, "$1").replace(/^(#+|-) /gm, "").replace(/^---$/gm, ""));
const problems = [];
const same = (where, is, should) => {
  // Tags inside a sentence leave a space before a full stop or a quote; the words are what counts.
  const [a, b] = [is, should].map((w) => w.join(" ").replace(/ ([.,;:"')])/g, "$1").split(" "));
  const i = b.findIndex((w, n) => w !== a[n]);
  if (i < 0 && a.length === b.length) return;
  const at = i < 0 ? b.length : i;
  problems.push(`${where}: word ${at + 1} is "${a.slice(at, at + 6).join(" ")}", in the app "${b.slice(at, at + 6).join(" ")}"`);
};

// ---- where the texts stand
const block = (html, id, lang) => {
  const from = html.indexOf(`<div class="legal-text-body ${lang}-content">`, html.indexOf(`id="${id}"`));
  const start = html.indexOf(">", from) + 1;
  const end = html.indexOf("</div>", start);
  if (from < 0 || end < 0) fail(`index.html has no ${id} in ${lang}`);
  return [start, end];
};
const HEADS = { terms: { tr: "Kullanım Koşulları", en: "Terms of Service" }, privacy: { tr: "Gizlilik Politikası ve Aydınlatma Metni", en: "Privacy Policy and Clarification Text" } };
const section = (md, which, lang) => {
  const head = `### ${HEADS[which][lang]}\n`;
  const start = md.indexOf(head) + head.length;
  if (start < head.length) fail(`legal_texts.md has no "${HEADS[which][lang]}"`);
  const ends = [md.indexOf("\n### ", start), md.indexOf("\n---\n", start)].filter((n) => n >= 0);
  return [start, ends.length ? Math.min(...ends) : md.length];
};

// ---- the policy as the site writes it
const escape = (t) => t.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const links = (t) => t.replace(/https:\/\/chefolapp\.com(\/[a-z-]+)/g, '<a href="$1">$&</a>').replace(/[a-z]+@chefolapp\.com/g, '<a href="mailto:$&">$&</a>');
const wrap = (text, pad, width = 80) => { // the way the page is written: lines of about eighty letters
  const lines = [""];
  for (const w of text.split(" ")) {
    if (lines.at(-1) && pad.length + lines.at(-1).length + w.length + 1 > width) lines.push("");
    lines[lines.length - 1] += (lines.at(-1) ? " " : "") + w;
  }
  return lines.map((l) => pad + l).join("\n");
};
const asHtml = (text) => {
  const out = [];
  const pad = " ".repeat(14);
  let list = false;
  text.split(/\n\s*\n/).forEach((p, i) => {
    const bullet = p.startsWith("• ");
    if (list && !bullet) out.push(`${pad}</ul>`);
    if (!list && bullet) out.push(`${pad}<ul class="dots">`);
    list = bullet;
    if (i === 0) out.push(`${pad}<p><strong>${escape(p)}</strong></p>`);
    else if (/^\d+\. /.test(p)) out.push("", `${pad}<h3>${escape(p)}</h3>`);
    else if (bullet) out.push(`${pad}  <li>\n${wrap(links(escape(p.slice(2))), pad + "    ")}\n${pad}  </li>`);
    else out.push(`${pad}<p>\n${wrap(links(escape(p)), pad + "  ")}\n${pad}</p>`);
  });
  return `\n${out.join("\n")}\n${" ".repeat(12)}`;
};
const asMarkdown = (text) => `\n${text.split(/\n\s*\n/).map((p) => p.replace(/^(\d+\. )/, "#### $1").replace(/^• /, "- ").replace(/https:\/\/\S+/g, "<$&>")).join("\n\n")}\n`;

const files = { html: path.join(root, "index.html"), md: path.join(root, "legal_texts.md"), page: path.join(root, "hesap-silme.html") };
let html = read(files.html);
let md = read(files.md);
if (write) {
  for (const l of LANGS) {
    let [a, b] = block(html, "privacy-content", l);
    html = html.slice(0, a) + asHtml(policy[l]) + html.slice(b);
    [a, b] = section(md, "privacy", l);
    md = md.slice(0, a) + asMarkdown(policy[l]) + md.slice(b);
  }
  const date = (l) => policy[l].split("\n")[0].replace(/^[^:]+: /, "");
  md = md.replace(/^> Son Güncelleme \/ Last Updated: .*$/m, `> Son Güncelleme / Last Updated: ${date("tr")} / ${date("en")}`);
  for (const [file, text] of [[files.html, html], [files.md, md]]) {
    const crlf = fs.readFileSync(file, "utf8").includes("\r\n");
    fs.writeFileSync(file, crlf ? text.replaceAll("\n", "\r\n") : text);
  }
  console.log("written: the policy in index.html and legal_texts.md, both languages");
}

// ---- comparing
const compare = (where, html, page, legal) => {
  for (const l of LANGS) {
    for (const [which, id, text] of [["terms", "terms-content", long(l, "terms_text")], ["privacy", "privacy-content", policy[l]]]) {
      same(`${where} front page, ${which} ${l}`, ofHtml(html.slice(...block(html, id, l))), words(text));
      same(`${where} legal_texts, ${which} ${l}`, legal(which, l), words(text));
    }
    for (const key of ["nav_profile", "delete_account_btn", "guest_reset_btn"]) {
      if (!page.includes(escape(short(l, key)))) problems.push(`${where} hesap-silme: does not name "${short(l, key)}" (${l}), as the app does`);
    }
  }
};
compare("here,", html, read(files.page), (which, l) => ofMarkdown(md.slice(...section(md, which, l))));
if (problems.length) fail(`The site does not say what the app says:\n- ${problems.join("\n- ")}`);
console.log("The terms and the policy stand word for word as in the app, in both languages and in both places; the deletion page names the app's own buttons.");
if (!live) process.exit(0);

// ---- live
const git = (...a) => { try { return execFileSync("git", ["-C", root, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); } catch (e) { return fail(`git ${a[0]}: ${(e.stderr || e.message).trim()}`); } };
if (git("status", "--porcelain")) fail("There is uncommitted work here. Commit it, look at it, then come back.");
git("fetch", "--quiet", "origin");
const [head, old] = [git("rev-parse", "HEAD"), git("rev-parse", "origin/main")];
if (git("merge-base", head, old) !== old) fail("main has moved since this branch left it. Merge origin/main here, look at the site again, then come back.");
if (head === old) console.log("main already holds this commit.");
else {
  git("push", "--quiet", "origin", `${head}:refs/heads/main`);
  console.log(`main: ${old.slice(0, 7)} -> ${head.slice(0, 7)}. Waiting for the site.`);
}

const get = async (p) => {
  const r = await fetch(`${site}${p}${p.includes("?") ? "&" : "?"}v=${head.slice(0, 7)}-${Date.now()}`, { redirect: "follow" }).catch((e) => ({ status: e.message, text: () => "" }));
  return { status: r.status, text: (await r.text()).replaceAll("\r\n", "\n") };
};
const bare = (text) => text.replace(/^\uFEFF/, ""); // index.html begins with a byte order mark, which fetch takes off
const until = Date.now() + 10 * 60_000;
for (;;) {
  const [front, page] = [await get("/"), await get("/hesap-silme")];
  if (page.status === 200 && page.text === bare(read(files.page)) && front.text === bare(html)) break;
  if (Date.now() > until) fail(`Ten minutes on, ${site} does not show this commit yet. Look at the repository's Pages build; what was pushed stays pushed.`);
  await new Promise((r) => setTimeout(r, 10_000));
}
const legal = (await get("/legal_texts")).text;
const rendered = (which, l) => { // the same headings, after Jekyll
  const order = [["terms", "tr"], ["privacy", "tr"], ["terms", "en"], ["privacy", "en"]];
  const parts = legal.split(/<h3[^>]*>/).slice(1);
  return ofHtml((parts[order.findIndex(([w, x]) => w === which && x === l)] ?? "").replace(/^[^<]*<\/h3>/, "").replace(/<h2[\s\S]*$/, "").replace(/<\/div>[\s\S]*$/, ""));
};
compare("live,", (await get("/")).text, (await get("/hesap-silme")).text, rendered);
for (const p of ["/style.css", "/script.js", "/assets/og-image.png"]) if ((await get(p)).status !== 200) problems.push(`live, ${p} does not answer`);
if ((await get("/yok-boyle-bir-sayfa")).status !== 404) problems.push("live, an unknown address does not answer 404");
if (problems.length) fail(`Live, but:\n- ${problems.join("\n- ")}`);
console.log(`Live and looked at: ${site}/ , ${site}/hesap-silme , ${site}/legal_texts\nThe way back: git revert --no-edit ${old.slice(0, 7)}..${head.slice(0, 7)} here, then git push origin HEAD:main.`);
