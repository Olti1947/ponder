import { describe, expect, it } from 'vitest';
import { EVALUATION_JSON_INSTRUCTIONS, EVALUATION_SCHEMA, evaluationSystemPrompt } from '../../src/llm/evaluation';
import { ANALYSIS_SCHEMA, SYSTEM_PROMPT } from '../../src/llm/prompts';
import {
  ANALYSIS_CALL,
  anthropicRequest,
  evaluationCall,
  anthropicText,
  supportsEffort,
  httpFailure,
  jsonModeOf,
  openaiRequest,
  openaiText,
  SUMMARY_CALL,
} from '../../src/llm/requests';
import { SUMMARY_SCHEMA, SUMMARY_SYSTEM_PROMPT } from '../../src/llm/summary';

describe('anthropicRequest', () => {
  it('sends the system prompt, the context and the schema as structured output', () => {
    const r = anthropicRequest('claude-haiku-5-5', 'the context');
    expect(r).toMatchObject({
      model: 'claude-haiku-5-5',
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: 'the context' }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: ANALYSIS_SCHEMA } },
    });
    expect(r).not.toHaveProperty('tool_choice');
  });
});

describe('supportsEffort', () => {
  it('sends effort only to Claude models that accept it', () => {
    for (const m of ['claude-haiku-5-5', 'claude-opus-5-5', 'claude-sonnet-5', 'claude-fable-5-2', 'claude-sonnet-4-6', 'claude-opus-4-5']) {
      expect(supportsEffort(m), m).toBe(true);
    }
    for (const m of ['claude-haiku-4-5', 'claude-sonnet-4-5', 'claude-opus-4-1', 'claude-3-5-haiku-latest', 'my-proxy-model']) {
      expect(supportsEffort(m), m).toBe(false);
    }
    expect(supportsEffort('claude-sonnet-4-5-20250929')).toBe(false);
  });

  it('leaves effort out of the request for an older model', () => {
    expect(anthropicRequest('claude-haiku-4-5', 'x').output_config).not.toHaveProperty('effort');
  });
});

describe('anthropicText', () => {
  const message = (patch: object) =>
    ({ content: [{ type: 'text', text: '{"ask":false}' }], stop_reason: 'end_turn', ...patch }) as never;

  it('returns the text blocks, skipping thinking', () => {
    expect(anthropicText(message({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{}' }] }))).toEqual({ text: '{}' });
  });

  it('reports a refusal or a cut-off reply instead of parsing it', () => {
    expect(anthropicText(message({ stop_reason: 'refusal' }))).toEqual({ error: 'the model declined to answer' });
    expect(anthropicText(message({ stop_reason: 'max_tokens' }))).toMatchObject({ error: expect.stringContaining('cut off') });
  });
});

describe('openaiRequest', () => {
  it('OpenAI gets a strict JSON schema', () => {
    const { url, body } = openaiRequest('https://api.openai.com/v1/', 'gpt-5-nano', 'ctx', jsonModeOf('openai'));
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(body.response_format).toMatchObject({ type: 'json_schema', json_schema: { strict: true, schema: ANALYSIS_SCHEMA } });
  });

  it('Gemini and DeepSeek get JSON mode plus the shape in the prompt', () => {
    for (const vendor of ['gemini', 'deepseek'] as const) {
      const { body } = openaiRequest('https://x', 'm', 'ctx', jsonModeOf(vendor));
      expect(body.response_format).toEqual({ type: 'json_object' });
      expect(JSON.stringify(body.messages)).toContain('Reply with one JSON object');
    }
  });

  it('the summary call has its own prompt and a strict schema, or its shape in words', () => {
    const strict = openaiRequest('https://api.openai.com/v1', 'gpt-5-nano', 'facts', 'schema', SUMMARY_CALL);
    expect(strict.body.response_format).toMatchObject({ json_schema: { name: 'ponder_summary', strict: true, schema: SUMMARY_SCHEMA } });
    expect(JSON.stringify(strict.body.messages)).toContain('Write 3 or 4 sentences');
    const plain = openaiRequest('http://localhost:11434/v1', 'llama3', 'facts', jsonModeOf('openaiCompatible'), SUMMARY_CALL);
    expect(JSON.stringify(plain.body.messages)).toContain('{\\"summary\\": \\"…\\"}');
    expect(anthropicRequest('claude-haiku-5-5', 'facts', SUMMARY_CALL).system).toBe(SUMMARY_SYSTEM_PROMPT);
  });

  it('custom endpoints get no response_format, only the prompt', () => {
    const { body } = openaiRequest('http://localhost:11434/v1', 'llama3', 'ctx', jsonModeOf('openaiCompatible'));
    expect(body).not.toHaveProperty('response_format');
    expect(JSON.stringify(body.messages)).toContain('Reply with one JSON object');
  });
});

describe('openaiText', () => {
  it('returns the message content', () => {
    expect(openaiText({ choices: [{ message: { content: '{"ask":false}' } }] })).toEqual({ text: '{"ask":false}' });
  });

  it('reports a missing, refused or cut-off reply', () => {
    expect(openaiText({})).toMatchObject({ error: expect.any(String) });
    expect(openaiText({ choices: [{ message: { content: null, refusal: 'no' } }] })).toEqual({ error: 'the model declined to answer' });
    expect(openaiText({ choices: [{ message: { content: '{' }, finish_reason: 'length' }] })).toMatchObject({ error: expect.stringContaining('cut off') });
  });
});

describe('httpFailure', () => {
  it('tells a bad key, an empty balance, a rate limit and a wrong model apart', () => {
    expect(httpFailure(401, '')).toBe('auth');
    expect(httpFailure(403, '')).toBe('auth');
    expect(httpFailure(429, '{"error":{"code":"insufficient_quota"}}')).toBe('quota');
    expect(httpFailure(402, 'Insufficient Balance')).toBe('quota');
    expect(httpFailure(429, 'slow down')).toBe('rate');
    expect(httpFailure(404, '{"error":{"code":"model_not_found"}}')).toBe('model');
    expect(httpFailure(404, '{"error":{"message":"model \\"llama9\\" not found, try pulling it first"}}')).toBe('model');
    expect(httpFailure(400, 'The model `x` does not exist')).toBe('model');
    expect(httpFailure(500, '')).toBe('other');
  });

  it("doesn't blame the model for other 400s, such as a context that is too long", () => {
    const tooLong = JSON.stringify({
      error: {
        message: "This model's maximum context length is 128000 tokens.",
        type: 'invalid_request_error',
        param: 'messages',
        code: 'context_length_exceeded',
      },
    });
    expect(httpFailure(400, tooLong)).toBe('other');
    expect(httpFailure(400, '{"error":{"type":"invalid_request_error","message":"Invalid schema for response_format"}}')).toBe('other');
  });

  it('a 404 from a custom server points at the base URL, not the model', () => {
    expect(httpFailure(404, '404 page not found', true)).toBe('endpoint');
    expect(httpFailure(404, '404 page not found')).toBe('other');
  });
});

describe('evaluation requests', () => {
  it('send the evaluation prompt and schema instead of the analysis ones', () => {
    const spec = evaluationCall(false);
    const a = anthropicRequest('claude-haiku-5-5', 'answer context', spec);
    expect(a.system).toBe(evaluationSystemPrompt(false));
    expect(a.output_config?.format).toEqual({ type: 'json_schema', schema: EVALUATION_SCHEMA });

    const { body } = openaiRequest('https://api.openai.com/v1', 'gpt-5-nano', 'answer context', jsonModeOf('openai'), spec);
    expect(body.response_format).toEqual({ type: 'json_schema', json_schema: { name: 'ponder_evaluation', strict: true, schema: EVALUATION_SCHEMA } });
  });

  it('spell out the reply shape for vendors without a schema', () => {
    const { body } = openaiRequest('http://localhost:11434/v1', 'llama3', 'ctx', jsonModeOf('openaiCompatible'), evaluationCall(false));
    const system = (body.messages as { content: string }[])[0].content;
    expect(system).toContain(EVALUATION_JSON_INSTRUCTIONS);
  });

  it('carry the full-solutions setting into the prompt', () => {
    expect(evaluationCall(true).system).toBe(evaluationSystemPrompt(true));
    expect(evaluationCall(true).system).not.toBe(evaluationCall(false).system);
  });

  it('still default to analysis', () => {
    expect(anthropicRequest('claude-haiku-5-5', 'x').system).toBe(ANALYSIS_CALL.system);
  });
});
