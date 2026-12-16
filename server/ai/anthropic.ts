import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { logUsage } from './usage';
import { AiRefusal, AiUnavailable, type ChatTurn, type Generator, type JsonRequest, type Part, type StreamEvent, type StreamRequest } from './types';

/**
 * Claude through the official SDK. One client per process; the SDK itself retries
 * 429 / 5xx / connection errors twice with backoff.
 */

let client: Anthropic | undefined;

function anthropic(apiKey: string) {
  return (client ??= new Anthropic({ apiKey, maxRetries: 2, timeout: 120_000 }));
}

/**
 * These tasks don't need thinking (its tokens are billed as output and delay the first word).
 * Haiku 5.5 lets us turn it off at effort ≤ high; other current models refuse `disabled`,
 * so they keep their default.
 */
function thinking(model: string): Anthropic.ThinkingConfigParam | undefined {
  return model.startsWith('claude-haiku') ? { type: 'disabled' } : undefined;
}

function blocks(parts: Part[]): Anthropic.ContentBlockParam[] {
  return parts.map((p) =>
    p.type === 'text'
      ? { type: 'text', text: p.text }
      : { type: 'image', source: { type: 'base64', media_type: p.mime, data: p.data.toString('base64') } }
  );
}

function turn(t: ChatTurn): Anthropic.MessageParam {
  return { role: t.role, content: typeof t.content === 'string' ? t.content : blocks(t.content) };
}

function textOf(m: Anthropic.Message) {
  return m.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
}

/** Rate limits, overload and network trouble pass; a bad request or key won't */
function classify(e: unknown): unknown {
  if (
    e instanceof Anthropic.RateLimitError ||
    e instanceof Anthropic.InternalServerError ||
    e instanceof Anthropic.APIConnectionError ||
    (e instanceof Anthropic.APIError && (e.status === 529 || e.status === 503))
  ) {
    return new AiUnavailable(e.message);
  }
  return e;
}

/** A tool's input schema as JSON Schema (without the `$schema` marker) */
function inputSchema(schema: z.ZodType): Anthropic.Tool.InputSchema {
  const json = { ...(z.toJSONSchema(schema) as Record<string, unknown>) };
  delete json.$schema;
  return json as Anthropic.Tool.InputSchema;
}

export function anthropicGenerator(apiKey: string, model: string, effort: 'low' | 'medium' = 'low'): Generator {
  const api = () => anthropic(apiKey);
  const think = thinking(model);

  return {
    model,

    async json<T>(req: JsonRequest<T>): Promise<T> {
      const format = zodOutputFormat(req.schema);
      let res: Anthropic.Message;
      try {
        res = await api().messages.create({
          model,
          max_tokens: req.maxTokens ?? 1024,
          system: req.system,
          messages: [{ role: 'user', content: blocks(req.parts) }],
          ...(think ? { thinking: think } : {}),
          output_config: { effort, format },
        });
      } catch (e) {
        throw classify(e);
      }
      logUsage(req.task, model, res.usage.input_tokens, res.usage.output_tokens);
      if (res.stop_reason === 'refusal') throw new AiRefusal(res.stop_details?.category ?? null);
      if (res.stop_reason === 'max_tokens') throw new Error(`${req.task}: the answer was cut off (max_tokens)`);
      return format.parse(textOf(res)) as T;
    },

    async *stream(req: StreamRequest): AsyncGenerator<StreamEvent, void> {
      const tools: Anthropic.Tool[] | undefined = req.tools?.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: inputSchema(t.input),
      }));
      const messages = req.messages.map(turn);
      const maxRounds = req.maxToolRounds ?? 2;

      for (let round = 0; ; round++) {
        const stream = api().messages.stream(
          {
            model,
            max_tokens: req.maxTokens ?? 2048,
            system: req.system,
            messages,
            ...(tools?.length ? { tools, tool_choice: round < maxRounds ? { type: 'auto' } : { type: 'none' } } : {}),
            ...(req.think ? { thinking: { type: 'adaptive' } } : think ? { thinking: think } : {}),
            output_config: { effort },
          },
          { signal: req.signal }
        );
        let message: Anthropic.Message;
        try {
          for await (const ev of stream) {
            if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') yield { type: 'text', text: ev.delta.text };
          }
          message = await stream.finalMessage();
        } catch (e) {
          throw classify(e);
        }
        logUsage(req.task, model, message.usage.input_tokens, message.usage.output_tokens);
        if (message.stop_reason === 'refusal') throw new AiRefusal(message.stop_details?.category ?? null);

        const calls = message.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
        // max_tokens with a tool call: its input may be cut off — don't run it
        if (message.stop_reason !== 'tool_use' || calls.length === 0) return;

        messages.push({ role: 'assistant', content: message.content });
        const results: Anthropic.ToolResultBlockParam[] = [];
        for (const call of calls) {
          const tool = req.tools?.find((t) => t.name === call.name);
          const input = tool?.input.safeParse(call.input);
          if (!tool || !input?.success) {
            results.push({ type: 'tool_result', tool_use_id: call.id, is_error: true, content: 'Invalid tool call' });
            continue;
          }
          yield { type: 'tool-start', name: call.name, input: input.data };
          try {
            const out = await tool.run(input.data, req.signal);
            yield { type: 'tool-done', name: call.name, input: input.data, data: out.data };
            results.push({ type: 'tool_result', tool_use_id: call.id, content: out.text });
          } catch (e) {
            if (req.signal?.aborted) throw e;
            console.warn('[ai] tool', call.name, e instanceof Error ? e.message : e);
            yield { type: 'tool-done', name: call.name, input: input.data };
            results.push({ type: 'tool_result', tool_use_id: call.id, is_error: true, content: 'The tool failed; answer without it' });
          }
        }
        messages.push({ role: 'user', content: results });
      }
    },
  };
}
