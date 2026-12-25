const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const {
  StdioClientTransport,
} = require('@modelcontextprotocol/sdk/client/stdio.js');
const tool = 'medicaid_info';
const client = new Client({ name: 'test', version: '1' });
before(async () => {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['--import', './fixtures/api.js', 'build/index.js'],
    }),
  );
  const { tools } = await client.listTools();
  assert.equal(tools.length, 1);
  assert.equal(tools[0].name, tool);
  assert.equal(tools[0].inputSchema.properties.method.enum.length, 10);
});
after(() => client.close());
async function call(method, args = {}) {
  const result = await client.callTool({
    name: tool,
    arguments: { method, ...args },
  });
  const text = result.content[0].text;
  if (result.isError) throw new Error(text);
  return JSON.parse(text);
}
test('rejects unknown operations and fields', async () => {
  await assert.rejects(call('unknown'));
  await assert.rejects(call('list_available_datasets', { unsupported: true }));
});

test('uses DKAN filters and distinguishes invalid responses from no hits', async () => {
  const result = await call('get_nadac_pricing', { drug_name: 'aspirin' });
  assert.equal(result.data[0].nadac_per_unit, 0.125);
  await assert.rejects(
    call('get_nadac_pricing', { drug_name: 'broken' }),
    /Invalid Medicaid/,
  );
});
test('suppressed utilisation is distinct from zero', async () => {
  const result = await call('get_drug_utilization', {
    ndc_code: '12345-6789-01',
  });
  assert.equal(result.data[0].number_of_prescriptions, null);
  assert.equal(result.data[0].medicaid_amount_reimbursed, 0);
});
test('latest enrollment is grouped by state with requested measure', async () => {
  const { data } = await call('compare_state_enrollment', {
    states: ['ak', 'NY'],
    enrollment_type: 'medicaid',
  });
  assert.equal(data.AK[0].enrollment, 0);
  assert.equal(data.AK[0].preliminary_or_updated, 'U');
  assert.equal(data.NY[0].total_chip_enrollment, null);
});
test('maps upper limits and rejects invalid dates', async () => {
  const { data } = await call('get_federal_upper_limits', {
    ingredient: 'test',
  });
  assert.equal(data[0].weighted_avg_amps, 0.12);
  await assert.rejects(
    call('get_enrollment_trends', { start_date: '2026-02-30' }),
    /Invalid start_date/,
  );
  await assert.rejects(call('list_available_datasets', { limit: 0 }));
});

test('New York CSV preserves zero refills and costs', async () => {
  const result = await call('search_state_formulary', {
    state: 'NY',
    generic_name: 'example',
  });
  assert.equal(result.results[0].refills_allowed, 0);
  assert.equal(result.results[0].mra_cost, 0);
  assert.equal(result.results[0].alternate_cost, null);
});
test('cross-year price ranges require an explicit publication file', async () => {
  await assert.rejects(
    call('get_nadac_pricing', {
      start_date: '2024-06-01',
      end_date: '2025-03-01',
    }),
    /publication year/,
  );
});
