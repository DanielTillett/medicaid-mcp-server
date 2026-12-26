const { test } = require('node:test');
const assert = require('node:assert/strict');

const rows = [
  { generic_name: 'first', ndc: '123', prior_authorization: true, mra_cost: null, retail_price: null },
  { generic_name: 'second', ndc: null, prior_authorization: false, mra_cost: null, retail_price: null },
];
require('../build/cache-manager').cache.get = async () => rows;
require('../build/illinois-enrichment').getEnrichedIllinoisFormulary = async () => rows;
const { searchStateFormulary } = require('../build/medicaid-api');

for (const state of ['CA', 'TX', 'NY', 'OH', 'IL']) {
  test(`${state} statistics describe all matches before limiting the page`, async () => {
    const one = await searchStateFormulary({ state, limit: 1 });
    const two = await searchStateFormulary({ state, limit: 2 });
    assert.equal(one.results.length, 1);
    assert.equal(two.results.length, 2);
    assert.equal(one.statistics.matching_records, 2);
    assert.deepEqual(one.statistics, two.statistics);
    const empty = await searchStateFormulary({ state, generic_name: 'absent' });
    assert.equal(empty.statistics.matching_records, 0);
    if (state === 'IL') {
      assert.equal(one.statistics.enrichment_rate, '50.0%');
      assert.equal(empty.statistics.enrichment_rate, null);
    }
  });
}
