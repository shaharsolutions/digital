const crypto = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');

const ORIGIN = 'https://shaharsolutions.com';
const FORM_PATH = '/zamirdogs';
const GOOGLE_LOGIN = 'https://script.google.com/macros/s/AKfycbzBGmoRP_Ftlj7cH2lr1bn9dDF_z7nfJ0YfiIsaVZCBJkdHhuOFwt-8xh5LYk6qFsN-hw/exec';
const SESSION_COOKIE = '__Host-zamir-session';
const LOGIN_COOKIE = '__Host-zamir-login';
const GUEST_COOKIE = '__Host-zamir-intake';
const METHODS = new Set([
  'beginZamirSigning', 'sealZamirSignature', 'resumeZamirStaff', 'unlockZamirStaff',
  'submitZamirInternalIntake', 'prepareAttachment',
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
  a{display:inline-flex;min-height:46px;align-items:center;padding:9px 15px;border-radius:9px;background:#204c3b;color:#fff;font-weight:700;text-decoration:none}
  a:hover{background:#173d2e}
  a:focus-visible{outline:3px solid #639777;outline-offset:3px}
</style></head>
<body><main><header><p>פנסיון משפחתי זמיר</p><h1>${title}</h1></header>
<section><p>${text}</p>${signIn ? `<a id="google-sign-in" href="${origin}${FORM_PATH}?session=start">כניסה עם חשבון Google</a>
<p id="sign-in-status" role="status" style="margin:12px 0 0"></p>` : ''}${footer}</section>
</main>${signIn ? SIGN_IN_SCRIPT : ''}</body></html>`;
}

function createZamirHandler({
  origin = ORIGIN,
  loginUrl = GOOGLE_LOGIN,
  relayUrl = process.env.ZAMIR_RELAY_URL,
  guestKey = process.env.ZAMIR_TEMP_INTAKE_KEY,
  request = globalThis.fetch,
} = {}) {
  const validRelay = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(relayUrl || '');
  const allowedHost = new URL(origin).host;
  const guestEnabled = /^[a-f0-9]{64}$/.test(guestKey || '');
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' blob: data:; frame-src blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; connect-src 'self' https://script.google.com https://script.googleusercontent.com");
    const action = req.query?.session;
    const session = getCookie(req, SESSION_COOKIE);
    const guestId = getCookie(req, GUEST_COOKIE);
    const guestIdentity = id => ({
      guest: 'guest:' + crypto.createHmac('sha256', guestKey).update(id).digest('hex'), guestKey,
    });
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
        const {session: value, maxAge} = reply.data || {};
        if (reply.status === 200 && /^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(value || '') &&
            Number.isSafeInteger(maxAge) && maxAge > 0 && maxAge <= 14400) {
          res.setHeader('Set-Cookie', [clearLogin, secureCookie(SESSION_COOKIE, value, maxAge)]);
          if (popup) {
            const footer = '<a href="/zamirdogs">פתיחת טופס הקליטה</a><script>window.close()</script>';
            return sendPage(200, page('החשבון אומת', 'טופס הקליטה זמין באתר פנסיון זמיר.', false, origin, footer));
          }
          return redirect(FORM_PATH);
        }
        return sendPage(401, page('הכניסה לא הושלמה', 'אישור הכניסה פג או שהחשבון אינו מורשה.', true, origin));
      }
      if (req.method === 'POST' && action === 'out') {
        res.setHeader('Set-Cookie', secureCookie(SESSION_COOKIE, '', 0));
        return redirect(FORM_PATH);
      }
      if (req.method === 'GET') {
        let reply = session ? await relay({action: 'page', session}) : {status: 401};
        const cookies = [];
        const guest = reply.status === 401 && guestEnabled;
        if (reply.status === 401 && session) cookies.push(secureCookie(SESSION_COOKIE, '', 0));
        if (guest) {
          const id = /^[a-f0-9]{64}$/.test(guestId) ? guestId : crypto.randomBytes(32).toString('hex');
          reply = await relay({action: 'page', ...guestIdentity(id)});
          if (reply.status !== 200) throw new Error('Temporary intake unavailable');
          cookies.push(secureCookie(GUEST_COOKIE, id, 14400));
        }
        if (cookies.length) res.setHeader('Set-Cookie', cookies);
        if (reply.status === 401) return signIn();
        if (reply.status !== 200 || !reply.data) throw new Error('Page unavailable');
        res.setHeader('Referrer-Policy', 'same-origin');
        const configuration = JSON.stringify({...reply.data, hosted: true, guest, uploadUrl: relayUrl}).replace(/</g, '\\u003c');
        return sendPage(200, TEMPLATE.replace('href="./favicon.png"', 'href="/zamirdogs/favicon.png"')
          .replace('/* FORM_CONFIGURATION */ null', () => configuration));
      }
      if (req.method !== 'POST') return res.status(405).end();
      const guest = !session && guestEnabled && /^[a-f0-9]{64}$/.test(guestId);
      if (!session && !guest) return res.status(401).json({error: 'יש לרענן את הדף כדי לפתוח את הטופס מחדש.'});
      const input = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      if (!METHODS.has(input?.method) || !Array.isArray(input.args) || input.args.length > 3 ||
          Buffer.byteLength(JSON.stringify(input.args)) > 500 * 1024) {
        return res.status(400).json({error: 'לא ניתן להשלים את הפעולה.'});
      }
      if (input.method === 'beginZamirSigning' || input.method === 'submitZamirInternalIntake') {
        const field = n => String(input.args[0]?.['question-' + n] ?? '').trim();
        const start = field(21), end = field(23), from = field(22), until = field(24);
        if (start && end && end < start)
          return res.status(200).json({field: 'question-23', error: 'תאריך העזיבה לא יכול להיות לפני תאריך ההגעה.'});
        if (start && end === start && from && until && until < from)
          return res.status(200).json({field: 'question-24', error: 'באותו יום שעת העזיבה לא יכולה להיות לפני שעת ההגעה.'});
      }
      const identity = guest ? guestIdentity(guestId) : {session};
      const reply = await relay({action: 'rpc', ...identity, method: input.method, args: input.args});
      if (reply.status === 401) return res.status(401).json({error: 'הכניסה לצוות נדרשת. רעננו את הדף כדי להתחבר.'});
      return res.status(reply.status === 200 ? 200 : 400).json(reply.data || {error: reply.error});
    } catch (_) {
      if (req.method !== 'GET') return res.status(503).json({error: 'החיבור למערכת אינו זמין כרגע. נסו שוב.'});
      return sendPage(503, page('הקליטה אינה זמינה כעת', 'נסו לפתוח את הטופס שוב בעוד רגע.', false, origin));
    }
  };
}

module.exports = createZamirHandler();
module.exports.createZamirHandler = createZamirHandler;
