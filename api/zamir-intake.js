const crypto = require('node:crypto');
const {signingError} = require('./_lib/zamir-signature');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');

const ORIGIN = 'https://shaharsolutions.com';
const FORM_PATH = '/zamirdogs';
// The relay verifies staff sessions and limits public tokens to their own intake.
const STAFF_RELAY = 'https://script.google.com/macros/s/AKfycbzR46l7EVEpPlMdPlZ-rcqlih9JJnxrrX1ODfr21bhCCiQ_pBRoQWl1jcQm217BRlk3/exec';
const GOOGLE_LOGIN = 'https://script.google.com/macros/s/AKfycbzBGmoRP_Ftlj7cH2lr1bn9dDF_z7nfJ0YfiIsaVZCBJkdHhuOFwt-8xh5LYk6qFsN-hw/exec';
const SESSION_COOKIE = '__Host-zamir-session';
const LOGIN_COOKIE = '__Host-zamir-login';
const recordId = value => typeof value === 'string' && /^(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|forms-\d{1,9})$/i.test(value) ? value : '';
const METHODS = new Set([
  'getZamirStaffRecord', 'searchZamirStaffRecords', 'saveZamirStaffRecord', 'prepareZamirStaffAttachment', 'approveZamirPublicRecord', 'saveZamirDeclaration',
  'manageZamirStaff',
]);
const PUBLIC_METHODS = new Set(['saveZamirStaffRecord', 'prepareZamirStaffAttachment']);
const TEMPLATE = readFileSync(join(__dirname, '_lib', 'zamir-intake-template.html'), 'utf8');

function getCookie(req, name) {
  const cookies = String(req.headers.cookie || '').split(';').map(cookie => cookie.trim());
  return cookies.find(cookie => cookie.startsWith(name + '='))?.slice(name.length + 1) || '';
}

function secureCookie(name, value, maxAge) {
  return name + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + maxAge;
}

function page(title, text, footer = '') {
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
<section><p>${text}</p>${footer}</section>
</main></body></html>`;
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
        if (!validRelay) throw new Error('Missing relay configuration');
        const verifier = crypto.randomBytes(32).toString('hex');
        const challenge = crypto.createHash('sha256').update(verifier).digest('hex');
        // Keep the requested destination alongside the existing login challenge.
        // It grants no access. Record reads still require a staff session.
        const target = recordId(req.query.form);
        const state = (req.query.window === '1' ? 'p' : 't') + verifier + (target ? '.' + target : '');
        res.setHeader('Set-Cookie', secureCookie(LOGIN_COOKIE, state, 600));
        const link = new URL(loginUrl);
        link.search = new URLSearchParams({site: 'signin', challenge});
        return redirect(link.href);
      }
      if (req.method === 'GET' && action === 'return') {
        const code = req.query?.code;
        const pendingLogin = getCookie(req, LOGIN_COOKIE);
        const popup = pendingLogin.startsWith('p');
        const [verifier, requested] = pendingLogin.replace(/^[pt]/, '').split('.');
        const target = recordId(requested);
        const destination = FORM_PATH + (target ? '#form=' + encodeURIComponent(target) : '');
        const retryUrl = FORM_PATH + '?session=start' + (target ? '&amp;form=' + encodeURIComponent(target) : '');
        const clearLogin = secureCookie(LOGIN_COOKIE, '', 0);
        res.setHeader('Set-Cookie', clearLogin);
        if (typeof code !== 'string' || !/^[a-f0-9]{64}$/.test(code) || !/^[a-f0-9]{64}$/.test(verifier)) {
          return redirect(destination);
        }
        const reply = await relay({action: 'exchange', code, verifier});
        const signedIn = getSession(reply);
        if (signedIn) {
          res.setHeader('Set-Cookie', [clearLogin, signedIn]);
          if (popup) {
            const footer = '<a href="/zamirdogs">פתיחת הסכם קבלת אורחים</a><script>window.close()</script>';
            return sendPage(200, page('החשבון אומת', 'הסכם קבלת אורחים זמין באתר פנסיון זמיר.', footer));
          }
          return redirect(destination);
        }
        return sendPage(401, page('הכניסה לצוות לא הושלמה', 'אישור הכניסה פג או שהחשבון אינו מורשה.',
          '<a href="' + retryUrl + '">כניסה לצוות</a> <a href="' + destination + '">חזרה להסכם קבלת אורחים</a>'));
      }
      if (req.method === 'POST' && action === 'out') {
        res.setHeader('Set-Cookie', secureCookie(SESSION_COOKIE, '', 0));
        return redirect(FORM_PATH);
      }
      if (req.method === 'GET') {
        let reply = session ? await relay({action: 'page', session}) : {status: 401};
        if (reply.status === 401) {
          if (session) res.setHeader('Set-Cookie', secureCookie(SESSION_COOKIE, '', 0));
          reply = await relay({action: 'guest-page'});
          if (!reply.data?.publicForm || !reply.data.publicToken || !reply.data.requestId) throw new Error('Public intake unavailable');
        }
        if (reply.status !== 200 || reply.data?.protocol !== 2) throw new Error('Page unavailable');
        res.setHeader('Referrer-Policy', 'same-origin');
        const configuration = JSON.stringify({...reply.data, hosted: true, uploadUrl: relayUrl}).replace(/</g, '\\u003c');
        return sendPage(200, TEMPLATE.replace('href="./favicon.png"', 'href="/zamirdogs/favicon.png"')
          .replace('/* FORM_CONFIGURATION */ null', () => configuration));
      }
      if (req.method !== 'POST') return res.status(405).end();
      const input = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      const methods = input?.publicToken || !session ? PUBLIC_METHODS : METHODS;
      const form = input?.args?.[0];
      // Keep the larger allowance scoped to the signed intake RPC. Leave room for relay credentials.
      const sizeLimit = input?.method === 'saveZamirStaffRecord' && form?.fastAction === 'accept' &&
        form.deferFiling === true && !form.id && !form.revision ? 2032 * 1024 : 500 * 1024;
      if (!methods.has(input?.method) || !Array.isArray(input.args) || input.args.length > 2 ||
          Buffer.byteLength(JSON.stringify(input.args)) > sizeLimit) {
        return res.status(!session || input?.publicToken ? 401 : 400).json({error: 'לא ניתן להשלים את הפעולה.'});
      }
      const {method, args, publicToken} = input;
      if (!session && !publicToken) return res.status(401).json({error: 'יש לרענן את הדף כדי לפתוח את הטופס מחדש.'});
      if (method === 'saveZamirStaffRecord') {
        // Edits keep the original signature. Queue continuations use the already
        // accepted request. A supplied PDF snapshot must also carry a valid signature.
        const editing = session && !publicToken && typeof form?.id === 'string' && form.id.trim() &&
          typeof form.revision === 'string' && form.revision.trim() && !form.fastAction;
        const continuation = form?.fastAction === 'pdf' || form?.fastAction === 'file';
        if (!editing && (!continuation || form.snapshot != null)) {
          const failure = signingError(continuation ? form.snapshot.signature : form?.signature);
          if (failure) return res.status(400).json(failure);
        }
      }
      const reply = publicToken ? await relay({action: 'guest-rpc', token: publicToken, method, args})
        : await relay({action: 'rpc', session, method, args});
      if (reply.status === 401) return res.status(401).json({error: 'הגישה פגה. יש לרענן את הדף ולנסות שוב.'});
      return res.status(reply.status === 200 ? 200 : 400).json(reply.data || {error: reply.error});
    } catch (_) {
      if (req.method !== 'GET') return res.status(503).json({error: 'החיבור למערכת אינו זמין כרגע. נסו שוב.'});
      return sendPage(503, page('הקליטה אינה זמינה כעת', 'נסו לפתוח את הטופס שוב בעוד רגע.'));
    }
  };
}

module.exports = createZamirHandler();
module.exports.createZamirHandler = createZamirHandler;
