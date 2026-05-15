const CACHE_NAME = "cashflow-pro-v2";
const urlsToCache = [
  "/",
  "/index.html",
  "/style.css",
  "/script.js",
  "/firebase.js",
  "/manifest.json",
  "/icon-192.png",
  "/icon-512.png"
];

// Install event - cache essential files
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(urlsToCache);
    })
  );
  self.skipWaiting();
});

// Fetch event - ONLY cache your own files, NOT Firebase
self.addEventListener("fetch", (event) => {
  const url = event.request.url;
  
  // 🔥 IMPORTANT: Don't intercept Firebase or Google API requests
  if (url.includes("firebase") || 
      url.includes("googleapis") || 
      url.includes("gstatic.com") ||
      url.includes("firestore")) {
    // Let these requests go directly to the network
    return;
  }
  
  event.respondWith(
    caches.match(event.request).then((response) => {
      return response || fetch(event.request);
    })
  );
});

// Activate event - clean up old caches
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache !== CACHE_NAME) {
            return caches.delete(cache);
          }
        })
      );
    })
  );
  self.clients.claim();
});