// Site File Header
// File: sw.js
// Description: Service worker providing installability, runtime caching and an offline fallback.
// Copyright: (c) 2026 Indian Coin Information. All rights reserved.

"use strict";

// Bump VERSION to discard every cache created by an older worker.
const VERSION = "v2";
const SHELL_CACHE = "icp-shell-" + VERSION;
const PAGE_CACHE = "icp-pages-" + VERSION;
const ASSET_CACHE = "icp-assets-" + VERSION;
const IMAGE_CACHE = "icp-images-" + VERSION;
const CURRENT_CACHES = [SHELL_CACHE, PAGE_CACHE, ASSET_CACHE, IMAGE_CACHE];

const OFFLINE_URL = "/offline.html";
const SHELL_URLS = [
  OFFLINE_URL,
  "/manifest.json",
  "/images/icon.svg",
  "/images/app-icon-192.webp",
  "/images/app-icon-512.webp",
  "/images/app-icon-192.png",
  "/images/app-icon-512.png",
  "/images/apple-touch-icon.png",
  "/images/app-icon-maskable-512.webp"
];

// The image library is far too large to precache, so images are cached as they are viewed.
const MAX_ASSET_ENTRIES = 400;
const MAX_IMAGE_ENTRIES = 150;
const MAX_PAGE_ENTRIES = 80;

self.addEventListener("install", function(event)
{
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(function(cache)
      {
        return cache.addAll(SHELL_URLS);
      })
      .then(function()
      {
        return self.skipWaiting();
      })
  );
});

self.addEventListener("activate", function(event)
{
  event.waitUntil(
    caches.keys()
      .then(function(keys)
      {
        return Promise.all(keys
          .filter(function(key)
          {
            return key.indexOf("icp-") === 0 && CURRENT_CACHES.indexOf(key) === -1;
          })
          .map(function(key)
          {
            return caches.delete(key);
          }));
      })
      .then(function()
      {
        return self.clients.claim();
      })
  );
});

function trimCache(cacheName, maxEntries)
{
  return caches.open(cacheName).then(function(cache)
  {
    return cache.keys().then(function(keys)
    {
      if (keys.length <= maxEntries)
      {
        return null;
      }
      // Cache keys are returned oldest-first, so drop from the front.
      return Promise.all(keys.slice(0, keys.length - maxEntries).map(function(key)
      {
        return cache.delete(key);
      }));
    });
  });
}

function isCacheable(response)
{
  return response && response.status === 200 && response.type === "basic";
}

function networkFirstPage(request)
{
  return fetch(request)
    .then(function(response)
    {
      if (isCacheable(response))
      {
        const copy = response.clone();
        caches.open(PAGE_CACHE)
          .then(function(cache)
          {
            return cache.put(request, copy);
          })
          .then(function()
          {
            return trimCache(PAGE_CACHE, MAX_PAGE_ENTRIES);
          });
      }
      return response;
    })
    .catch(function()
    {
      return caches.match(request, { ignoreSearch: true }).then(function(cached)
      {
        return cached || caches.match(OFFLINE_URL);
      });
    });
}

function staleWhileRevalidate(request, cacheName, maxEntries)
{
  return caches.open(cacheName).then(function(cache)
  {
    return cache.match(request).then(function(cached)
    {
      const refresh = fetch(request)
        .then(function(response)
        {
          if (isCacheable(response))
          {
            cache.put(request, response.clone()).then(function()
            {
              return trimCache(cacheName, maxEntries);
            });
          }
          return response;
        })
        .catch(function()
        {
          return cached;
        });

      return cached || refresh;
    });
  });
}

function cacheFirst(request, cacheName, maxEntries)
{
  return caches.open(cacheName).then(function(cache)
  {
    return cache.match(request).then(function(cached)
    {
      if (cached)
      {
        return cached;
      }
      return fetch(request).then(function(response)
      {
        if (isCacheable(response))
        {
          cache.put(request, response.clone()).then(function()
          {
            return trimCache(cacheName, maxEntries);
          });
        }
        return response;
      });
    });
  });
}

self.addEventListener("fetch", function(event)
{
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("range"))
  {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin)
  {
    return;
  }

  if (request.mode === "navigate")
  {
    event.respondWith(networkFirstPage(request));
    return;
  }

  if (request.destination === "image")
  {
    event.respondWith(cacheFirst(request, IMAGE_CACHE, MAX_IMAGE_ENTRIES));
    return;
  }

  if (request.destination === "style" || request.destination === "script" ||
      request.destination === "font" || url.pathname.endsWith(".json") ||
      url.pathname.endsWith(".xml") || url.pathname.endsWith(".xsl"))
  {
    event.respondWith(staleWhileRevalidate(request, ASSET_CACHE, MAX_ASSET_ENTRIES));
  }
});
