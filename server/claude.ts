// One place for the app's Claude calls (critic, brainstorm, cited-value proposals).
//
// Current models (e.g. claude-sonnet-5-5, the default in .env.example) think adaptively by default,
// and thinking tokens count against max_tokens. A small max_tokens can be spent entirely on thinking,
// leaving no text (stop_reason "max_tokens"). So: a generous max_tokens for non-streaming calls, and
// output_config.effort to bound depth and cost (Sonnet 5.5 defaults to "high").
// @anthropic-ai/sdk 0.39 predates output_config in its types but sends the body as given.

import Anthropic from "@anthropic-ai/sdk";

export type Effort = "low" | "medium" | "high";

export const MODEL = () => process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";

/** Send one system + user message and return the text. Throws a clear error if no usable text came back. */
export async function askClaude(opts: { system: string; user: string | Anthropic.ContentBlockParam[]; effort?: Effort; maxTokens?: number }): Promise<string> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const params = {
    model: MODEL(),
    max_tokens: opts.maxTokens ?? 16000,
    output_config: { effort: opts.effort ?? "medium" },
    system: opts.system,
    messages: [{ role: "user", content: opts.user }],
  } as unknown as Anthropic.MessageCreateParamsNonStreaming;
  const msg = await client.messages.create(params);

  const stop = msg.stop_reason as string;
  if (stop === "refusal") throw new Error("Claude declined this request (stop_reason refusal).");
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  if (stop === "max_tokens") throw new Error(`Claude's reply was cut off at max_tokens (${text.length} chars of text).`);
  if (!text.trim()) throw new Error(`Claude returned no text (stop_reason ${stop}).`);
  return text;
}

/** The JSON object in a reply (models sometimes wrap it in prose or a code fence). */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("No JSON object in Claude reply");
  return JSON.parse(text.slice(start, end + 1));
}
