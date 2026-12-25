const axios = require('axios');
axios.defaults.adapter = async (config) => {
  if (config.url.includes('emedny.org'))
    return {
      config,
      status: 200,
      data: 'TYPE,NDC,MRA,ALT,DESCRIPTION,PA,LABELER,BASIS,OTC,GENERIC,RX,DATE,QTY,PREF,AGE,REFILLS\nGEN,12345678901,0,,Example,0,Test,EA,N,EXAMPLE,RX,,0,Y,,0\n',
    };
  const params = Object.fromEntries(config.params);
  const get = (i, k) => params[`conditions[${i}][${k}]`];
  const id = config.url.split('/').at(-2);
  const row = { ndc: '12345678901' };
  if (id.startsWith('6165')) {
    if (params['sorts[1][property]'] !== 'final_report')
      throw new Error('No report version selected');
    row.final_report = 'Y';
    row.preliminary_or_updated = 'U';
    if (
      params['sorts[0][order]'] !== 'desc' ||
      get(0, 'property') !== 'state_abbreviation'
    )
      throw new Error('Missing state or sort');
    Object.assign(row, {
      state_abbreviation: get(0, 'value'),
      reporting_period: '202608',
      total_medicaid_enrollment: '0',
      total_chip_enrollment: null,
    });
  } else if (id.startsWith('2957')) {
    if (get(0, 'value') !== '12345678901') throw new Error('NDC ignored');
    Object.assign(row, {
      suppression_used: 'Y',
      number_of_prescriptions: '*',
      medicaid_amount_reimbursed: '0',
    });
  } else if (id.startsWith('ce4c')) {
    if (get(0, 'property') !== 'ingredient')
      throw new Error('Wrong ingredient');
    Object.assign(row, { weighted_average_of_amps: '0.12', aca_ful: '0.25' });
  } else if (id.startsWith('fbb8')) {
    if (get(0, 'value') === '%BROKEN%')
      return { data: {}, status: 200, config };
    if (get(0, 'value') !== '%ASPIRIN%') throw new Error('Missing drug filter');
    Object.assign(row, { ndc_description: 'ASPIRIN', nadac_per_unit: '0.125' });
  } else throw new Error('Unexpected dataset');
  return { data: { count: 1, results: [row] }, status: 200, config };
};
