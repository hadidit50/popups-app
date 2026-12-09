import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeGeohash, isMapShareLink, parseLatLng } from './map-links.ts';

const near = (p: { lat: number; lng: number } | null, lat: number, lng: number, tol = 0.001) => {
  assert.ok(p, 'expected a point');
  assert.ok(Math.abs(p.lat - lat) < tol && Math.abs(p.lng - lng) < tol, `${p.lat},${p.lng} vs ${lat},${lng}`);
};

test('coordinates typed or copied', () => {
  near(parseLatLng('32.0853, 34.7818'), 32.0853, 34.7818);
  near(parseLatLng('32.0853 34.7818'), 32.0853, 34.7818);
  near(parseLatLng('geo:31.25,34.79'), 31.25, 34.79);
  assert.equal(parseLatLng('דיזנגוף 50'), null);
  assert.equal(parseLatLng('50 1'), null);
});

test('Google Maps links', () => {
  near(parseLatLng('https://www.google.com/maps/place/Kibbutz/@32.5012345,35.0412345,15z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d32.5011!4d35.0422'), 32.5011, 35.0422);
  near(parseLatLng('https://www.google.com/maps/@32.17,34.9,14z'), 32.17, 34.9);
  near(parseLatLng('https://maps.google.com/?q=31.7683,35.2137'), 31.7683, 35.2137);
  near(parseLatLng('https://www.google.com/maps/search/?api=1&query=32.79%2C34.98'), 32.79, 34.98);
});

test('Waze links', () => {
  near(parseLatLng('https://waze.com/ul?ll=32.0853,34.7818&navigate=yes'), 32.0853, 34.7818);
  near(decodeGeohash('ezs42'), 42.605, -5.603, 0.03); // the textbook example
  near(parseLatLng('https://waze.com/ul/hezs42e44y'), 42.605, -5.603, 0.03);
});

test('only known map hosts are opened on the server', () => {
  assert.equal(isMapShareLink('https://maps.app.goo.gl/AbC123'), true);
  assert.equal(isMapShareLink('https://evil.example/maps'), false);
  assert.equal(isMapShareLink('http://maps.app.goo.gl/x'), false);
});
