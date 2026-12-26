const { cache } = require('./cache-manager');
const { getDataset, getFormularyByState } = require('./datasets');
const { downloadAndParseExcel, searchFormulary } = require('./excel-parser');
const { downloadAndParseText, searchTexasFormulary } = require('./text-parser');
const { downloadAndParseCSV } = require('./csv-parser');
const { downloadAndParseJSON, searchOhioFormulary } = require('./json-parser');
const {
  getEnrichedIllinoisFormulary,
  searchIllinoisFormulary,
} = require('./illinois-enrichment');
const { formatResponse, groupByState } = require('./utils');
const { queryDKAN, queryDrugRebate, numberOrNull } = require('./dkan-api');

const pricingYears = {
  2024: '99315a95-37ac-4eee-946a-3c523b4c481e',
  2025: 'f38d0706-1239-442c-a3cc-40ef1b686ac0',
  2026: 'fbb83258-11c7-47f5-8b18-5f8e79f7e704',
};
async function getNADACPricing(params) {
  if (
    !params.year &&
    params.start_date &&
    params.end_date &&
    params.start_date.slice(0, 4) !== params.end_date.slice(0, 4)
  )
    throw new Error(
      'Select one NADAC publication year for a cross-year date range',
    );
  const year =
    params.year ??
    Number(
      (
        params.price_date ||
        params.end_date ||
        params.start_date ||
        '2026'
      ).slice(0, 4),
    );
  if (!pricingYears[year])
    throw new Error('Supported NADAC files are 2024 to 2026');
  const conditions = [];
  if (params.ndc) conditions.push({ property: 'ndc', value: params.ndc });
  if (params.drug_name)
    conditions.push({
      property: 'ndc_description',
      value: '%' + params.drug_name.toUpperCase() + '%',
      operator: 'LIKE',
    });
  for (const [key, operator] of [
    ['price_date', '='],
    ['start_date', '>='],
    ['end_date', '<='],
  ]) {
    if (params[key])
      conditions.push({
        property: 'effective_date',
        operator,
        value: params[key],
      });
  }
  const { results, count } = await queryDKAN(
    pricingYears[year],
    { ...params, sort: 'as_of_date' },
    conditions,
  );
  const rows = results.map((r) => ({
    ...r,
    description: r.ndc_description,
    nadac_per_unit: numberOrNull(r.nadac_per_unit),
    corresponding_generic_nadac: numberOrNull(
      r.corresponding_generic_drug_nadac_per_unit,
    ),
  }));
  return formatResponse(rows, {
    dataset: 'NADAC ' + year,
    total_count: count,
    returned_count: rows.length,
    query_type: 'nadac_pricing',
  });
}

async function compareDrugPricing(params) {
  const codes = [
    ...new Set(
      (params.ndc_codes || []).map((code) => code.replaceAll('-', '')),
    ),
  ];
  const names = [...new Set(params.drug_names || [])];
  if (!codes.length && !names.length)
    throw new Error('Supply ndc_codes or drug_names');
  if (
    !params.year &&
    params.start_date &&
    params.end_date &&
    params.start_date.slice(0, 4) !== params.end_date.slice(0, 4)
  )
    throw new Error('Select one publication year per comparison');
  const data = [];
  for (const ndc of codes) data.push(await getNADACPricing({ ...params, ndc }));
  for (const drug_name of names)
    data.push(await getNADACPricing({ ...params, drug_name }));
  return formatResponse(
    data.flatMap((page) => page.data),
    {
      query_type: 'drug_pricing_comparison',
      pagination: 'per search term',
      searches: data.map((page) => page.meta),
      total_count: data.reduce((n, page) => n + page.meta.total_count, 0),
    },
  );
}

const enrollmentFields = {
  total: 'total_medicaid_and_chip_enrollment',
  medicaid: 'total_medicaid_enrollment',
  chip: 'total_chip_enrollment',
  adult: 'total_adult_medicaid_enrollment',
  child: 'medicaid_and_chip_child_enrollment',
};
async function getEnrollmentTrends(params) {
  const conditions = [];
  if (params.state)
    conditions.push({
      property: 'state_abbreviation',
      value: params.state.toUpperCase(),
    });
  for (const [key, operator] of [
    ['month', '='],
    ['start_date', '>='],
    ['end_date', '<='],
  ]) {
    if (params[key])
      conditions.push({
        property: 'reporting_period',
        operator,
        value: params[key].replaceAll('-', '').slice(0, 6),
      });
  }
  const { results, count } = await queryDKAN(
    getDataset('enrollment').id,
    {
      ...params,
      sort: ['reporting_period', 'final_report', 'preliminary_or_updated'],
    },
    conditions,
  );
  const type = params.enrollment_type || 'total';
  const rows = results.map((r) => ({
    state: r.state_abbreviation,
    state_name: r.state_name,
    reporting_period: r.reporting_period,
    final_report: r.final_report,
    preliminary_or_updated: r.preliminary_or_updated,
    state_expanded_medicaid: r.state_expanded_medicaid,
    total_medicaid_chip_enrollment: numberOrNull(r[enrollmentFields.total]),
    total_medicaid_enrollment: numberOrNull(r[enrollmentFields.medicaid]),
    total_chip_enrollment: numberOrNull(r[enrollmentFields.chip]),
    total_adult_enrollment: numberOrNull(r[enrollmentFields.adult]),
    medicaid_chip_child_enrollment: numberOrNull(r[enrollmentFields.child]),
    enrollment: numberOrNull(r[enrollmentFields[type]]),
  }));
  return formatResponse(rows, {
    total_count: count,
    returned_count: rows.length,
    enrollment_type: type,
    query_type: 'enrollment_trends',
  });
}

async function compareStateEnrollment(params) {
  if (!params.states?.length) throw new Error('Supply states');
  const states = [...new Set(params.states.map((s) => s.toUpperCase()))];
  const rows = [];
  for (const state of states) {
    const page = await getEnrollmentTrends({
      ...params,
      state,
      limit: 1,
      offset: 0,
    });
    rows.push(...page.data);
  }
  return formatResponse(groupByState(rows), {
    total_count: rows.length,
    states,
    month: params.month || 'latest per state',
    missing_states: states.filter((s) => !rows.some((r) => r.state === s)),
    query_type: 'state_enrollment_comparison',
  });
}
async function getDrugRebateInfo(params) {
  return queryDrugRebate(params);
}

/**
 * List available datasets
 */
async function listAvailableDatasets() {
  const { listDatasets } = require('./datasets');
  const datasets = listDatasets();

  const available = datasets.map((ds) => ({
    name: ds.name,
    category: ds.category,
    update_frequency: ds.update_frequency,
    description: ds.description,
    estimated_size: ds.estimatedSize,
    estimated_records: ds.estimatedRecords,
    available: ds.accessMethod === 'dkan' || !!ds.downloadUrl,
    cache_time_hours: ds.cacheTime / (60 * 60 * 1000),
  }));

  return formatResponse(available, {
    total_datasets: datasets.length,
    available_datasets: available.filter((ds) => ds.available).length,
    query_type: 'list_datasets',
  });
}

/**
 * Generic dataset search (advanced)
 */
async function searchDatasets(params) {
  const datasetId = params.dataset_id;
  if (!datasetId) {
    throw new Error('dataset_id parameter is required');
  }

  // Map dataset_id to known datasets

  if (datasetId === 'nadac' || datasetId === 'drug_pricing') {
    return getNADACPricing(params);
  } else if (datasetId === 'enrollment') {
    return getEnrollmentTrends(params);
  } else {
    throw new Error(`Unknown dataset_id: ${datasetId}`);
  }
}

/**
 * Get state formulary data (downloads and caches based on format)
 * @param {string} state - State code (CA, TX)
 * @returns {Promise<Array>} Parsed formulary records
 */
async function getStateFormularyData(state) {
  const dataset = getFormularyByState(state);

  if (!dataset.downloadUrl) {
    throw new Error(`${state} Formulary download URL not configured`);
  }

  // Illinois uses cross-state enrichment strategy
  if (state.toUpperCase() === 'IL') {
    return getEnrichedIllinoisFormulary();
  }

  const cacheKey = `${state}_FORMULARY`;

  return cache.get(
    cacheKey,
    async () => {
      if (dataset.accessMethod === 'excel') {
        return downloadAndParseExcel(dataset.downloadUrl);
      } else if (dataset.accessMethod === 'text') {
        return downloadAndParseText(dataset.downloadUrl);
      } else if (dataset.accessMethod === 'csv') {
        return downloadAndParseCSV(dataset.downloadUrl);
      } else if (dataset.accessMethod === 'json') {
        return downloadAndParseJSON(dataset.downloadUrl);
      } else {
        throw new Error(`Unsupported access method: ${dataset.accessMethod}`);
      }
    },
    dataset.cacheTime,
  );
}

/**
 * Search New York Medicaid Formulary
 * @param {Array} data - Parsed NY formulary data
 * @param {Object} params - Search parameters
 * @returns {Array} Filtered results
 */
function searchNewYorkFormulary(data, params) {
  let filtered = data;

  // Filter by NDC
  if (params.ndc) {
    const normalizedNDC = params.ndc.replace(/-/g, '');
    filtered = filtered.filter((row) => {
      const rowNDC = (row.ndc || '').replace(/-/g, '');
      return rowNDC.includes(normalizedNDC);
    });
  }

  // Filter by generic name
  if (params.generic_name) {
    const searchTerm = params.generic_name.toLowerCase();
    filtered = filtered.filter((row) =>
      (row.generic_name || '').toLowerCase().includes(searchTerm),
    );
  }

  // Filter by label/brand name
  if (params.label_name) {
    const searchTerm = params.label_name.toLowerCase();
    filtered = filtered.filter((row) =>
      (row.label_name || '').toLowerCase().includes(searchTerm),
    );
  }

  // Filter by prior authorization requirement
  if (params.requires_pa !== undefined) {
    filtered = filtered.filter(
      (row) => row.prior_authorization === params.requires_pa,
    );
  }

  // Filter by preferred drug status
  if (params.preferred !== undefined) {
    filtered = filtered.filter(
      (row) => row.preferred_drug === params.preferred,
    );
  }

  // Filter by brand vs generic
  if (params.is_brand !== undefined) {
    filtered = filtered.filter((row) => row.is_brand === params.is_brand);
  }

  // Filter by MRA cost range
  if (params.max_price !== undefined) {
    filtered = filtered.filter(
      (row) => row.mra_cost !== null && row.mra_cost <= params.max_price,
    );
  }

  if (params.min_price !== undefined) {
    filtered = filtered.filter(
      (row) => row.mra_cost !== null && row.mra_cost >= params.min_price,
    );
  }

  // Apply limit
  const limit = params.limit || 100;
  return filtered.slice(0, limit);
}

/**
 * Search State Medicaid Formulary (unified method for all states)
 * @param {Object} params - Search parameters
 * @param {string} params.state - State code (CA, TX, NY, OH, IL) - REQUIRED
 * @param {string} params.ndc - NDC code filter
 * @param {string} params.generic_name - Generic name filter
 * @param {string} params.label_name - Brand/label name filter
 * @param {boolean} params.requires_pa - Prior authorization filter
 * @param {boolean} params.preferred - Preferred drug filter (NY only)
 * @param {number} params.limit - Result limit (default: 100)
 * @returns {Promise<Object>} Search results with statistics
 */
async function searchStateFormulary(params = {}) {
  if (!params.state) {
    throw new Error('state parameter is required (e.g., "CA", "TX", "NY")');
  }

  const stateUpper = params.state.toUpperCase();
  const dataset = getFormularyByState(stateUpper);
  const data = await getStateFormularyData(stateUpper);

  let results;

  // Use state-specific search function based on data structure
  if (stateUpper === 'CA') {
    results = searchFormulary(data, {
      ndc: params.ndc,
      generic_name: params.generic_name ?? params.drug_name,
      label_name: params.label_name,
      requires_pa: params.requires_pa,
      extended_duration: params.extended_duration,
      tier: params.tier,
      limit: data.length,
    });

    // Do not infer package size or reimbursement from a product label.
  } else if (stateUpper === 'TX') {
    results = searchTexasFormulary(data, {
      ndc: params.ndc,
      generic_name: params.generic_name ?? params.drug_name,
      label_name: params.label_name,
      requires_pa: params.requires_pa,
      pdl_pa: params.pdl_pa,
      clinical_pa: params.clinical_pa,
      program: params.program,
      max_price: params.max_price,
      min_price: params.min_price,
      limit: data.length,
    });
  } else if (stateUpper === 'NY') {
    // New York formulary search
    results = searchNewYorkFormulary(data, {
      ndc: params.ndc,
      generic_name: params.generic_name ?? params.drug_name,
      label_name: params.label_name,
      requires_pa: params.requires_pa,
      preferred: params.preferred,
      is_brand: params.is_brand,
      max_price: params.max_price,
      min_price: params.min_price,
      limit: data.length,
    });
  } else if (stateUpper === 'OH') {
    // Ohio formulary search
    results = searchOhioFormulary(data, {
      ndc: params.ndc,
      generic_name: params.generic_name ?? params.drug_name,
      label_name: params.label_name,
      requires_pa: params.requires_pa,
      step_therapy: params.step_therapy,
      has_quantity_limit: params.has_quantity_limit,
      is_brand: params.is_brand,
      otc: params.otc,
      limit: data.length,
    });
  } else if (stateUpper === 'IL') {
    // Illinois formulary search (enriched with CA/NY NDC codes)
    results = searchIllinoisFormulary(data, {
      ndc: params.ndc,
      generic_name: params.generic_name ?? params.drug_name,
      label_name: params.label_name,
      requires_pa: params.requires_pa,
      match_confidence: params.match_confidence,
      has_ndc: params.has_ndc,
      limit: data.length,
    });
  } else {
    throw new Error(`Search not implemented for state: ${stateUpper}`);
  }

  // Calculate state-specific statistics
  let stats = {
    total_records: data.length,
    matching_records: results.length,
    unique_generic_drugs: new Set(results.map((r) => r.generic_name)).size,
    pa_required_count: results.filter((r) => r.prior_authorization).length,
  };

  // Add CA-specific stats
  if (stateUpper === 'CA') {
    stats.extended_duration_count = results.filter(
      (r) => r.extended_duration_drug,
    ).length;
    stats.brand_count = results.filter(
      (r) => r.cost_ceiling_tier === 'Brand',
    ).length;
    stats.generic_count = results.filter(
      (r) => r.cost_ceiling_tier === 'Generic',
    ).length;
  }
  // Add TX-specific stats
  if (stateUpper === 'TX') {
    stats.medicaid_active_count = results.filter(
      (r) => r.medicaid_active,
    ).length;
    stats.chip_active_count = results.filter((r) => r.chip_active).length;
    stats.pdl_pa_required_count = results.filter(
      (r) => r.pdl_pa_required,
    ).length;
    stats.clinical_pa_required_count = results.filter(
      (r) => r.clinical_pa_required,
    ).length;
    stats.avg_retail_price =
      results.filter((r) => r.retail_price !== null).length > 0
        ? (
            results
              .filter((r) => r.retail_price !== null)
              .reduce((sum, r) => sum + r.retail_price, 0) /
            results.filter((r) => r.retail_price !== null).length
          ).toFixed(2)
        : null;
  }

  // Add NY-specific stats
  if (stateUpper === 'NY') {
    stats.brand_count = results.filter((r) => r.is_brand).length;
    stats.generic_count = results.filter((r) => r.is_generic).length;
    stats.preferred_count = results.filter((r) => r.preferred_drug).length;
    stats.with_pricing_count = results.filter(
      (r) => r.mra_cost !== null,
    ).length;

    // Calculate average MRA pricing
    const productsWithPricing = results.filter((r) => r.mra_cost !== null);
    if (productsWithPricing.length > 0) {
      stats.avg_mra_cost = (
        productsWithPricing.reduce((sum, r) => sum + r.mra_cost, 0) /
        productsWithPricing.length
      ).toFixed(2);
    }
  }

  // Add OH-specific stats
  if (stateUpper === 'OH') {
    stats.brand_count = results.filter((r) => r.is_brand).length;
    stats.generic_count = results.filter((r) => r.is_generic).length;
    stats.step_therapy_count = results.filter(
      (r) => r.step_therapy !== null,
    ).length;
    stats.quantity_limit_count = results.filter(
      (r) => r.quantity_limit !== null,
    ).length;
    stats.otc_count = results.filter((r) => r.is_otc).length;
  }

  // Add IL-specific stats (cross-state enrichment metrics)
  if (stateUpper === 'IL') {
    stats.with_ndc_count = results.filter((r) => r.ndc !== null).length;
    stats.without_ndc_count = results.filter((r) => r.ndc === null).length;
    stats.enrichment_rate = results.length
      ? ((stats.with_ndc_count / results.length) * 100).toFixed(1) + '%'
      : null;
    stats.ca_source_count = results.filter((r) => r.ndc_source === 'CA').length;
    stats.ny_source_count = results.filter((r) => r.ndc_source === 'NY').length;
    stats.oh_source_count = results.filter((r) => r.ndc_source === 'OH').length;
    stats.high_confidence_count = results.filter(
      (r) => r.match_confidence === 'high',
    ).length;
    stats.medium_confidence_count = results.filter(
      (r) => r.match_confidence === 'medium',
    ).length;
  }

  return {
    state: stateUpper,
    state_name:
      stateUpper === 'CA'
        ? 'California'
        : stateUpper === 'TX'
          ? 'Texas'
          : stateUpper === 'NY'
            ? 'New York'
            : stateUpper === 'OH'
              ? 'Ohio'
              : stateUpper === 'IL'
                ? 'Illinois'
                : stateUpper,
    dataset: dataset.name,
    query_params: params,
    statistics: stats,
    returned_count: Math.min(results.length, params.limit || 100),
    results: results.slice(0, params.limit || 100),
  };
}

/**
 * Search California Medicaid Formulary (backward compatibility wrapper)
 * @deprecated Use searchStateFormulary({ state: 'CA', ... }) instead
 */
async function searchCaliforniaFormulary(params = {}) {
  return searchStateFormulary({ ...params, state: 'CA' });
}

module.exports = {
  getNADACPricing,
  compareDrugPricing,
  getEnrollmentTrends,
  compareStateEnrollment,
  getDrugRebateInfo,
  searchStateFormulary,
  searchCaliforniaFormulary, // Backward compatibility
  listAvailableDatasets,
  searchDatasets,
};
