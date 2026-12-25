const assert = require('node:assert/strict');
const {test} = require('node:test');
const {dateTime} = require('../src/app/date-time.ts');

test('submission dates use the same UTC day regardless of browser time zone', () => {
  const oldZone = process.env.TZ;
  try {
    process.env.TZ = 'America/Los_Angeles';
    const previousLocalDay = dateTime('2026-10-12T00:00:00Z');
    process.env.TZ = 'Asia/Tokyo';
    assert.equal(dateTime('2026-10-12T00:00:00Z'), previousLocalDay);
    assert.equal(dateTime('2026-10-11T20:00:00-04:00'), previousLocalDay);
    assert.match(previousLocalDay, /12.*UTC$/);
    assert.equal(dateTime('no timestamp'), '-');
    assert.equal(dateTime(null), '-');
  } finally {
    if (oldZone === undefined) delete process.env.TZ;
    else process.env.TZ = oldZone;
  }
});
