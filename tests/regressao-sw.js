// Teste do service worker do Afinador (sw.js) em Node, com stubs do ambiente
// de SW (self, caches, fetch). Verifica a correção do conflito R1: o activate
// só apaga caches com prefixo "afinador-" e NUNCA os caches dos outros apps.
// Uso: node tests/regressao-sw.js
// NÃO publicar: arquivo de desenvolvimento, não entra no SW.
"use strict";
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const swSrc = fs.readFileSync(path.join(__dirname, "..", "sw.js"), "utf8");
const CACHE_ATUAL = (swSrc.match(/afinador-elevart-v\d+/) || ["afinador-elevart-v?"])[0];

// ---------- stubs ----------
const cacheStore = new Map(); // nome -> Map(url -> "conteúdo")
function fakeCache(name) {
  if (!cacheStore.has(name)) cacheStore.set(name, new Map());
  const store = cacheStore.get(name);
  return {
    addAll: async (files) => { for (const f of files) store.set(f, "ok"); },
    match: async (req) => (store.has(req) ? { url: req } : undefined),
    put: async (req) => { store.set(req, "ok"); },
  };
}
const listeners = {};
const sandbox = {
  console,
  self: {
    skipWaiting: () => {},
    addEventListener: (type, fn) => { listeners[type] = fn; },
  },
  caches: {
    open: async (name) => fakeCache(name),
    keys: async () => [...cacheStore.keys()],
    delete: async (name) => cacheStore.delete(name),
    match: async (req) => {
      for (const store of cacheStore.values()) if (store.has(req)) return { url: req };
      return undefined;
    },
  },
  fetch: async () => ({ url: "network" }),
  Response: class { constructor() {} },
  listeners,
};
sandbox.self = sandbox.self;
vm.createContext(sandbox);

const testCode = `
const CACHE_ATUAL = ${JSON.stringify(CACHE_ATUAL)};
;(async function(){
const results = [];
function check(name, ok, detail) { results.push({ name, ok: !!ok, detail: detail === undefined ? "" : String(detail) }); }

// Estado inicial: cache do App Elevart + cache velho do afinador + outro cache.
await caches.open("elevart-app-v5").then(c => c.put("/app.html", "x"));
await caches.open("afinador-elevart-v3").then(c => c.put("/afinador.html", "x"));
await caches.open("outro-cache").then(c => c.put("/x", "x"));

// install: deve criar o cache atual com todos os arquivos (inclui os PNGs).
let installPromise = null;
listeners.install({ waitUntil: (p) => { installPromise = p; } });
await installPromise;
const keysAfterInstall = await caches.keys();
check("S1 install cria cache atual", keysAfterInstall.includes(CACHE_ATUAL), keysAfterInstall.join(","));
const v3 = await caches.open(CACHE_ATUAL);
check("S2 v4 tem os ícones PNG", (await v3.match("images/icon-afinador-192.png")) !== undefined && (await v3.match("images/icon-afinador-512.png")) !== undefined);
check("S3 v4 tem afinador.html e manifest", (await v3.match("afinador.html")) !== undefined && (await v3.match("manifest-afinador.json")) !== undefined);

// activate: apaga SÓ caches afinador-* antigos; preserva os demais.
let activatePromise = null;
listeners.activate({ waitUntil: (p) => { activatePromise = p; } });
await activatePromise;
const keysAfterActivate = await caches.keys();
check("S4 activate mantém elevart-app-v5 (R1)", keysAfterActivate.includes("elevart-app-v5"), keysAfterActivate.join(","));
check("S5 activate mantém outro-cache", keysAfterActivate.includes("outro-cache"), keysAfterActivate.join(","));
check("S6 activate apaga afinador-elevart-v3", !keysAfterActivate.includes("afinador-elevart-v3"), keysAfterActivate.join(","));
check("S7 activate mantém cache atual", keysAfterActivate.includes(CACHE_ATUAL), keysAfterActivate.join(","));

// fetch: responde do cache quando existe.
let responded = null;
listeners.fetch({ request: "afinador.html", respondWith: (p) => { responded = p; } });
const hit = await responded;
check("S8 fetch serve do cache", hit && hit.url === "afinador.html", JSON.stringify(hit));

globalThis.__results = results;
})();
`;
vm.runInContext(swSrc + "\n" + testCode, sandbox, { filename: "sw.js" });

// Aguarda o teste assíncrono terminar (ele é uma IIFE async).
(async () => {
  for (let i = 0; i < 100 && !sandbox.__results; i++) await new Promise(r => setTimeout(r, 50));
  const results = sandbox.__results || [];
  if (!results.length) { console.error("ERRO: teste não produziu resultados"); process.exit(2); }
  let fails = 0;
  for (const r of results) {
    console.log((r.ok ? "PASS" : "FAIL") + "  " + r.name + (r.detail ? "  [" + r.detail + "]" : ""));
    if (!r.ok) fails++;
  }
  console.log(`\n${results.length - fails}/${results.length} testes passaram.`);
  process.exit(fails ? 1 : 0);
})();
