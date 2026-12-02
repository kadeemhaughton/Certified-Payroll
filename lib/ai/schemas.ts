// One JSON Schema per AI feature. Each schema serves three roles: the
// response_format handed to a self-hosted model, the runtime validator the
// gateway applies to any model output before trusting it, and the contract-test
// fixture that pins each feature's output shape (spec section 11) so swapping a
// provider cannot break the UI.
import type { JSONSchema, AiTask } from './types';

// vision_extract (feature 6.1 ingest-timesheet): extracted worker rows.
export const visionExtractSchema: JSONSchema = {
  type: 'object',
  required: ['rows'],
  properties: {
    rows: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name', 'classification', 'hours_by_day', 'confidence'],
        properties: {
          name: { type: 'string' },
          classification: { type: 'string', nullable: true },
          hours_by_day: {
            type: 'array',
            minItems: 7,
            maxItems: 7,
            items: { type: 'number', minimum: 0, maximum: 24 },
          },
          confidence: { type: 'number', minimum: 0, maximum: 1 },
        },
      },
    },
  },
};

// classify (feature 6.2): a classification suggestion and the matching
// determination pointer. Never a base/fringe dollar figure.
export const classifySchema: JSONSchema = {
  type: 'object',
  // determination_id is intentionally NOT required: the model prompt never asks
  // for it and the route always recomputes it deterministically from the
  // determinations table, so a prompt-compliant model that omits it still
  // validates on providers that do not force required keys.
  required: ['classification', 'confidence', 'rationale'],
  properties: {
    classification: { type: 'string', nullable: true },
    determination_id: { type: 'string', nullable: true },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
    rationale: { type: 'string' },
    alternatives: {
      type: 'array',
      items: {
        type: 'object',
        required: ['classification', 'score'],
        properties: {
          classification: { type: 'string' },
          determination_id: { type: 'string', nullable: true },
          score: { type: 'number', minimum: 0, maximum: 1 },
        },
      },
    },
  },
};

// parse_determination (feature 6.3): a parsed rate candidate and the diff versus
// the in-force row. base/fringe are integer cents DRAFT display values; the
// engine re-derives from the approved determinations row, never from this. The
// value-bearing fields are nullable so a parse miss (parseShapeOk:false) still
// validates against this same schema instead of fabricating a rate.
export const parseDeterminationSchema: JSONSchema = {
  type: 'object',
  required: ['craft', 'county', 'base', 'fringe', 'predetermined', 'diff', 'parseShapeOk', 'confidence'],
  properties: {
    craft: { type: 'string', nullable: true },
    county: { type: 'string', nullable: true },
    base: { type: 'integer', minimum: 0, nullable: true },
    fringe: { type: 'integer', minimum: 0, nullable: true },
    ot_rule: { nullable: true },
    predetermined: {
      type: 'array',
      items: {
        type: 'object',
        required: ['effective_on'],
        properties: {
          effective_on: { type: 'string' },
          base: { type: 'integer', minimum: 0, nullable: true },
          fringe: { type: 'integer', minimum: 0, nullable: true },
        },
      },
    },
    diff: { type: 'object' },
    parseShapeOk: { type: 'boolean' },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
  },
};

// explain (feature 6.4): one plain-English entry per engine flag.
export const explainSchema: JSONSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['flag', 'explanation', 'suggested_fix'],
    properties: {
      flag: { type: 'string' },
      explanation: { type: 'string' },
      suggested_fix: { type: 'string' },
    },
  },
};

// draft (feature 6.5 draft-audit-response): the cover note text and the
// enclosure labels. The document set itself is assembled deterministically.
export const draftSchema: JSONSchema = {
  type: 'object',
  required: ['cover_text', 'included'],
  properties: {
    cover_text: { type: 'string' },
    included: { type: 'array', items: { type: 'string' } },
  },
};

export const SCHEMA_BY_TASK: Record<AiTask, JSONSchema> = {
  vision_extract: visionExtractSchema,
  classify: classifySchema,
  parse_determination: parseDeterminationSchema,
  explain: explainSchema,
  draft: draftSchema,
};
