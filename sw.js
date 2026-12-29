// sw.js — Disciplan Service Worker (FEA-23)
const CACHE_FONTS='dc-fonts-v1';

const PRECACHE_URLS=[
  '/','/index.html','/manifest.json','/css/app.css',
  '/js/config.js','/js/constants.js','/js/helpers.js','/js/ui.js','/js/state.js',
  '/js/ai-categorize.js','/js/import-engine.js','/js/bank-feed.js','/js/payslip-parser.js','/js/wf-statement-parser.js','/js/linking.js','/js/reimburse-form.js','/js/split-queue.js',
  '/js/income-stmt.js','/js/portfolio.js','/js/ledger.js','/js/subscriptions.js','/js/entry.js',
  '/js/import-review.js','/js/import-batch.js','/js/import-flow.js','/js/balance-sheet.js','/js/tags.js','/js/cashback.js',
  '/js/monthly-checklist.js','/js/cross-year.js','/js/export.js','/js/ai-portal.js','/js/onboarding.js','/js/history.js',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'
];

// Cache key auto-derived from URL list — rotates whenever modules are added/removed,
// no manual SW_VERSION bump required.
function urlHash(arr){let h=5381;const s=arr.join(',');for(let i=0;i<s.length;i++)h=((h<<5)+h)^s.charCodeAt(i);return(h>>>0).toString(36)}
const CACHE_STATIC='dc-static-'+urlHash(PRECACHE_URLS);

const GFONTS_CSS='https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap';

self.addEventListener('install',event=>{
  event.waitUntil(
    caches.open(CACHE_STATIC).then(async cache=>{
      await cache.addAll(PRECACHE_URLS);
      try{
        const resp=await fetch(GFONTS_CSS);
        if(resp.ok){const fc=await caches.open(CACHE_FONTS);await fc.put(GFONTS_CSS,resp)}
      }catch(e){}
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate',event=>{
  event.waitUntil(
    caches.keys().then(keys=>
      Promise.all(keys.filter(k=>k.startsWith('dc-static-')&&k!==CACHE_STATIC).map(k=>caches.delete(k)))
    ).then(()=>self.clients.claim())
  );
});

// Identity of a response's content, read from headers only (never the body).
// Netlify sends ETag on every asset; Last-Modified/Content-Length cover other hosts.
function versionTag(resp){
  const h=resp.headers;
  return h.get('etag')||h.get('last-modified')||h.get('content-length')||null;
}

self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET')return;
  if(url.hostname.includes('supabase.co'))return;
  if(url.hostname.includes('anthropic.com'))return;

  // Google Fonts font files — cache-first
  if(url.hostname==='fonts.gstatic.com'){
    event.respondWith(
      caches.open(CACHE_FONTS).then(cache=>
        cache.match(event.request).then(cached=>{
          if(cached)return cached;
          return fetch(event.request).then(resp=>{if(resp.ok)cache.put(event.request,resp.clone());return resp});
        })
      )
    );
    return;
  }

  // Google Fonts CSS — stale-while-revalidate
  if(url.hostname==='fonts.googleapis.com'){
    event.respondWith(
      caches.open(CACHE_FONTS).then(cache=>
        cache.match(event.request).then(cached=>{
          const fp=fetch(event.request).then(resp=>{if(resp.ok)cache.put(event.request,resp.clone());return resp}).catch(()=>cached);
          return cached||fp;
        })
      )
    );
    return;
  }

  // CDN scripts — cache-first (versioned URLs)
  if(url.hostname==='cdn.jsdelivr.net'||url.hostname==='cdnjs.cloudflare.com'){
    event.respondWith(
      caches.match(event.request).then(cached=>{
        if(cached)return cached;
        return fetch(event.request).then(resp=>{
          if(resp.ok){const c=resp.clone();caches.open(CACHE_STATIC).then(cache=>cache.put(event.request,c))}
          return resp;
        });
      })
    );
    return;
  }

  // App shell + modules — stale-while-revalidate with update notification.
  // Freshness is compared via response headers, never bodies: the cached response
  // is handed to the page, so reading its body here would consume it twice
  // ("Response body is already used"). Headers are also ~700KB cheaper per load.
  if(url.origin===self.location.origin){
    event.respondWith(
      caches.open(CACHE_STATIC).then(cache=>
        cache.match(event.request).then(cached=>{
          const cachedTag=cached?versionTag(cached):null;
          const fp=fetch(event.request).then(resp=>{
            if(resp.ok){
              cache.put(event.request,resp.clone());
              const freshTag=versionTag(resp);
              if(cachedTag&&freshTag&&freshTag!==cachedTag){
                self.clients.matchAll().then(clients=>{
                  clients.forEach(c=>c.postMessage({type:'SW_UPDATE_AVAILABLE'}));
                });
              }
            }
            return resp;
          }).catch(()=>cached);
          return cached||fp;
        })
      )
    );
    return;
  }
});
