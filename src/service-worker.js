// Lets the installed app open when its server isn't running. The server always goes
// first: these copies are only used when it doesn't answer, so that neither a new
// build nor npm run dev ever shows old code.
//
// server/pwa.ts fills in the names of the built files.
const FILES = __FILES__
const CACHE = "app-__VERSION__"

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)))
  self.skipWaiting()
})

async function deleteOldCaches() {
  const names = await caches.keys()
  const old = names.filter((name) => name.startsWith("app-") && name !== CACHE)
  await Promise.all(old.map((name) => caches.delete(name)))
  await self.clients.claim()
}

self.addEventListener("activate", (event) => event.waitUntil(deleteOldCaches()))

self.addEventListener("fetch", (event) => {
  const { request } = event
  const { origin, pathname } = new URL(request.url)
  if (request.method !== "GET" || origin !== self.location.origin) return

  // Every page of the app is the same file. Anything else, like the files of a
  // project, never comes from here.
  const file = request.mode === "navigate" ? "/" : pathname
  if (!FILES.includes(file)) return
  event.respondWith(
    fetch(request).catch(
      async () => (await caches.match(file)) ?? Response.error()
    )
  )
})
