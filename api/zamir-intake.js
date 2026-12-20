const crypto = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');

const ORIGIN = 'https://shaharsolutions.com';
const FORM_PATH = '/zamirdogs';
// The Apps Script endpoint is public routing metadata. The relay authenticates every staff request.
const STAFF_RELAY = 'https://script.google.com/macros/s/AKfycbzR46l7EVEpPlMdPlZ-rcqlih9JJnxrrX1ODfr21bhCCiQ_pBRoQWl1jcQm217BRlk3/exec';
const GOOGLE_LOGIN = 'https://script.google.com/macros/s/AKfycbzBGmoRP_Ftlj7cH2lr1bn9dDF_z7nfJ0YfiIsaVZCBJkdHhuOFwt-8xh5LYk6qFsN-hw/exec';
const SESSION_COOKIE = '__Host-zamir-session';
const LOGIN_COOKIE = '__Host-zamir-login';
const METHODS = new Set([
  'getZamirStaffRecord', 'searchZamirStaffRecords', 'saveZamirStaffRecord', 'prepareZamirStaffAttachment',
]);
const TEMPLATE = readFileSync(join(__dirname, '_lib', 'zamir-intake-template.html'), 'utf8');

function getCookie(req, name) {
  const cookies = String(req.headers.cookie || '').split(';').map(cookie => cookie.trim());
  return cookies.find(cookie => cookie.startsWith(name + '='))?.slice(name.length + 1) || '';
}

function secureCookie(name, value, maxAge) {
  return name + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + maxAge;
}

const SIGN_IN_SCRIPT = `<script>
  const form = document.getElementById('staff-code-sign-in');
  form.action += window.location.hash;
  const link = document.getElementById('google-sign-in');
  const status = document.getElementById('sign-in-status');
  let generation = 0;
  link.addEventListener('click', event => {
    const url = new URL(link.href);
    url.searchParams.set('window', '1');
    const popup = window.open(url, 'zamir-google-sign-in', 'popup,width=540,height=700');
    if (!popup) return;
    event.preventDefault();
    const active = ++generation;
    const deadline = Date.now() + 5 * 60 * 1000;
    status.textContent = 'לאחר האימות בחלון שנפתח, הטופס יוצג כאן.';
    async function check() {
      if (generation !== active) return;
      if (Date.now() > deadline) {
        status.textContent = 'אפשר לפתוח שוב את חלון הכניסה.';
        return;
      }
      try {
        const response = await fetch('/zamirdogs?session=check', {cache: 'no-store'});
        if (response.ok && (await response.json()).signedIn) {
          window.location.replace('/zamirdogs');
          return;
        }
      } catch (_) {}
      setTimeout(check, 1700);
    }
    check();
  });
</script>`;

function page(title, text, signIn, origin, footer = '') {
  return `<!doctype html>
<html lang="he" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${title} | פנסיון משפחתי זמיר</title>
<link rel="icon" href="/zamirdogs/favicon.png">
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#f4f7f4;color:#172e25;font-family:Arial,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
  main{width:min(100% - 32px,560px);margin:clamp(24px,12vh,108px) auto;background:#fff;border:1px solid #d2dfd8;border-radius:20px;overflow:hidden}
  header{padding:24px clamp(18px,6vw,32px);background:#204c3b;color:white}
  header p{margin:0 0 8px;color:#e0ede5}
  h1{margin:0;font-size:clamp(1.65rem,5vw,2.2rem);text-wrap:balance}
  section{padding:24px clamp(18px,6vw,32px)}
  section p{line-height:1.6;margin:0 0 16px;text-wrap:pretty}
  form{display:grid;gap:8px;margin-bottom:16px}
  input{min-width:0;min-height:46px;padding:9px 12px;border:1px solid #779087;border-radius:9px;font:inherit}
  a,button{display:inline-flex;width:fit-content;min-height:46px;align-items:center;padding:9px 15px;border:0;border-radius:9px;background:#204c3b;color:#fff;font:inherit;font-weight:700;text-decoration:none;cursor:pointer}
  a:hover,button:hover{background:#173d2e}
  a:focus-visible,button:focus-visible,input:focus-visible{outline:3px solid #639777;outline-offset:3px}
</style></head>
<body><main><header><p>פנסיון משפחתי זמיר</p><h1>${title}</h1></header>
<section><p>${text}</p>${signIn ? `<form id="staff-code-sign-in" method="post" action="${FORM_PATH}?session=staff-code">
<label for="staff-code">קוד צוות</label>
<input id="staff-code" name="code" type="password" autocomplete="current-password" dir="ltr" maxlength="32" required>
<button type="submit">כניסה עם קוד צוות</button>
</form><a id="google-sign-in" href="${origin}${FORM_PATH}?session=start">כניסה עם חשבון Google</a>
<p id="sign-in-status" role="status" style="margin:12px 0 0"></p>` : ''}${footer}</section>
</main>${signIn ? SIGN_IN_SCRIPT : ''}</body></html>`;
}

function createZamirHandler({
  origin = process.env.ZAMIR_SITE_ORIGIN || ORIGIN,
  loginUrl = process.env.ZAMIR_GOOGLE_LOGIN_URL || GOOGLE_LOGIN,
  relayUrl = process.env.ZAMIR_STAFF_RELAY_URL || (origin === ORIGIN ? STAFF_RELAY : process.env.ZAMIR_RELAY_URL),
  request = globalThis.fetch,
} = {}) {
  const googleDeployment = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;
  const validRelay = googleDeployment.test(relayUrl || '') && googleDeployment.test(loginUrl);
  const allowedHost = new URL(origin).host;
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' blob: data:; frame-src blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; connect-src 'self' https://script.google.com https://script.googleusercontent.com");
    const action = req.query?.session;
    const session = getCookie(req, SESSION_COOKIE);
    const sendPage = (status, content) => res.status(status).setHeader('Content-Type', 'text/html; charset=utf-8').send(content);
    const signIn = () => sendPage(200, page('קליטת אורחים', 'הכניסה מיועדת לצוות הפנסיון בלבד.', true, origin));
    const redirect = destination => res.status(303).setHeader('Location', destination).end();
    const relay = async message => {
      if (!validRelay) throw new Error('Missing relay configuration');
      const response = await request(relayUrl, {
        method: 'POST', headers: {'Content-Type': 'text/plain;charset=UTF-8'}, body: JSON.stringify(message),
        signal: AbortSignal.timeout(45000),
      });
      if (!response.ok) throw new Error('Relay unavailable');
      return response.json();
    };
    const getSession = reply => {
      const {session: value, maxAge} = reply.data || {};
      return reply.status === 200 && /^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(value || '') &&
        Number.isSafeInteger(maxAge) && maxAge > 0 && maxAge <= 14400 ? secureCookie(SESSION_COOKIE, value, maxAge) : '';
    };

    if (req.headers.host !== allowedHost) return redirect(origin + FORM_PATH);
    const requestOrigin = req.headers.origin;
    // A browser can omit Origin on same-origin submissions under a strict referrer policy.
    const sameOrigin = requestOrigin === origin ||
      ((!requestOrigin || requestOrigin === 'null') && req.headers['sec-fetch-site'] === 'same-origin');
    if (req.method === 'POST' && !sameOrigin) {
      return res.status(403).json({error: 'הגישה לצוות פנסיון זמיר בלבד.'});
    }
    try {
      if (req.method === 'GET' && action === 'check') return res.status(200).json({signedIn: Boolean(session)});
      if (req.method === 'GET' && action === 'start') {
        if (!validRelay) return sendPage(503, page('הקליטה אינה זמינה כעת', 'נסו לפתוח את הטופס שוב בעוד רגע.', false, origin));
        const verifier = crypto.randomBytes(32).toString('hex');
        const challenge = crypto.createHash('sha256').update(verifier).digest('hex');
        res.setHeader('Set-Cookie', secureCookie(LOGIN_COOKIE, (req.query.window === '1' ? 'p' : 't') + verifier, 600));
        const link = new URL(loginUrl);
        link.search = new URLSearchParams({site: 'signin', challenge});
        return redirect(link.href);
      }
      if (req.method === 'GET' && action === 'return') {
        const code = req.query?.code;
        const pendingLogin = getCookie(req, LOGIN_COOKIE);
        const popup = pendingLogin.startsWith('p');
        const verifier = pendingLogin.replace(/^[pt]/, '');
        const clearLogin = secureCookie(LOGIN_COOKIE, '', 0);
        res.setHeader('Set-Cookie', clearLogin);
        if (typeof code !== 'string' || !/^[a-f0-9]{64}$/.test(code) || !/^[a-f0-9]{64}$/.test(verifier)) {
          return redirect(FORM_PATH);
        }
        const reply = await relay({action: 'exchange', code, verifier});
        const signedIn = getSession(reply);
        if (signedIn) {
          res.setHeader('Set-Cookie', [clearLogin, signedIn]);
          if (popup) {
            const footer = '<a href="/zamirdogs">פתיחת טופס הקליטה</a><script>window.close()</script>';
            return sendPage(200, page('החשבון אומת', 'טופס הקליטה זמין באתר פנסיון זמיר.', false, origin, footer));
          }
          return redirect(FORM_PATH);
        }
        return sendPage(401, page('הכניסה לא הושלמה', 'אישור הכניסה פג או שהחשבון אינו מורשה.', true, origin));
      }
      if (req.method === 'POST' && action === 'staff-code') {
        const code = typeof req.body === 'string' ? new URLSearchParams(req.body).get('code') : req.body?.code;
        const normalized = typeof code === 'string' ? code.trim().toLowerCase() : '';
        if (/^[a-f0-9]{32}$/.test(normalized)) {
          const reply = await relay({action: 'staff-code', code: normalized});
          const signedIn = getSession(reply);
          if (signedIn) {
            res.setHeader('Set-Cookie', signedIn);
            return redirect(FORM_PATH);
          }
          if (reply.status !== 401) throw new Error('Staff code sign-in unavailable');
        }
        return sendPage(401, page('הכניסה לא הושלמה', 'קוד הצוות לא התקבל. בדקו את הקוד ונסו שוב.', true, origin));
      }
      if (req.method === 'POST' && action === 'out') {
        res.setHeader('Set-Cookie', secureCookie(SESSION_COOKIE, '', 0));
        return redirect(FORM_PATH);
      }
      if (req.method === 'GET') {
        const reply = session ? await relay({action: 'page', session}) : {status: 401};
        if (reply.status === 401) {
          if (session) res.setHeader('Set-Cookie', secureCookie(SESSION_COOKIE, '', 0));
          return signIn();
        }
        if (reply.status !== 200 || reply.data?.protocol !== 2) throw new Error('Page unavailable');
        res.setHeader('Referrer-Policy', 'same-origin');
        const configuration = JSON.stringify({...reply.data, hosted: true, uploadUrl: relayUrl}).replace(/</g, '\\u003c');
        return sendPage(200, TEMPLATE.replace('href="./favicon.png"', 'href="/zamirdogs/favicon.png"')
          .replace('/* FORM_CONFIGURATION */ null', () => configuration));
      }
      if (req.method !== 'POST') return res.status(405).end();
      if (!session) return res.status(401).json({error: 'יש לרענן את הדף כדי לפתוח את הטופס מחדש.'});
      const input = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      if (!METHODS.has(input?.method) || !Array.isArray(input.args) || input.args.length > 2 ||
          Buffer.byteLength(JSON.stringify(input.args)) > 500 * 1024) {
        return res.status(400).json({error: 'לא ניתן להשלים את הפעולה.'});
      }
      const reply = await relay({action: 'rpc', session, method: input.method, args: input.args});
      if (reply.status === 401) return res.status(401).json({error: 'הכניסה לצוות נדרשת. רעננו את הדף כדי להתחבר.'});
      return res.status(reply.status === 200 ? 200 : 400).json(reply.data || {error: reply.error});
    } catch (_) {
      if (action === 'staff-code') return sendPage(503, page('הכניסה אינה זמינה כעת', 'נסו שוב בעוד רגע.', true, origin));
      if (req.method !== 'GET') return res.status(503).json({error: 'החיבור למערכת אינו זמין כרגע. נסו שוב.'});
      return sendPage(503, page('הקליטה אינה זמינה כעת', 'נסו לפתוח את הטופס שוב בעוד רגע.', false, origin));
    }
  };
}

module.exports = createZamirHandler();
module.exports.createZamirHandler = createZamirHandler;
