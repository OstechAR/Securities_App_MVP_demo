/**
 * Assistant prompt templates. Keeping them in one place (instead of inline in
 * onclick strings) avoids quoting/injection bugs and keeps wording consistent.
 * All prompts ask for evidence-based, non-advisory answers.
 */
export function buildPrompt(key, { symbol, range, date }) {
  switch (key) {
    case 'period':
      return { question: `Analyze the selected ${range} market-price period for ${symbol} using the supplied evidence. Describe the trend without giving investment advice.` };
    case 'date':
      return { question: `What was happening around ${date}? Use supplied evidence and do not infer causation without support.`, selectedDate: date };
    case 'compare-date':
      return { question: `Explain the market-cap and total-asset context around ${date}. Do not assume that changes in one caused changes in the other.`, selectedDate: date };
    case 'compare-period':
      return {
        question: `Analyze the selected ${range} period. Compare changes in market capitalization and reported total assets, describe the Market Cap / Assets ratio, and avoid causal or investment-advice claims.`,
        context: { range },
      };
    case 'summary':
      return { question: 'Summarize the latest reported financial and valuation context for this company.' };
    case 'risks':
      return { question: 'Summarize the latest material risk disclosures from the supplied filing evidence.' };
    case 'business':
      return { question: 'Describe the business model, reportable segments, industry and competitive position using the supplied filing evidence.' };
    case 'growth':
      return { question: 'Summarize revenue, earnings and cash-flow growth over the reported periods using the supplied evidence. Do not forecast.' };
    case 'profitability':
      return { question: 'Summarize margins, returns and free cash flow from the supplied evidence, noting any data gaps.' };
    default:
      return null;
  }
}

export const SUGGESTIONS = [
  ['summary', 'Latest financial & valuation context'],
  ['risks', 'Material risk disclosures'],
  ['business', 'Business model & segments'],
  ['period', 'Explain the selected price period'],
];
