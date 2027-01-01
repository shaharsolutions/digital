'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const redirect = require('../api/zamir-intake');
const routes = require('../vercel.json');
const home = 'https://zamirdog.co.il/form/';
const uuid = '00000000-0000-4000-8000-000000000000';

function request(query = {}, method = 'GET') {
  const headers = {};
  const res = {
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(body) { this.body = body; }
  };
  redirect({query, method, get body() { throw Error('Unexpected body read'); }}, res);
  return {status: res.statusCode, headers, body: res.body};
}

test('all former page paths reach the same handler with no template dependency', () => {
  for (const source of ['/zamirdogs', '/zamirdogs/', '/zamirdogs/index.html', '/zamirdogs/notice.html']) {
    assert.equal(routes.rewrites.find(r => r.source === source)?.destination, '/api/zamir-intake');
    assert.ok(!routes.redirects.some(r => r.source === source));
  }
  assert.ok(!JSON.stringify(routes).includes('zamir-intake-template'));
});

test('GET and HEAD move permanently and allow legacy fragments to survive', () => {
  for (const method of ['GET', 'HEAD']) {
    const {status, headers, body} = request({}, method);
    assert.equal(status, 308);
    assert.equal(headers.location, home);
    assert.equal(headers['referrer-policy'], 'no-referrer');
    assert.match(headers['cache-control'], /no-store/);
    assert.equal(body, undefined);
    assert.deepEqual(headers['set-cookie'].map(c => c.split('=')[0]), ['__Host-zamir-session','__Host-zamir-login']);
    for (const cookie of headers['set-cookie']) assert.match(cookie, /=; Path=\/; Max-Age=0; HttpOnly; Secure/);
  }
});

test('only a valid agreement ID travels with an old email link', () => {
  for (const form of [uuid, 'forms-1', 'forms-123456789']) {
    const query = {form, session: 'return', code: 'unused', state: 'unused', next: 'https://example.org/'};
    assert.equal(request(query).headers.location, home + '?form=' + form);
  }
  assert.equal(request({session: 'return', code: 'unused', publicToken: 'unused'}).headers.location, home);
});

test('staff sign-in begins a fresh flow at Zamir', () => {
  const login = home + 'staff.php?session=start';
  assert.equal(request({session: 'start'}).headers.location, login);
  assert.equal(request({session: 'start', form: uuid, code: 'unused'}).headers.location, login + '&form=' + uuid);
});

test('malformed and repeated IDs lead to the invalid link screen', () => {
  for (const form of ['', 'forms-1234567890', 'forms-1&code=a', [uuid,uuid], 'https://example.org/', uuid + '\r\n']) {
    assert.equal(request({form, session: 'start'}).headers.location, home + '?form=invalid');
  }
});

test('old submissions are never replayed to another origin', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const {status, headers, body} = request({session:'start', form:uuid}, method);
    assert.equal(status, 410);
    assert.equal(headers.location, undefined);
    assert.ok(JSON.parse(body).error.includes(home));
    assert.ok(!body.includes(uuid));
  }
});
