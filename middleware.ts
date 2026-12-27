// Public link policy. All writes are derived from the fixed HTTPS origin.
// Never forward client-provided paths, headers or query parameters to storage.
import { next, getCache } from '@vercel/functions';
import { get, put } from '@vercel/blob';

const ENDPOINT = 'https://server.shaharsolutions.com/_siteops/v1';
const CHECK = '/siteops-link-check';
const CACHE_KEY = 'public-links-v2';
const FILENAME = 'siteops/shaharsolutions.com/policy-v2.json';
const NO_CACHE = {
  'Cache-Control': 'private, no-store',
  'Vercel-CDN-Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff'
};
type Snapshot = { version: string; paused: string[]; observed: number };
type Source = 'live' | 'blob' | 'cache' | 'memory' | 'release';
type Replica = 'blob' | 'cache' | 'release' | 'unconfirmed';
type Result = { data: Snapshot; source: Source; replica: Replica };
type Stored = {data: Snapshot; etag: string};
const release: Snapshot = {"version":"28f272ad43fde49264dd61a1b47eb18f0e05088cc41895c9b28805308040e6a1","paused":["189a5a04fbc26bb5907d919a32573885a0e4b9f2ba01dd8e8274b3e492bcf269"],"observed":1};
const hash = async (text: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
};

async function validate(value: unknown, observed?: number): Promise<Snapshot> {
  if (!value || typeof value !== 'object') throw Error('Missing snapshot');
  const doc = value as Snapshot;
  const {version,paused}=doc;
  const at=observed ?? doc.observed;
  if (!Number.isSafeInteger(at) || at<1 || at>Date.now()+60000 ||
      !Array.isArray(paused) || paused.length>4096 ||
      !paused.every(h => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h)) ||
      version !== await hash(paused.join(','))) throw Error('Invalid policy');
  return {version,paused,observed:at};
}

async function readOrigin(): Promise<Snapshot> {
  const started=Date.now();
  const res=await fetch(ENDPOINT,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(1850)});
  if (res.status !== 200 || !res.headers.get('content-type')?.startsWith('application/json')) {
    await res.body?.cancel();
    throw Error('No policy');
  }
  return validate(await res.json(),started);
}

const blobConfigured = () => !!(process.env.SITEOPS_BLOB_STORE_ID || process.env.BLOB_STORE_ID ||
  process.env.SITEOPS_BLOB_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN);
function blobOptions() {
  return {access:'private' as const, storeId: process.env.SITEOPS_BLOB_STORE_ID || process.env.BLOB_STORE_ID,
    token:process.env.SITEOPS_BLOB_READ_WRITE_TOKEN || undefined, abortSignal:AbortSignal.timeout(950)};
}

async function readBlob(): Promise<Stored|null> {
  const file=await get(FILENAME,{...blobOptions(),useCache:false});
  if (!file) return null;
  if (file.statusCode!==200 || !file.blob.etag || file.blob.size>350000) throw Error('Invalid stored object');
  return {data:await validate(await new Response(file.stream).json()),etag:file.blob.etag};
}

async function cacheRead(): Promise<Snapshot|null> {
  try { return await validate(await getCache({namespace:'siteops'}).get(CACHE_KEY)); }
  catch { return null; }
}
async function cacheWrite(data: Snapshot) {
  try {
    const old=await cacheRead();
    if (old && old.observed>data.observed) return old.version===data.version;
    if (old?.version!==data.version) {
      await getCache({namespace:'siteops'}).set(CACHE_KEY,data,{name:'SiteOps public link policy'});
      return (await cacheRead())?.version===data.version;
    }
    return true;
  } catch { return false; }
}

// A fresh verification runs after every toggle on Hetzner. Read the ETag BEFORE
// the remote policy, so an earlier request cannot roll back a later write.
async function replicate(data:Snapshot, before:Stored|null|undefined):Promise<Replica> {
  if (before!==undefined) {
    try {
      if (before?.data.version!==data.version) {
        await put(FILENAME,JSON.stringify(data),{...blobOptions(),addRandomSuffix:false,
          contentType:'application/json',...(before ? {ifMatch:before.etag} : {allowOverwrite:false})});
      }
      if (before?.data.version===data.version || (await readBlob())?.data.version===data.version) {
        await cacheWrite(data);
        return 'blob';
      }
    } catch {
      // On an ETag conflict only accept a concurrent write of the same state.
      try {
        if ((await readBlob())?.data.version===data.version) return 'blob';
      } catch { /* Unconfirmed. Never write a stale result back unconditionally. */ }
    }
    return 'unconfirmed';
  }
  if (await cacheWrite(data)) return 'cache';
  return data.version===release.version ? 'release' : 'unconfirmed';
}

// This code path never asks Hetzner. A valid empty paused list is a real
// resumption and must REPLACE the old list, not merge with it.
async function recover(memory?: Snapshot):Promise<Result> {
  if (blobConfigured()) {
    try {
      const saved=await readBlob();
      if (saved) return {data:saved.data,source:'blob',replica:'blob'};
    } catch { /* Independent regional cache and release fallback remain. */ }
  }
  const cached=await cacheRead();
  if (cached && (!memory || cached.observed>=memory.observed))
    return {data:cached,source:'cache',replica:'cache'};
  if (memory) return {data:memory,source:'memory',replica:'unconfirmed'};
  return {data:release,source:'release',replica:'release'};
}

let memory: Snapshot|undefined;
let refreshAfter=0;
let pending: Promise<Result>|undefined;
let current: Result|undefined;
let generation=0;
async function refresh(verify:boolean):Promise<Result> {
  const ticket=++generation;
  const durable=blobConfigured();
  let before:Stored|null|undefined;
  if (verify && durable) before=await readBlob().catch(()=>undefined);
  let result:Result;
  try {
    const data=await readOrigin();
    let replica:Replica='unconfirmed';
    if (verify && ticket===generation) {
      replica=await replicate(data,before);
    } else if (!verify && ticket===generation && memory?.version!==data.version) {
      // Warm each region on first contact and after a policy change.
      await cacheWrite(data);
    }
    result={data,source:'live',replica};
  } catch {
    result=await recover(memory);
  }
  if (ticket===generation) {
    current=result;
    if (result.source!=='release') memory=result.data;
    refreshAfter=Date.now()+(result.source==='live'?3000:5000);
  }
  return result;
}

async function active():Promise<Result> {
  if (current && Date.now()<refreshAfter) return current;
  if (!pending) pending=refresh(false);
  const running=pending;
  try { await running; }
  finally { if (pending===running) pending=undefined; }
  return current ?? await recover(memory);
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

async function blocked(path: string, policy: Snapshot) {
  if (!policy.paused.length) return false;
  const paused=new Set(policy.paused);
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
  if (path===CHECK) {
    // A read-only cold recovery probe exercises the real fallback without
    // changing policy, introducing a visitor override or touching Hetzner.
    if (url.searchParams.get('mode')==='recovery') {
      const {data,source}=await recover();
      return Response.json({service:'siteops-v1',version:data.version,source,paused:data.paused.length},
        {headers:NO_CACHE});
    }
    const verification=refresh(true);
    pending=verification;
    const {source,replica,data}=await verification.finally(()=>{
      if (pending===verification) pending=undefined;
    });
    const confirmed=source==='live' && (blobConfigured()?replica==='blob':replica!=='unconfirmed');
    // Keep the exact JSON contract of the installed Python verifier.
    return Response.json({service:'siteops-v1',version:confirmed?data.version:null},{
      headers:{...NO_CACHE,'X-SiteOps-Source':source,'X-SiteOps-Replica':replica}
    });
  }
  const {data}=await active();
  // The original address and Zaznu serve the same site. Respect a pause on either route.
  const other = path.replace(/^\/(triply|zaznu)(?=\/|$)/, (_, slug) => slug === 'triply' ? '/zaznu' : '/triply');
  if (await blocked(path,data) || (other !== path && await blocked(other,data))) return new Response(request.method==='HEAD'?null:offline,{
    status:503,headers:{...NO_CACHE,'Content-Type':'text/html; charset=utf-8','Retry-After':'300','X-SiteOps-Status':'paused'}
  });
  // An empty target for end-to-end tests. No customer data.
  if (path==='/siteops-smoke' || path.startsWith('/siteops-smoke/')) {
    return new Response(null,{status:204,headers:{...NO_CACHE,'X-SiteOps-Status':'open'}});
  }
  return next();
}
