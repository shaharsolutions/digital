'use strict';

// The agreement and its staff session now live entirely on Zamir's site.
const home = 'https://zamirdog.co.il/form/';
const recordId = /^(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|forms-\d{1,9})$/i;

module.exports = function redirectZamir(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex');

  // Never replay an old submission, signature or upload across origins.
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 410;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({error: 'הטופס עבר לאתר זמיר. יש לפתוח את הטופס מחדש בכתובת ' + home}));
  }

  const {form, session} = req.query || {};
  const valid = typeof form === 'string' && recordId.test(form);
  const signIn = session === 'start' && (form === undefined || valid);
  const target = new URL(signIn ? 'staff.php?session=start' : '', home);
  if (form !== undefined) {
    // Invalid links should show Zamir's link error instead of a blank agreement.
    target.searchParams.set('form', valid ? form : 'invalid');
  }

  res.setHeader('Set-Cookie', ['__Host-zamir-session', '__Host-zamir-login'].map(
    name => name + '=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'
  ));
  // Leave Location fragment-free so browsers retain legacy #form=... links.
  res.statusCode = 308;
  res.setHeader('Location', target.href);
  res.end();
};
