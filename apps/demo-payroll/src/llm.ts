// OpenAI-compatible client. Works with TokenRouter, OpenAI, OpenRouter, or any
// gateway that speaks the Chat Completions API by configuring baseURL + apiKey.

import OpenAI from "openai";

export interface LLMConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export function loadLLMConfig(): LLMConfig {
  const baseUrl = process.env.LLM_BASE_URL;
  const apiKey = process.env.LLM_API_KEY;
  const model = process.env.LLM_MODEL;
  if (!baseUrl) throw new Error("LLM_BASE_URL is not set in env");
  if (!apiKey) throw new Error("LLM_API_KEY is not set in env");
  if (!model) throw new Error("LLM_MODEL is not set in env");
  return { baseUrl, apiKey, model };
}

export function buildClient(cfg: LLMConfig): OpenAI {
  return new OpenAI({ baseURL: cfg.baseUrl, apiKey: cfg.apiKey });
}
