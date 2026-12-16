import { GoogleGenAI, Type } from '@google/genai';
import type { FirestoreRestClient } from '@/lib/firebase/firestoreRest';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export interface AiUsageRecord {
  id: string;
  organisation_id: string;
  actor_id: string;
  lead_id?: string | null;
  provider: string;
  model: string;
  prompt_version: string;
  call_type: 'analysis' | 'pitch' | 'verifier';
  latency_ms: number;
  tokens_used: number;
  status: 'success' | 'error';
  error?: string | null;
  created_at: string;
}

export interface AiStructuredRequest {
  systemInstruction: string;
  prompt: string;
  schema?: any;
  temperature?: number;
  maxOutputTokens?: number;
  promptVersion?: string;
  callType: 'analysis' | 'pitch' | 'verifier';
  organisationId: string;
  actorId: string;
  leadId?: string | null;
}

export interface AiStructuredResult<T> {
  data: T;
  rawText: string;
  provider: string;
  model: string;
  promptVersion: string;
  latencyMs: number;
  tokensUsed: number;
}

export interface AiProvider {
  generateStructured<T>(req: AiStructuredRequest): Promise<AiStructuredResult<T>>;
}

export interface GeminiInteractionsClient {
  interactions: {
    create(params: Record<string, unknown>): Promise<{
      id?: string;
      status?: string;
      output_text?: string;
      steps?: Array<{
        type?: string;
        content?: Array<{ type?: string; text?: string }>;
      }>;
      errors?: Array<{ message?: string; code?: string | number }>;
      usage?: {
        total_tokens?: number;
        total_input_tokens?: number;
        total_output_tokens?: number;
      };
    }>;
  };
}

export const DAILY_ORG_AI_CALL_LIMIT = 100;

export function getConfiguredGeminiModel(): string {
  const configured = process.env.GEMINI_MODEL?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_GEMINI_MODEL;
}

const GENAI_TYPE_MAP: Record<string, string> = {
  [Type.OBJECT]: 'object',
  [Type.ARRAY]: 'array',
  [Type.STRING]: 'string',
  [Type.NUMBER]: 'number',
  [Type.INTEGER]: 'integer',
  [Type.BOOLEAN]: 'boolean',
  [Type.NULL]: 'null',
};

export function toJsonSchema(schema: unknown): Record<string, unknown> | undefined {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return undefined;
  }

  const record = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(record)) {
    if (key === 'type' && typeof value === 'string') {
      out.type = GENAI_TYPE_MAP[value] || value.toLowerCase();
    } else if (key === 'properties' && value && typeof value === 'object') {
      const props: Record<string, unknown> = {};
      for (const [propName, propVal] of Object.entries(value as Record<string, unknown>)) {
        props[propName] = toJsonSchema(propVal) ?? propVal;
      }
      out.properties = props;
    } else if (key === 'items' && value && typeof value === 'object') {
      out.items = toJsonSchema(value) ?? value;
    } else {
      out[key] = value;
    }
  }

  return out;
}

function extractInteractionText(interaction: {
  output_text?: string;
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
  }>;
}): string {
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text;
  }

  if (Array.isArray(interaction.steps)) {
    const parts: string[] = [];
    for (const step of interaction.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const block of step.content) {
          if (block?.type === 'text' && typeof block.text === 'string') {
            parts.push(block.text);
          }
        }
      }
    }
    return parts.join('');
  }

  return '';
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

export class GeminiAiProvider implements AiProvider {
  private readonly defaultModel: string;
  private readonly clientFactory: (apiKey: string) => GeminiInteractionsClient;

  constructor(
    private readonly db?: FirestoreRestClient,
    clientFactory?: (apiKey: string) => GeminiInteractionsClient
  ) {
    this.defaultModel = getConfiguredGeminiModel();
    this.clientFactory =
      clientFactory ||
      ((apiKey: string) => new GoogleGenAI({ apiKey }) as unknown as GeminiInteractionsClient);
  }

  async checkOrgAiLimit(organisationId: string): Promise<void> {
    if (!this.db) return;

    // Check usage within the last 24 hours
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    try {
      const recentCalls = await this.db.listByOrg<AiUsageRecord>('ai_usage', organisationId, {
        where: { organisation_id: organisationId },
        limit: DAILY_ORG_AI_CALL_LIMIT + 5,
      });

      const todayCalls = recentCalls.filter((c) => c.created_at >= oneDayAgo);
      if (todayCalls.length >= DAILY_ORG_AI_CALL_LIMIT) {
        throw new Error(
          `Daily AI call limit (${DAILY_ORG_AI_CALL_LIMIT} calls/day) exceeded for this organisation. Reset in 24 hours.`
        );
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('limit')) {
        throw err;
      }
      // If collection doesn't exist yet or query fails, allow proceed
    }
  }

  async logAiUsage(params: {
    organisationId: string;
    actorId: string;
    leadId?: string | null;
    model: string;
    promptVersion: string;
    callType: 'analysis' | 'pitch' | 'verifier';
    latencyMs: number;
    tokensUsed: number;
    status: 'success' | 'error';
    error?: string | null;
  }): Promise<void> {
    if (!this.db) return;
    try {
      await this.db.createDoc<AiUsageRecord>(
        'ai_usage',
        {
          organisation_id: params.organisationId,
          actor_id: params.actorId,
          lead_id: params.leadId ?? null,
          provider: 'gemini',
          model: params.model,
          prompt_version: params.promptVersion,
          call_type: params.callType,
          latency_ms: params.latencyMs,
          tokens_used: params.tokensUsed,
          status: params.status,
          error: params.error ?? null,
          created_at: new Date().toISOString(),
        },
        { hasUpdatedAt: false }
      );
    } catch (err) {
      console.warn('Failed to record ai_usage entry:', err);
    }
  }

  async generateStructured<T>(req: AiStructuredRequest): Promise<AiStructuredResult<T>> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured on the server.');
    }

    await this.checkOrgAiLimit(req.organisationId);

    const modelName = this.defaultModel;
    const promptVersion = req.promptVersion || 'v1.0';
    const startTime = Date.now();
    const jsonSchema = toJsonSchema(req.schema);
    const ai = this.clientFactory(apiKey);

    // Transient error retry logic (max 1 retry)
    let lastError: Error | null = null;
    let interaction: Awaited<ReturnType<GeminiInteractionsClient['interactions']['create']>> | null =
      null;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        interaction = await ai.interactions.create({
          model: modelName,
          input: req.prompt,
          system_instruction: req.systemInstruction,
          store: false,
          generation_config: {
            temperature: req.temperature ?? 0.2,
            max_output_tokens: req.maxOutputTokens ?? 2048,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            ...(jsonSchema ? { schema: jsonSchema } : {}),
          },
        });

        if (interaction?.status === 'failed' || (interaction?.errors && interaction.errors.length > 0)) {
          const faultMsg =
            interaction.errors?.map((e) => e.message).filter(Boolean).join('; ') ||
            `Gemini interaction failed with status "${interaction?.status}"`;
          throw new Error(faultMsg);
        }

        lastError = null;
        break;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        // Retry only on transient errors
        const isTransient = /503|429|RESOURCE_EXHAUSTED|UNAVAILABLE|timeout|ECONNRESET/i.test(
          lastError.message
        );
        if (!isTransient || attempt === 1) {
          break;
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
    }

    const latencyMs = Date.now() - startTime;

    if (lastError || !interaction) {
      await this.logAiUsage({
        organisationId: req.organisationId,
        actorId: req.actorId,
        leadId: req.leadId,
        model: modelName,
        promptVersion,
        callType: req.callType,
        latencyMs,
        tokensUsed: 0,
        status: 'error',
        error: lastError?.message || 'Empty response from AI',
      });
      throw lastError || new Error('Empty response from AI provider.');
    }

    const rawText = extractInteractionText(interaction);
    const tokensUsed =
      interaction.usage?.total_tokens ||
      (interaction.usage?.total_input_tokens || 0) +
        (interaction.usage?.total_output_tokens || 0);

    let parsedData: T;
    try {
      parsedData = JSON.parse(stripJsonCodeFences(rawText)) as T;
    } catch (parseErr) {
      await this.logAiUsage({
        organisationId: req.organisationId,
        actorId: req.actorId,
        leadId: req.leadId,
        model: modelName,
        promptVersion,
        callType: req.callType,
        latencyMs,
        tokensUsed,
        status: 'error',
        error: `JSON parse error: ${parseErr instanceof Error ? parseErr.message : 'Invalid JSON'}`,
      });
      throw new Error(`AI generated invalid JSON: ${rawText.slice(0, 200)}`);
    }

    await this.logAiUsage({
      organisationId: req.organisationId,
      actorId: req.actorId,
      leadId: req.leadId,
      model: modelName,
      promptVersion,
      callType: req.callType,
      latencyMs,
      tokensUsed,
      status: 'success',
    });

    return {
      data: parsedData,
      rawText,
      provider: 'gemini',
      model: modelName,
      promptVersion,
      latencyMs,
      tokensUsed,
    };
  }
}

export class MockAiProvider implements AiProvider {
  constructor(private readonly mockData: any) {}

  async generateStructured<T>(req: AiStructuredRequest): Promise<AiStructuredResult<T>> {
    return {
      data: this.mockData as T,
      rawText: JSON.stringify(this.mockData),
      provider: 'mock',
      model: 'mock-model',
      promptVersion: req.promptVersion || 'v1.0',
      latencyMs: 50,
      tokensUsed: 120,
    };
  }
}
