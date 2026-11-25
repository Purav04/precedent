// Thin wrapper over @forge/llm (Atlassian-hosted Claude). Forces a tool call
// so we always get structured output, and falls back across model ids in case
// one is deprecated on the site.
import { chat } from '@forge/llm';
import { contentToText, extractJson } from './util.js';

export const MODELS = {
  smart: ['claude-sonnet-5', 'claude-sonnet-4-6', 'claude-sonnet-4-5-20250929'],
  fast: ['claude-haiku-4-5-20251001', 'claude-sonnet-4-6'],
};

function isModelUnavailable(err) {
  const text = `${err?.message ?? ''} ${err?.context?.responseText ?? ''}`.toLowerCase();
  return /model/.test(text) && /(not found|unsupported|unknown|invalid|deprecated|not available|not allowed)/.test(text);
}

/**
 * Call the model and return the arguments of the forced tool call.
 * @returns {Promise<{ data: object, model: string, usage?: object }>}
 */
export async function callTool({ tier = 'smart', system, user, tool, maxTokens = 4000 }) {
  const models = MODELS[tier] ?? MODELS.smart;
  let lastError;
  for (const model of models) {
    try {
      const response = await chat({
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        tools: [tool],
        tool_choice: { type: 'function', function: { name: tool.function.name } },
        max_completion_tokens: maxTokens,
      });
      const message = response?.choices?.[0]?.message;
      const call = message?.tool_calls?.find((c) => c?.function?.name === tool.function.name) ?? message?.tool_calls?.[0];
      if (call) {
        const args = call.function.arguments;
        const data = typeof args === 'string' ? extractJson(args) ?? JSON.parse(args) : args;
        return { data: data ?? {}, model, usage: response.usage };
      }
      const parsed = extractJson(contentToText(message?.content));
      if (parsed) return { data: parsed, model, usage: response.usage };
      throw new Error(`Model ${model} returned no structured output`);
    } catch (err) {
      lastError = err;
      if (!isModelUnavailable(err)) break;
      console.warn(`[precedent] model ${model} unavailable, trying next`, err?.message);
    }
  }
  console.error('[precedent] LLM call failed', lastError?.message, lastError?.context?.responseText);
  throw lastError;
}
