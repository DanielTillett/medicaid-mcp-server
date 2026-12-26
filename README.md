# Unofficial Medicaid MCP server

Compare state enrolment and look up published drug pricing and rebate records.

Compare the same reporting period and units across states. Check which states returned data.

## Connect a client

Use Node.js 26 or later. Run these commands in the repository directory.

```sh
npm ci
npm test
```

Replace `/absolute/path/to` with the directory that contains your checkout. Add this entry to your client’s Model Context Protocol (MCP) configuration. The client starts the server over standard input and output.

```json
{
  "mcpServers": {
    "medicaid": {
      "command": "node",
      "args": [
        "/absolute/path/to/medicaid-mcp-server/build/index.js"
      ]
    }
  }
}
```

## Try a request

Select `medicaid_info` in your MCP client. Pass this JSON as the tool arguments.

```json
{
  "method": "get_nadac_pricing",
  "drug_name": "aspirin",
  "limit": 1
}
```

## Use with BioClaw

Set `MEDICAID_MCP_SERVER_PATH` in BioClaw’s `.env` to the absolute path of this checkout. Run `npm run test:healthcare` from BioClaw to check the [whole suite](https://github.com/DanielTillett/bioclaw/blob/main/docs/servers.md). Prepare the other servers in the suite first.

## Operation reference

The server exposes 1 tool and 10 operations.

### `medicaid_info`

Pass one of these values in `method`. Use `tools/list` to check the input schema. Each row shows the other fields in one example request. A dash means the example used only `method`.

| Method | Example fields |
| --- | --- |
| `get_nadac_pricing` | `drug_name`, `limit` |
| `compare_drug_pricing` | `drug_names`, `limit`, `start_date`, `end_date` |
| `get_enrollment_trends` | `state`, `limit` |
| `compare_state_enrollment` | `states`, `month` |
| `get_drug_rebate_info` | `limit` |
| `search_state_formulary` | `state`, `ingredient`, `limit` |
| `get_drug_utilization` | `state`, `year`, `limit` |
| `get_federal_upper_limits` | `limit` |
| `list_available_datasets` | — |
| `search_datasets` | `dataset_id`, `limit` |

## API reference

### Unified Tool: `medicaid_info`

The server provides a single tool with multiple methods:

#### State Formulary Search

```javascript
{
  "method": "search_state_formulary",
  "state": "CA",  // CA, NY, OH, TX, IL
  "label_name": "OZEMPIC",
  "limit": 10
}
```

**Parameters:**
- `state` (required): State code (CA, NY, OH, TX, IL)
- `label_name`: Brand/trade name
- `generic_name`: Generic drug name
- `ndc`: 11-digit NDC code
- `requires_pa`: Prior authorization filter (true/false)
- `has_ndc`: Filter for drugs with NDC codes (Illinois only)
- `limit`: Max results (default: 100)

**State-Specific Parameters:**

California:
- `tier`: Cost ceiling tier ("Brand" or "Generic")
- `extended_duration`: Extended duration eligibility (true/false)

Texas:
- `pdl_pa`: PDL prior authorization (true/false)
- `clinical_pa`: Clinical prior authorization (true/false)
- `program`: Program filter (medicaid, chip, cshcn, etc.)
- `max_price` / `min_price`: Price range filters

New York:
- `preferred`: Preferred drug status (true/false)
- `is_brand`: Brand vs generic filter (true/false)
- `max_price` / `min_price`: MRA cost range

#### Drug Pricing

```javascript
{
  "method": "get_nadac_pricing",
  "drug_name": "ibuprofen",
  "limit": 10
}
```

**Parameters:**
- `drug_name`: Drug name (fuzzy match)
- `ndc`: Specific 11-digit NDC code
- `limit`: Max results (default: 100)

#### Enrollment Trends

```javascript
{
  "method": "get_enrollment_trends",
  "state": "CA",
  "start_date": "2023-01-01",
  "end_date": "2024-12-31"
}
```

#### Federal Upper Limits

```javascript
{
  "method": "get_federal_upper_limits",
  "ingredient": "NYSTATIN",
  "limit": 10
}
```

#### Drug Rebate Information

```javascript
{
  "method": "get_drug_rebate_info",
  "drug_name": "ozempic",  // or labeler_name: "novo nordisk"
  "limit": 10
}
```

#### State Drug Utilization

```javascript
{
  "method": "get_drug_utilization",
  "state": "CA",
  "drug_name": "OZEMPIC",
  "year": 2024,
  "quarter": 4,
  "limit": 10
}
```

## Federal data

The federal methods use [Medicaid DKAN](https://data.medicaid.gov/about/api). Use `limit` and `offset` for pagination. Compare acquisition prices only after checking the pricing unit, effective date and publication year.

## Data sources

| Dataset | Update Frequency | Coverage | Authority |
|---------|-----------------|----------|-----------|
| NADAC | Weekly | 1.5M NDC codes | CMS |
| State Formularies | Daily-Monthly | 43% of US Medicaid | State agencies |
| Federal Upper Limits | Monthly | 2.1M records | CMS |
| Drug Rebate | Quarterly | ~3M records | CMS |
| Drug Utilization | Quarterly | 5.3M records | CMS |
| Enrollment | Monthly | All states | CMS |

## Example queries

### State Formulary Search

```javascript
// Find GLP-1 drugs in California
{
  "method": "search_state_formulary",
  "state": "CA",
  "generic_name": "semaglutide",
  "limit": 10
}
// Query get_nadac_pricing separately for the returned NDC.
```

### Multi-State Enrollment Comparison

```javascript
{
  "method": "compare_state_enrollment",
  "states": ["CA", "TX", "NY", "FL"],
  "month": "2024-09"
}
```

### Cross-State NDC Enrichment

```javascript
// Illinois formulary with intelligent enrichment
{
  "method": "search_state_formulary",
  "state": "IL",
  "label_name": "OZEMPIC",
  "limit": 10
}
// Returns IL formulary enriched with NDC codes from CA/NY/OH (61.7% coverage)
```

## Use cases

**Market Access & Strategy**
- State formulary coverage analysis and prioritization
- Prior authorization landscape mapping
- Competitive tier placement assessment

**Pricing Intelligence**
- NADAC price trend analysis and forecasting
- Multi-state pricing comparisons
- Rebate program eligibility verification

**Policy & Economics**
- Medicaid expansion impact analysis
- State enrollment forecasting and growth trends
- Utilization pattern analysis by geography

**Limitations**
- Individual beneficiary claims require CMS Data Use Agreement (T-MSIS/TAF)
