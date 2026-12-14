import { z } from "zod";
import { assertPaidWorkAllowed } from "./billingGuard";
import { recordUsage } from "./usage";

/**
 * The single place the app talks to a language model.
 *
 * DeepSeek speaks the OpenAI chat-completions dialect. It does NOT support
 * strict `json_schema` response formats, and its models are reasoning models
 * that reject a forced `tool_choice`. So structured output is done the honest
 * way: ask for `json_object` (which guarantees syntactically valid JSON),
 * describe the shape in the prompt, then validate with Zod and retry once with
 * the validation error fed back.
 *
 * Swapping providers means rewriting this file and nothing else.
 */

const BASE_URL = process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com";

/** The careful model. Used for anything a person will read. */
export const MODEL = process.env.DEEPSEEK_MODEL ?? "deepseek-v4-pro";
/** The cheap model, for mechanical passes over long input. */
export const MODEL_FAST = process.env.DEEPSEEK_MODEL_FAST ?? "deepseek-flash";

function apiKey(): string {
  const key = process.env.DEEPSEEK_API_KEY ?? "";
  if (!key) {
    throw new Error(
      "No DEEPSEEK_API_KEY. Put it in .env.local and restart the server.",
    );
  }
  return key;
}

type Message = { role: "system" | "user" | "assistant"; content: string };

type Usage = { prompt_tokens?: number; completion_tokens?: number };

type ChatResponse = {
  choices?: { message?: { content?: string }; finish_reason?: string }[];
  error?: { message?: string };
  usage?: Usage;
};

/**
 * Put one call down in the usage log. Every attempt counts, the ones whose
 * answer was thrown away too: they are paid for all the same. Completion
 * tokens include the reasoning, which is most of the bill.
 */
function meter(model: string, usage: Usage | undefined, ok: boolean): void {
  recordUsage({
    provider: "deepseek",
    model,
    meter: "tokens",
    inputTokens: usage?.prompt_tokens ?? 0,
    outputTokens: usage?.completion_tokens ?? 0,
    ok,
  });
}

/**
 * How hard the model thinks before answering. Both models default to "high",
 * which is most of the wait on a summary; "low" cuts the reasoning roughly in
 * half and is plenty for reading a short lesson.
 */
export type Effort = "low" | "high" | "max";

/** One call's limit, unless the caller sets its own. */
const TIMEOUT_MS = 120_000;

/**
 * The models for writing lessons and homework: the fast one first, the
 * thinking one only when it fails (F04-T06).
 *
 * Measured 3 Dec 2026 on the same real request, streamed: the lesson plan
 * took deepseek-v4-pro 105-115 s (about 90 s of thinking before the first
 * word, whatever the effort), deepseek-flash 28-35 s; the slides 99 s against
 * 21 s. On production in December v4-pro timed out on 12 of 17 lesson plans
 * and 2 of 2 homework builds, and flash - then the fallback - wrote them
 * anyway, after the wait. Side by side, flash's plans were as good or
 * better. So flash goes first; v4-pro is the fallback, with the time it
 * actually needs.
 */
export const WRITING = { model: MODEL_FAST, fallbackModel: MODEL, fallbackTimeoutMs: 180_000 } as const;

/**
 * The model was too slow, overloaded or out of reach - not wrong. Another
 * model may well answer.
 */
/**
 * Why a call came to nothing, in kinds the caller can act on (F04-T06): a
 * build says which happened instead of one blanket failure, and only the
 * kinds another model might fix are handed to the fallback.
 * - timeout: no answer in time; unreachable: no connection;
 * - busy: DeepSeek's side (5xx, 429);
 * - truncated: the answer ran into the token limit, twice.
 */
export type FailureKind = "timeout" | "unreachable" | "busy" | "truncated";

export class ModelUnavailable extends Error {
  readonly kind: FailureKind;
  constructor(message: string, kind: FailureKind = "busy") {
    super(message);
    this.kind = kind;
  }
}

/** The model answered, but twice not in the shape asked for. */
export class InvalidOutput extends Error {}

/** A failure in one word, for logs and build stats; never the payload. */
export function failureKind(e: unknown): FailureKind | "invalid" | "other" {
  if (e instanceof ModelUnavailable) return e.kind;
  if (e instanceof InvalidOutput) return "invalid";
  return "other";
}

async function chat(
  messages: Message[],
  model: string,
  maxTokens: number,
  effort: Effort | undefined,
  timeoutMs: number,
): Promise<{ content: string; usage?: Usage; finish?: string }> {
  let res: Response;
  let body: ChatResponse;
  try {
    res = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      // A hung connection would otherwise leave the tutor watching a spinner
      // forever.
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey()}`,
      },
      body: JSON.stringify({
        model,
        messages,
        response_format: { type: "json_object" },
        // Reasoning tokens come out of this budget, so keep it generous - a tight
        // cap returns an empty string rather than an error.
        max_tokens: maxTokens,
        ...(effort ? { reasoning_effort: effort } : {}),
      }),
    });
    body = (await res.json()) as ChatResponse;
  } catch (e) {
    // Nothing came back to count; a timed-out call may still be billed, but
    // there is no way to know how much.
    meter(model, undefined, false);
    const timedOut = e instanceof Error && e.name === "TimeoutError";
    throw new ModelUnavailable(
      timedOut
        ? `${model} took longer than ${Math.round(timeoutMs / 1000)} s - DeepSeek may be busy. Try again in a minute.`
        : `${model} could not be reached. Try again in a minute.`,
      timedOut ? "timeout" : "unreachable",
    );
  }

  if (!res.ok) {
    meter(model, body.usage, false);
    const message = `DeepSeek ${res.status}: ${body.error?.message ?? "request failed"}`;
    // Busy or broken on their side: worth another model. A bad key or an
    // empty balance is not.
    if (res.status >= 500 || res.status === 429) throw new ModelUnavailable(message);
    throw new Error(message);
  }

  const choice = body.choices?.[0];
  const content = choice?.message?.content ?? "";
  if (!content.trim()) {
    if (choice?.finish_reason === "length") {
      meter(model, body.usage, false);
      // A thinking model can spend the whole limit thinking. The fallback,
      // where there is one, is worth asking rather than giving up.
      throw new ModelUnavailable(`${model} hit the token limit before answering.`, "truncated");
    }
    // Happens now and then for no reason the API reports. Worth one more go.
    return { content: "", usage: body.usage };
  }
  return { content, usage: body.usage, finish: choice?.finish_reason };
}

function schemaBlock(schema: z.ZodType, name: string): string {
  const json = z.toJSONSchema(schema, { io: "output" });
  return [
    `Reply with a single JSON object and nothing else - no prose, no markdown`,
    `fence. It must validate against this JSON Schema ("${name}"):`,
    "",
    JSON.stringify(json, null, 2),
    "",
    `Every required field must be present. Use an empty array or an empty`,
    `string rather than omitting a field or writing null.`,
  ].join("\n");
}

/** Strip a ```json fence if the model adds one despite being told not to. */
function unfence(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  return (fenced ? fenced[1] : text).trim();
}

/**
 * The most text one call may carry. A two-hour lesson transcribed in full is
 * around 120k characters; anything past this is a bug or abuse, and every
 * character is paid for.
 */
const MAX_INPUT_CHARS = 150_000;

export async function complete<T>(opts: {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  schemaName: string;
  maxTokens?: number;
  model?: string;
  effort?: Effort;
  /** How long one call may take before it counts as failed. */
  timeoutMs?: number;
  /**
   * A model to ask instead when the first is too slow or overloaded - so a
   * busy hour at DeepSeek costs some polish, not the tutor's whole wait.
   */
  fallbackModel?: string;
  /**
   * Language for every human-readable string in the output. Without this the
   * model answers in whatever language the prompt happens to be written in,
   * which is English - and the people reading this do not necessarily read it.
   */
  outputLanguage?: string;
  /**
   * Also ask the fallback model when the first one answers twice in the wrong
   * shape - for a step whose failure costs the tutor the whole build.
   */
  fallbackOnInvalid?: boolean;
  /** How long the fallback model may take. Default TIMEOUT_MS. */
  fallbackTimeoutMs?: number;
}): Promise<T> {
  // E4: nothing is spent for a learner whose access is paused.
  await assertPaidWorkAllowed();
  const first = opts.model ?? MODEL;
  const models =
    opts.fallbackModel && opts.fallbackModel !== first ? [first, opts.fallbackModel] : [first];
  for (let i = 0; i < models.length; i++) {
    try {
      // The fallback gets the full limit: it is the last chance.
      return await completeWith(models[i], i === 0 ? (opts.timeoutMs ?? TIMEOUT_MS) : (opts.fallbackTimeoutMs ?? TIMEOUT_MS), opts);
    } catch (e) {
      const retry = e instanceof ModelUnavailable || (opts.fallbackOnInvalid && e instanceof InvalidOutput);
      if (!retry || i === models.length - 1) throw e;
      console.warn(`[llm] ${e.message} Asking ${models[i + 1]} instead.`);
    }
  }
  throw new Error("unreachable");
}

async function completeWith<T>(
  model: string,
  timeoutMs: number,
  opts: Parameters<typeof complete<T>>[0],
): Promise<T> {
  const { system, user, schema, schemaName } = opts;
  const maxTokens = opts.maxTokens ?? 16000;

  const language = opts.outputLanguage
    ? `\n\nWrite every human-readable string in the output in ${opts.outputLanguage}, whatever language these instructions are in. Field names stay exactly as the schema gives them.`
    : "";

  const messages: Message[] = [
    {
      role: "system",
      content: `${system}\n\n${schemaBlock(schema, schemaName)}${language}`,
    },
    {
      role: "user",
      content:
        user.length > MAX_INPUT_CHARS
          ? `${user.slice(0, MAX_INPUT_CHARS)}\n\n[cut here: input too long]`
          : user,
    },
  ];

  let lastError = "";
  let truncated = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { content: raw, usage, finish } = await chat(messages, model, maxTokens, opts.effort, timeoutMs);
    if (raw && finish === "length") {
      // Cut off mid-answer: not a mistake in the JSON, so asking for "valid
      // JSON" again only gets the same cut. Ask for the same answer shorter,
      // and leave the cut-off text out of the conversation (it is paid for
      // once already).
      meter(model, usage, false);
      truncated++;
      lastError = `${model} ran into the token limit before the answer was complete.`;
      messages.push({
        role: "user",
        content: "Your last answer was cut off at the length limit. Reply again with the whole JSON, shorter: keep every text field brief.",
      });
      continue;
    }
    if (!raw) {
      meter(model, usage, false);
      lastError = `${model} returned an empty response.`;
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(unfence(raw));
    } catch {
      meter(model, usage, false);
      lastError = "That was not valid JSON.";
      messages.push({ role: "assistant", content: raw });
      messages.push({ role: "user", content: `${lastError} Reply again, JSON only.` });
      continue;
    }

    const result = schema.safeParse(parsed);
    meter(model, usage, result.success);
    if (result.success) return result.data;

    lastError = result.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    messages.push({ role: "assistant", content: raw });
    messages.push({
      role: "user",
      content: `That JSON did not match the schema: ${lastError}. Reply again with corrected JSON only.`,
    });
  }

  // Cut off both times: another model may fit it in, so the fallback is asked.
  if (truncated === 2) throw new ModelUnavailable(lastError, "truncated");
  throw new InvalidOutput(`Model could not produce valid output: ${lastError}`);
}
