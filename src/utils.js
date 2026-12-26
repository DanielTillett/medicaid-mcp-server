/**
 * Group data by state for comparisons
 */
function groupByState(data) {
  const grouped = {};

  data.forEach((record) => {
    const state = record.state || record.stateabbr;
    if (!grouped[state]) {
      grouped[state] = [];
    }
    grouped[state].push(record);
  });

  return grouped;
}

/**
 * Format response with metadata
 */
function formatResponse(data, metadata = {}) {
  return {
    data,
    meta: {
      total_count: data.length,
      ...metadata,
    },
  };
}

module.exports = {
  groupByState,
  formatResponse,
};
