import 'server-only';

/** $ per 1M tokens: input / output. Unknown models are logged without a price. */
const PRICES: Record<string, [number, number]> = {
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-sonnet-5-5': [2, 10],
  'claude-opus-5-5': [4, 20],
  'voyage-4': [0.06, 0],
  'voyage-4-lite': [0.02, 0],
  'voyage-4-large': [0.12, 0],
};

/** One line per model call: what for, which model, tokens and roughly how much it cost */
export function logUsage(task: string, model: string, input: number, output = 0) {
  const price = PRICES[model];
  const cost = price ? ` ≈$${((input * price[0] + output * price[1]) / 1e6).toFixed(5)}` : '';
  console.log(`[ai] ${task} ${model} in=${input}${output ? ` out=${output}` : ''}${cost}`);
}
