// Public links only. No browser data is sent to the policy service.
import { next } from '@vercel/functions';

const ENDPOINT = 'https://server.shaharsolutions.com/_siteops/v1';
const CHECK = '/siteops-link-check';
const NO_CACHE = {
  'Cache-Control': 'private, no-store',
  'Vercel-CDN-Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff'
};
type Policy = { version: string; paused: Set<string> };
let policy: Policy | undefined;
let refreshAfter = 0;
let pending: Promise<void> | undefined;
let healthy = false;
const hash = async (text: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
};

async function refresh() {
  try {
    const res = await fetch(ENDPOINT, { cache:'no-store', redirect:'error', signal:AbortSignal.timeout(2000) });
    if (res.status !== 200 || !res.headers.get('content-type')?.startsWith('application/json')) {
      await res.body?.cancel();
      throw Error('No policy');
    }
    const {paused, version} = await res.json();
    if (!Array.isArray(paused) || paused.length > 4096 ||
      !paused.every(h => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h)) ||
      version !== await hash(paused.join(','))) throw Error('Invalid policy');
    policy = {version,paused:new Set(paused)};
    healthy = true;
    refreshAfter = Date.now()+3000;
  } catch {
    // Preserve known pauses. An empty worker cannot take down unrelated sites.
    healthy = false;
    refreshAfter = Date.now()+(policy ? 3000 : 15000);
  }
}

function normalize(path: string) {
  const parts: string[] = [];
  for (let i=0;i<3;i++) {
    const decoded = path.replace(/%([a-f0-9]{2})/gi,(encoded,hex) => parseInt(hex,16)<128?String.fromCharCode(parseInt(hex,16)):encoded);
    if (path === decoded) break;
    path = decoded;
  }
  for (const part of path.replace(/\\/g,'/').toLowerCase().split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return '/'+parts.join('/');
}

async function blocked(path: string) {
  if (!policy?.paused.size) return false;
  const {paused}=policy;
  let prefix='';
  for (const part of path.slice(1).split('/')) {
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(part)) break;
    prefix+='/'+part;
    if (prefix.length>180) break;
    if (paused.has(await hash(prefix))) return true;
  }
  return false;
}
const offline = '<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>הגישה לאתר הושהתה</title><style>body{margin:0;display:grid;place-items:center;min-height:100vh;text-align:center;background:#f6f7fb;color:#171d34;font:17px/1.5 Arial,sans-serif}main{padding:24px}h1{font-size:1.6rem}p{color:#565e78}</style><main><h1>הגישה לאתר הושהתה באופן זמני</h1><p>ניתן לנסות שוב מאוחר יותר.</p></main></html>';

export default async function middleware(request: Request) {
  const url = new URL(request.url);
  if (url.hostname !== 'shaharsolutions.com') return next();
  const path = normalize(url.pathname);
  if (!/^\/[a-z0-9][a-z0-9_-]*(\/|$)/.test(path) || /^\/(control|api|healthz)(\/|$)/.test(path)) return next();
  const check = path === CHECK;
  if (Date.now()>=refreshAfter || check) {
    if (!pending) pending=refresh().finally(()=>{pending=undefined});
    await pending;
  }
  if (check) return new Response(JSON.stringify({service:'siteops-v1',version:healthy?policy?.version:null}), {
    status:200,headers:{...NO_CACHE,'Content-Type':'application/json; charset=utf-8'}
  });
  if (await blocked(path)) return new Response(request.method==='HEAD'?null:offline,{
    status:503,headers:{...NO_CACHE,'Content-Type':'text/html; charset=utf-8','Retry-After':'300','X-SiteOps-Status':'paused'}
  });
  // An empty target for end-to-end tests. No customer data.
  if (path==='/siteops-smoke' || path.startsWith('/siteops-smoke/')) {
    return new Response(null,{status:204,headers:{...NO_CACHE,'X-SiteOps-Status':'open'}});
  }
  return next();
}
