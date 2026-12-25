const axios = require('axios');
function numberOrNull(value) {
  if (value == null || String(value).trim() === '') return null;
  const n = Number(String(value).replaceAll(',', ''));
  return Number.isFinite(n) ? n : null;
}
async function queryDKAN(
  datasetId,
  { limit = 100, offset = 0, sort },
  conditions = [],
) {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  conditions.forEach(({ property, value, operator = '=' }, i) => {
    params.set(`conditions[${i}][property]`, property);
    params.set(`conditions[${i}][operator]`, operator);
    params.set(`conditions[${i}][value]`, value);
  });
  if (sort) {
    const sorts = Array.isArray(sort) ? sort : [sort];
    sorts.forEach((property, i) => {
      params.set(`sorts[${i}][property]`, property);
      params.set(`sorts[${i}][order]`, 'desc');
    });
  }
  const { data } = await axios.get(
    `https://data.medicaid.gov/api/1/datastore/query/${datasetId}/0`,
    { params, timeout: 30000 },
  );
  if (
    !Array.isArray(data?.results) ||
    !Number.isSafeInteger(numberOrNull(data.count)) ||
    data.results.some(
      (row) => !row || typeof row !== 'object' || Array.isArray(row),
    )
  )
    throw new Error('Invalid Medicaid dataset response');
  return { results: data.results, count: Number(data.count) };
}
async function queryDrugUtilization(params) {
  const year = params.year ?? 2026;
  const datasetId = {
    2024: '61729e5a-7aa8-448c-8903-ba3e0cd0ea3c',
    2025: '158a1baa-5506-400a-8ec3-97756f0b0536',
    2026: '2957a7f9-9a15-453e-9afd-3bbdcbac8fd3',
  }[year];
  if (!datasetId)
    throw new Error('Supported utilisation years are 2024 to 2026');

  const userLimit = params.limit || 100;

  // Build server-side filter conditions
  const conditions = [];

  // Drug name filter using LIKE for partial matching
  if (params.drug_name) {
    conditions.push({
      property: 'product_name',
      value: `%${params.drug_name.toUpperCase()}%`,
      operator: 'LIKE',
    });
  }

  // State filter using exact match
  if (params.state) {
    conditions.push({
      property: 'state',
      value: params.state.toUpperCase(),
      operator: '=',
    });
  }

  // NDC filter using exact match
  if (params.ndc) {
    conditions.push({
      property: 'ndc',
      value: params.ndc,
      operator: '=',
    });
  }

  // Year filter
  if (params.year) {
    conditions.push({
      property: 'year',
      value: String(params.year),
      operator: '=',
    });
  }

  // Quarter filter
  if (params.quarter) {
    conditions.push({
      property: 'quarter',
      value: String(params.quarter),
      operator: '=',
    });
  }

  // Query with server-side filtering
  const response = await queryDKAN(
    datasetId,
    {
      limit: userLimit,
      offset: params.offset || 0,
    },
    conditions,
  );

  let results = response.results;

  return {
    data: results.map((r) => ({
      state: r.state,
      ndc: r.ndc,
      product_name: (r.product_name || '').trim(), // Trim whitespace from product names
      labeler_code: r.labeler_code,
      year: numberOrNull(r.year),
      quarter: numberOrNull(r.quarter),
      units_reimbursed: numberOrNull(r.units_reimbursed),
      number_of_prescriptions: numberOrNull(r.number_of_prescriptions),
      total_amount_reimbursed: numberOrNull(r.total_amount_reimbursed),
      medicaid_amount_reimbursed: numberOrNull(r.medicaid_amount_reimbursed),
      suppression_used: r.suppression_used,
      utilization_type: r.utilization_type,
    })),
    meta: {
      total_count: response.count,
      returned_count: results.length,
      year,
      query_type: 'drug_utilization',
      source: 'DKAN API',
    },
  };
}

/**
 * Query drug rebate program data via DKAN API with server-side filtering
 */
async function queryDrugRebate(params) {
  const datasetId = '0ad65fe5-3ad3-5d79-a3f9-7893ded7963a'; // Drug rebate

  const userLimit = params.limit || 100;

  // Build server-side filter conditions
  const conditions = [];

  if (params.ndc) {
    const normalizedNdc = params.ndc.replace(/-/g, '');
    conditions.push({
      property: 'ndc',
      value: normalizedNdc,
      operator: '=',
    });
  }

  if (params.drug_name) {
    conditions.push({
      property: 'fda_product_name',
      value: `%${params.drug_name.toUpperCase()}%`,
      operator: 'LIKE',
    });
  }

  if (params.rebate_year)
    conditions.push({ property: 'year', value: String(params.rebate_year) });
  if (params.labeler_name) {
    conditions.push({
      property: 'labeler_name',
      value: `%${params.labeler_name.toUpperCase()}%`,
      operator: 'LIKE',
    });
  }

  const response = await queryDKAN(
    datasetId,
    {
      limit: userLimit,
      offset: params.offset || 0,
    },
    conditions,
  );

  let results = response.results;

  return {
    data: results.map((r) => ({
      ndc: r.ndc,
      fda_product_name: r.fda_product_name,
      labeler_name: r.labeler_name,
      labeler_code: r.labeler_code,
      drug_category: r.drug_category,
      drug_type_indicator: r.drug_type_indicator,
      fda_approval_date: r.fda_approval_date,
      market_date: r.market_date,
      termination_date: r.termination_date,
      unit_type: r.unit_type,
      units_per_pkg_size: r.units_per_pkg_size,
      fda_therapeutic_equivalence_code: r.fda_therapeutic_equivalence_code,
      clotting_factor_indicator: r.clotting_factor_indicator,
      pediatric_indicator: r.pediatric_indicator,
      year: r.year,
      quarter: r.quarter,
    })),
    meta: {
      total_count: response.count,
      returned_count: results.length,
      query_type: 'drug_rebate',
      source: 'DKAN API',
    },
  };
}

/**
 * Query Federal Upper Limits via DKAN API with server-side filtering
 */
async function queryFederalUpperLimits(params) {
  const datasetId = 'ce4cf49b-a21b-5a53-bbc3-509414940847'; // Federal Upper Limits

  const userLimit = params.limit || 100;

  // Build server-side filter conditions
  const conditions = [];

  if (params.ingredient) {
    conditions.push({
      property: 'ingredient',
      value: `%${params.ingredient.toUpperCase()}%`,
      operator: 'LIKE',
    });
  }

  if (params.ndc) {
    conditions.push({
      property: 'ndc',
      value: params.ndc.replace(/^(\d{5})(\d{4})(\d{2})$/, '$1-$2-$3'),
      operator: '=',
    });
  }

  if (params.strength) {
    conditions.push({
      property: 'strength',
      value: `%${params.strength.toUpperCase()}%`,
      operator: 'LIKE',
    });
  }

  if (params.dosage) {
    conditions.push({
      property: 'dosage',
      value: `%${params.dosage.toUpperCase()}%`,
      operator: 'LIKE',
    });
  }

  if (params.year) {
    conditions.push({
      property: 'year',
      value: String(params.year),
      operator: '=',
    });
  }

  if (params.month) {
    conditions.push({
      property: 'month',
      value: String(params.month),
      operator: '=',
    });
  }

  const response = await queryDKAN(
    datasetId,
    {
      limit: userLimit,
      offset: params.offset || 0,
    },
    conditions,
  );

  let results = response.results;

  return {
    data: results.map((r) => ({
      product_group: r['Product Group'] || r.product_group,
      ingredient: r.Ingredient || r.ingredient,
      strength: r.Strength || r.strength,
      dosage: r.Dosage || r.dosage,
      route: r.Route || r.route,
      mdr_unit_type: r['MDR Unit Type'] || r.mdr_unit_type,
      weighted_avg_amps: numberOrNull(r.weighted_average_of_amps),
      aca_ful: numberOrNull(r.aca_ful),
      package_size: r['Package Size'] || r.package_size,
      ndc: r.NDC || r.ndc,
      a_rated: r['A-Rated'] || r.arated,
      multiplier:
        r['Multiplier Greater Than 175 Percent of Weighted Avg of AMPs'] ||
        r.multiplier_greater_than_175_percent_of_weighted_avg_of_amps,
      year: parseInt(r.Year || r.year),
      month: parseInt(r.Month || r.month),
    })),
    meta: {
      total_count: response.count,
      returned_count: results.length,
      query_type: 'federal_upper_limits',
      source: 'DKAN API',
    },
  };
}

module.exports = {
  numberOrNull,
  queryDKAN,
  queryDrugUtilization,
  queryDrugRebate,
  queryFederalUpperLimits,
};
