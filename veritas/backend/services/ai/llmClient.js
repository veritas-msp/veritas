import fetch from "node-fetch";
import {
  getAiConfig,
  assertAiFeatureEnabled,
  normalizeAiProvider,
  getDefaultModelForProvider,
  AI_PROVIDER_BASE_URLS,
  mapPriorityScoreToTicketPriority,
} from "../../utils/ai/aiSettings.js";
import { assertAiQuotaAvailable, recordAiUsage } from "./aiUsageService.js";
import { isCommunity } from "../../utils/platform/edition.js";
const AI_REQUEST_TIMEOUT_MS = 60_000;
function aiRequestSignal(callerSignal) {
  const timeout = AbortSignal.timeout(AI_REQUEST_TIMEOUT_MS);
  return callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
}
async function fetchAi(url, options = {}) {
  const { signal: callerSignal, ...rest } = options;
  const signal = aiRequestSignal(callerSignal);
  try {
    return await fetch(url, { ...rest, signal });
  } catch (error) {
    if (signal.aborted && !callerSignal?.aborted) {
      const err = new Error(`AI provider did not respond within ${AI_REQUEST_TIMEOUT_MS / 1000} s`);
      err.code = "AI_PROVIDER_ERROR";
      err.cause = error;
      throw err;
    }
    throw error;
  }
}
const AI_LOCALES = {
  fr: {
    code: "fr",
    name: "French",
    outputInstruction:
      "Write ALL user-facing JSON text values (summary, insights, priorities, watchpoints, critical, strengths, risks, nextActions, reply, reason, title, checklist items, hypotheses, nextSteps, questionsToAsk, notes, text, etc.) in French. Keep JSON keys in English exactly as specified.",
  },
  en: {
    code: "en",
    name: "English",
    outputInstruction:
      "Write ALL user-facing JSON text values (summary, insights, priorities, watchpoints, critical, strengths, risks, nextActions, reply, reason, title, checklist items, hypotheses, nextSteps, questionsToAsk, notes, text, etc.) in English. Keep JSON keys in English exactly as specified.",
  },
  de: {
    code: "de",
    name: "German",
    outputInstruction:
      "Write ALL user-facing JSON text values (summary, insights, priorities, watchpoints, critical, strengths, risks, nextActions, reply, reason, title, checklist items, hypotheses, nextSteps, questionsToAsk, notes, text, etc.) in German. Keep JSON keys in English exactly as specified.",
  },
  it: {
    code: "it",
    name: "Italian",
    outputInstruction:
      "Write ALL user-facing JSON text values (summary, insights, priorities, watchpoints, critical, strengths, risks, nextActions, reply, reason, title, checklist items, hypotheses, nextSteps, questionsToAsk, notes, text, etc.) in Italian. Keep JSON keys in English exactly as specified.",
  },
  es: {
    code: "es",
    name: "Spanish",
    outputInstruction:
      "Write ALL user-facing JSON text values (summary, insights, priorities, watchpoints, critical, strengths, risks, nextActions, reply, reason, title, checklist items, hypotheses, nextSteps, questionsToAsk, notes, text, etc.) in Spanish. Keep JSON keys in English exactly as specified.",
  },
};
function resolveAiLocale(locale) {
  const code = String(locale || "fr")
    .toLowerCase()
    .trim()
    .slice(0, 2);
  return AI_LOCALES[code] || AI_LOCALES.fr;
}
function withLocaleInstruction(baseSystem, locale) {
  const aiLocale = resolveAiLocale(locale);
  return `${baseSystem}\n\n${aiLocale.outputInstruction}`;
}
function truncate(text, max = 6000) {
  const s = String(text || "");
  if (s.length <= max) return s;
  return `${s.slice(0, max)}…`;
}
function extractJsonObject(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}
async function callOpenAiCompatible({
  baseUrl,
  apiKey,
  model,
  system,
  user,
  temperature = 0.3,
  jsonMode = true,
  maxTokens = null,
}) {
  const root = String(baseUrl || "").replace(/\/$/, "");
  const body = {
    model,
    temperature,
    messages: [
      {
        role: "system",
        content: system,
      },
      {
        role: "user",
        content: user,
      },
    ],
  };
  const tokenLimit = Number(maxTokens);
  if (Number.isFinite(tokenLimit) && tokenLimit >= 256) {
    body.max_tokens = Math.min(8000, Math.round(tokenLimit));
  }
  if (jsonMode) {
    body.response_format = {
      type: "json_object",
    };
  }
  const response = await fetchAi(`${root}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data?.error?.message || `LLM HTTP ${response.status}`);
    err.code = "AI_PROVIDER_ERROR";
    throw err;
  }
  return {
    content: data?.choices?.[0]?.message?.content || "",
    promptTokens: data?.usage?.prompt_tokens || 0,
    completionTokens: data?.usage?.completion_tokens || 0,
  };
}
async function callAnthropic({ apiKey, model, system, user, temperature = 0.3, maxTokens = 1200 }) {
  const response = await fetchAi("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: Math.max(256, Math.min(8000, Number(maxTokens) || 1200)),
      temperature,
      system,
      messages: [
        {
          role: "user",
          content: `${user}\n\nRespond only with valid JSON.`,
        },
      ],
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data?.error?.message || `Anthropic HTTP ${response.status}`);
    err.code = "AI_PROVIDER_ERROR";
    throw err;
  }
  const content = Array.isArray(data?.content)
    ? data.content.map((part) => part?.text || "").join("\n")
    : "";
  return {
    content,
    promptTokens: data?.usage?.input_tokens || 0,
    completionTokens: data?.usage?.output_tokens || 0,
  };
}
/** AI is a Veritas Pro integration: refused in Community whoever asks (routes or background jobs). */
function assertAiEdition() {
  if (!isCommunity()) return;
  const err = new Error("Feature reserved for Veritas Pro");
  err.code = "PRO_FEATURE_REQUIRED";
  throw err;
}
async function completeAiJson(opts) {
  assertAiEdition();
  const config = await getAiConfig();
  if (!config.configured) {
    const err = new Error("AI is not configured or is disabled (Admin → Integrations → AI)");
    err.code = "AI_NOT_CONFIGURED";
    throw err;
  }
  assertAiFeatureEnabled(config, opts.feature);
  await assertAiQuotaAvailable(config, opts.feature);
  let result;
  try {
    if (config.provider === "anthropic") {
      result = await callAnthropic({
        apiKey: config.apiKey,
        model: config.model,
        system: opts.system,
        user: opts.user,
        temperature: opts.temperature,
        maxTokens: opts.maxTokens,
      });
    } else {
      const baseUrl = AI_PROVIDER_BASE_URLS[config.provider] || AI_PROVIDER_BASE_URLS.openai;
      result = await callOpenAiCompatible({
        baseUrl,
        apiKey: config.apiKey,
        model: config.model,
        system: opts.system,
        user: opts.user,
        temperature: opts.temperature,
        jsonMode: config.provider === "openai",
        maxTokens: opts.maxTokens,
      });
    }
  } catch (err) {
    await recordAiUsage({
      userId: opts.userId || null,
      feature: opts.feature,
      provider: config.provider,
      model: config.model,
      success: false,
      errorMessage: err.message,
    }).catch(() => {});
    throw err;
  }
  await recordAiUsage({
    userId: opts.userId || null,
    feature: opts.feature,
    provider: config.provider,
    model: config.model,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    success: true,
  }).catch(() => {});
  const parsed = extractJsonObject(result.content);
  if (!parsed || typeof parsed !== "object") {
    const err = new Error("Invalid AI response (JSON expected)");
    err.code = "AI_BAD_RESPONSE";
    throw err;
  }
  return {
    data: parsed,
    usage: {
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
      totalTokens: (result.promptTokens || 0) + (result.completionTokens || 0),
    },
    provider: config.provider,
    model: config.model,
  };
}
const TICKET_ENRICH_MODES = {
  enrich: {
    temperature: 0.35,
    maxTokens: 2200,
    instruction:
      "Deeply enrich the agent's draft (not a light spellcheck). Rewrite for clarity, flow and a professional warm helpdesk register. Expand telegraphic notes into complete sentences. Add a fitting greeting and closing if missing on public replies. Structure with short paragraphs. Make implied next steps explicit.",
  },
  professional: {
    temperature: 0.3,
    maxTokens: 2000,
    instruction:
      "Rewrite in a more formal, precise corporate MSP register. Polished, confident, no slang or filler. Keep it human, not stiff.",
  },
  friendly: {
    temperature: 0.4,
    maxTokens: 2200,
    instruction:
      "Rewrite warmer and more empathetic while staying professional. Acknowledge the customer's situation. Use a natural, reassuring helpdesk voice.",
  },
  shorten: {
    temperature: 0.2,
    maxTokens: 1400,
    instruction:
      "Make the draft significantly more concise. Cut filler and repetition. Keep every fact, name, URL and commitment. Prefer short sentences.",
  },
  expand: {
    temperature: 0.4,
    maxTokens: 2600,
    instruction:
      "Develop the draft: complete the ideas already present, add a clear greeting/closing on public replies, explain next steps that are already implied, and improve readability. Do not add new technical claims.",
  },
  rephrase: {
    temperature: 0.45,
    maxTokens: 2200,
    instruction:
      "Rewrite with different wording and sentence structure while keeping the exact same meaning, facts and intent.",
  },
  simplify: {
    temperature: 0.25,
    maxTokens: 2000,
    instruction:
      "Rewrite in plain language. Short sentences, no jargon, easy for a non-technical customer. Keep all facts.",
  },
  bullets: {
    temperature: 0.25,
    maxTokens: 2000,
    instruction:
      "Restructure as a clear bullet list (HTML <ul><li> if HTML). Keep a one-line intro and a short closing on public replies. Each bullet is one action or fact.",
  },
  steps: {
    temperature: 0.3,
    maxTokens: 2200,
    instruction:
      "Turn the draft into a numbered action plan (HTML <ol><li> if HTML): what was done / what the customer should do / what happens next. Brief intro, then steps.",
  },
};
export const TICKET_ENRICH_MODE_IDS = Object.keys(TICKET_ENRICH_MODES);
export async function suggestTicketReply({
  title,
  description,
  comments = [],
  locale = "fr",
  internal = false,
  userId = null,
}) {
  const aiLocale = resolveAiLocale(locale);
  const thread = (Array.isArray(comments) ? comments : [])
    .slice(-12)
    .map((c) => {
      const who = c.is_internal || c.isInternal ? "interne" : "public";
      const author = c.author_name || c.authorName || "agent";
      return `[${who}] ${author}: ${truncate(c.content || c.body || "", 800)}`;
    })
    .join("\n");
  const system = withLocaleInstruction(
    internal
      ? 'You are an MSP helpdesk copilot for Veritas. Draft a concise internal note for agents. Never invent credentials or guarantees. Return JSON: {"reply": "..."}.'
      : 'You are an MSP helpdesk copilot for Veritas. Draft the FIRST customer-facing reply: technical, courteous, and clear. Acknowledge the issue, give 2–4 simple immediate troubleshooting tips the user can try now, and say what the team will check next. Never invent credentials, root causes as facts, SLAs or guarantees. Return JSON: {"reply": "..."}.',
    locale,
  );
  const user = [
    `Language: ${aiLocale.code} (${aiLocale.name})`,
    `Mode: ${internal ? "internal agent note" : "automatic first customer reply"}`,
    `Title: ${truncate(title, 300)}`,
    `Description: ${truncate(description, 2500)}`,
    thread ? `Thread:\n${thread}` : "Thread: (empty)",
  ].join("\n\n");
  const result = await completeAiJson({
    feature: internal ? "suggest_internal_note" : "suggest_reply",
    system,
    user,
    userId,
    temperature: 0.35,
  });
  const reply = String(result.data.reply || result.data.text || "").trim();
  if (!reply) {
    const err = new Error("Empty suggestion");
    err.code = "AI_EMPTY";
    throw err;
  }
  return {
    reply,
    ...result,
  };
}
export async function correctTicketDraft({
  text,
  locale = "fr",
  userId = null,
  internal = false,
  title = "",
  description = "",
  comments = [],
  mode = "enrich",
}) {
  const aiLocale = resolveAiLocale(locale);
  const draft = truncate(String(text || "").trim(), 6000);
  if (!draft) {
    const err = new Error("Empty draft");
    err.code = "AI_EMPTY";
    throw err;
  }
  const resolvedMode = TICKET_ENRICH_MODES[mode] ? mode : "enrich";
  const modeSpec = TICKET_ENRICH_MODES[resolvedMode];
  const thread = (Array.isArray(comments) ? comments : [])
    .slice(-8)
    .map((c) => {
      const who = c.is_internal || c.isInternal ? "interne" : "public";
      const author = c.author_name || c.authorName || "agent";
      return `[${who}] ${author}: ${truncate(c.content || c.body || "", 500)}`;
    })
    .join("\n");
  const system = withLocaleInstruction(
    `You are a senior MSP helpdesk editor for Veritas.

Task: ${modeSpec.instruction}

Always:
- Fix spelling, grammar, punctuation and clumsy wording unless the mode is purely structural.
- Keep the SAME language as the draft.
- Preserve the agent's intent, decision, and who is asked to do what.

Never:
- Invent facts, diagnostics, root causes, credentials, SLAs, deadlines, prices or guarantees that are not in the draft or ticket context.
- Drop names, URLs, ticket numbers, emails, phone numbers or technical identifiers.
- Turn an internal note into a customer email or vice versa.

HTML: if the draft contains HTML, preserve useful tags (p, br, ul, ol, li, b, strong, i, em, a) and return valid HTML in "text". Otherwise return plain text with line breaks.

Return JSON: {"text": "..."}.`,
    locale,
  );
  const user = [
    `Language UI: ${aiLocale.code} (${aiLocale.name})`,
    `Mode: ${internal ? "internal agent note (colleagues only)" : "customer-facing public reply"}`,
    `Rewrite style: ${resolvedMode}`,
    title ? `Ticket title: ${truncate(title, 300)}` : null,
    description ? `Ticket description: ${truncate(description, 1500)}` : null,
    thread ? `Recent thread:\n${thread}` : null,
    `Agent draft to transform:\n${draft}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const result = await completeAiJson({
    feature: "correct_text",
    system,
    user,
    userId,
    temperature: modeSpec.temperature,
    maxTokens: modeSpec.maxTokens,
  });
  const corrected = String(
    result.data.text || result.data.reply || result.data.corrected || "",
  ).trim();
  if (!corrected) {
    const err = new Error("Empty correction");
    err.code = "AI_EMPTY";
    throw err;
  }
  return {
    text: corrected,
    mode: resolvedMode,
    ...result,
  };
}
export async function suggestTicketResolve({
  title,
  description,
  comments = [],
  interventionType = null,
  actionType = null,
  locale = "fr",
  userId = null,
}) {
  const aiLocale = resolveAiLocale(locale);
  const thread = (Array.isArray(comments) ? comments : [])
    .slice(-10)
    .map((c) => truncate(c.content || "", 600))
    .join("\n---\n");
  const system = withLocaleInstruction(
    'You are an MSP helpdesk copilot. Draft a short resolution summary for closing a ticket. Return JSON: {"reason": "..."}.',
    locale,
  );
  const user = [
    `Language: ${aiLocale.code} (${aiLocale.name})`,
    `Title: ${truncate(title, 300)}`,
    `Description: ${truncate(description, 2000)}`,
    interventionType ? `Intervention type: ${interventionType}` : null,
    actionType ? `Action: ${actionType}` : null,
    thread ? `Context:\n${thread}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");
  const result = await completeAiJson({
    feature: "suggest_resolve",
    system,
    user,
    userId,
    temperature: 0.3,
  });
  const reason = String(result.data.reason || result.data.reply || "").trim();
  if (!reason) {
    const err = new Error("Empty closure draft");
    err.code = "AI_EMPTY";
    throw err;
  }
  return {
    reason,
    ...result,
  };
}
export async function generateRunbookChecklist({
  criterionKey,
  criterionLabel = null,
  title = null,
  existingChecklist = [],
  locale = "fr",
  userId = null,
}) {
  const aiLocale = resolveAiLocale(locale);
  const system = withLocaleInstruction(
    'You write MSP monitoring runbooks. Return JSON: {"title": "...", "checklist": ["step1", "step2", ...], "priority": "low|normal|high|urgent"}. 4 to 8 concrete steps.',
    locale,
  );
  const user = [
    `Language: ${aiLocale.code} (${aiLocale.name})`,
    `Alert type: ${criterionKey}`,
    criterionLabel ? `Label: ${criterionLabel}` : null,
    title ? `Current title: ${title}` : null,
    existingChecklist?.length
      ? `Current checklist:\n${existingChecklist.map((s, i) => `${i + 1}. ${s}`).join("\n")}`
      : "Current checklist: (empty)",
  ]
    .filter(Boolean)
    .join("\n\n");
  const result = await completeAiJson({
    feature: "generate_runbook",
    system,
    user,
    userId,
    temperature: 0.4,
  });
  const checklist = Array.isArray(result.data.checklist)
    ? result.data.checklist.map((s) => String(s || "").trim()).filter(Boolean)
    : [];
  if (!checklist.length) {
    const err = new Error("Generated checklist is empty");
    err.code = "AI_EMPTY";
    throw err;
  }
  const priority = ["low", "normal", "high", "urgent"].includes(
    String(result.data.priority || "").toLowerCase(),
  )
    ? String(result.data.priority).toLowerCase()
    : "normal";
  return {
    title: String(result.data.title || title || criterionLabel || criterionKey).trim(),
    checklist,
    priority,
    ...result,
  };
}
export async function suggestTicketPriority({
  title,
  description,
  type = null,
  category = null,
  locale = "fr",
  userId = null,
}) {
  const aiLocale = resolveAiLocale(locale);
  const system = withLocaleInstruction(
    'You are an MSP triage assistant. Score ticket priority from 1 (most critical) to 5 (least critical) using impact and urgency. Return JSON: {"score":1,"impact":"low|medium|high","urgency":"low|medium|high","rationale":"one short sentence"}. score must be an integer 1-5. Do not invent facts not present in the ticket.',
    locale,
  );
  const user = [
    `Language: ${aiLocale.code} (${aiLocale.name})`,
    type ? `Type: ${type}` : null,
    category ? `Category: ${category}` : null,
    `Title: ${truncate(title, 300)}`,
    `Description: ${truncate(description, 2500) || "(empty)"}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const result = await completeAiJson({
    feature: "auto_priority",
    system,
    user,
    userId,
    temperature: 0.2,
    maxTokens: 400,
  });
  let score = Number.parseInt(String(result.data.score ?? result.data.priority ?? ""), 10);
  if (!Number.isFinite(score) || score < 1 || score > 5) score = 3;
  const normalizeLevel = (value) => {
    const v = String(value || "")
      .toLowerCase()
      .trim();
    if (["low", "bas", "faible"].includes(v)) return "low";
    if (["high", "élevé", "eleve", "critique", "critical"].includes(v)) return "high";
    return "medium";
  };
  return {
    score,
    priority: mapPriorityScoreToTicketPriority(score),
    impact: normalizeLevel(result.data.impact),
    urgency: normalizeLevel(result.data.urgency),
    rationale: String(result.data.rationale || result.data.reason || "").trim(),
    ...result,
  };
}
export async function helpDiagnoseTicket({
  title,
  description,
  comments = [],
  priority = null,
  category = null,
  locale = "fr",
  userId = null,
}) {
  const aiLocale = resolveAiLocale(locale);
  const thread = (Array.isArray(comments) ? comments : [])
    .slice(-15)
    .map((c) => {
      const who = c.is_internal || c.isInternal ? "interne" : "public";
      const author = c.author_name || c.authorName || "agent";
      return `[${who}] ${author}: ${truncate(c.content || c.body || "", 700)}`;
    })
    .join("\n");
  const system = withLocaleInstruction(
    'You are an MSP senior engineer coaching a helpdesk agent. Do not invent credentials or claim fixes. Return JSON: {"summary":"...","hypotheses":["..."],"nextSteps":["..."],"questionsToAsk":["..."]}. Keep each list to 2-5 short items.',
    locale,
  );
  const user = [
    `Language: ${aiLocale.code} (${aiLocale.name})`,
    `Title: ${truncate(title, 300)}`,
    priority ? `Priority: ${priority}` : null,
    category ? `Category: ${category}` : null,
    `Description: ${truncate(description, 2500)}`,
    thread ? `Thread:\n${thread}` : "Thread: (empty)",
  ]
    .filter(Boolean)
    .join("\n\n");
  const result = await completeAiJson({
    feature: "help_me",
    system,
    user,
    userId,
    temperature: 0.35,
  });
  const asList = (value) =>
    (Array.isArray(value) ? value : [])
      .map((item) => String(item || "").trim())
      .filter(Boolean)
      .slice(0, 6);
  return {
    summary: String(result.data.summary || "").trim(),
    hypotheses: asList(result.data.hypotheses),
    nextSteps: asList(result.data.nextSteps || result.data.next_steps),
    questionsToAsk: asList(result.data.questionsToAsk || result.data.questions_to_ask),
    ...result,
  };
}
export async function generateSupportTicketRunbook({
  title,
  description,
  comments = [],
  priority = null,
  category = null,
  locale = "fr",
  userId = null,
}) {
  const aiLocale = resolveAiLocale(locale);
  const thread = (Array.isArray(comments) ? comments : [])
    .slice(-10)
    .map((c) => truncate(c.content || c.body || "", 500))
    .join("\n---\n");
  const system = withLocaleInstruction(
    'You are a senior MSP engineer writing technician assistance for ONE support ticket. Return JSON: {"title":"...","summary":"short diagnosis","hypotheses":["probable cause 1",...],"tools":["tool or command 1",...],"checklist":["actionable step 1",...]}. Provide 2–5 hypotheses, 2–6 tools/commands, and 4–8 concrete checklist steps. Do not invent credentials or claim the root cause is proven.',
    locale,
  );
  const user = [
    `Language: ${aiLocale.code} (${aiLocale.name})`,
    `Title: ${truncate(title, 300)}`,
    priority ? `Priority: ${priority}` : null,
    category ? `Category: ${category}` : null,
    `Description: ${truncate(description, 2500)}`,
    thread ? `Context:\n${thread}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");
  const result = await completeAiJson({
    feature: "ticket_runbook",
    system,
    user,
    userId,
    temperature: 0.35,
  });
  const asList = (value) =>
    (Array.isArray(value) ? value : [])
      .map((item) => String(item || "").trim())
      .filter(Boolean)
      .slice(0, 8);
  const checklist = asList(result.data.checklist);
  if (!checklist.length) {
    const err = new Error("Generated checklist is empty");
    err.code = "AI_EMPTY";
    throw err;
  }
  return {
    title: String(result.data.title || title || "Runbook").trim(),
    summary: String(result.data.summary || result.data.diagnosis || "").trim(),
    hypotheses: asList(result.data.hypotheses || result.data.causes || result.data.probableCauses),
    tools: asList(result.data.tools || result.data.commands),
    checklist,
    ...result,
  };
}
export async function enrichAlertRunbook({
  criterionKey,
  criterionLabel = null,
  equipmentName = null,
  equipmentFamily = null,
  source = null,
  detail = null,
  baseRunbook = null,
  ticketTitle = null,
  ticketDescription = null,
  locale = "fr",
}) {
  // Background enrichment of monitoring alerts: skipped silently in Community.
  if (isCommunity()) return null;
  const config = await getAiConfig();
  if (!config.configured || !config.features?.enrichMonitoringAlerts) {
    return null;
  }
  const aiLocale = resolveAiLocale(locale);
  const system = withLocaleInstruction(
    'You are an MSP engineer. Enrich a runbook checklist for ONE concrete alert. Return JSON: {"checklist": ["..."], "notes": "short internal context"}. 3 to 8 actionable steps specific to the provided detail. Do not repeat secrets.',
    locale,
  );
  const baseChecklist = Array.isArray(baseRunbook?.checklist) ? baseRunbook.checklist : [];
  const user = [
    `Language: ${aiLocale.code} (${aiLocale.name})`,
    `Alert: ${criterionKey} (${criterionLabel || criterionKey})`,
    `Equipment: ${equipmentName || "—"} / family ${equipmentFamily || "—"}`,
    `Source: ${source || "—"}`,
    ticketTitle ? `Ticket title: ${truncate(ticketTitle, 300)}` : null,
    ticketDescription ? `Description:\n${truncate(ticketDescription, 2500)}` : null,
    detail
      ? `Technical detail:\n${truncate(typeof detail === "string" ? detail : JSON.stringify(detail), 2500)}`
      : null,
    baseChecklist.length
      ? `Template runbook:\n${baseChecklist.map((s, i) => `${i + 1}. ${s}`).join("\n")}`
      : "Template runbook: (none)",
  ]
    .filter(Boolean)
    .join("\n\n");
  try {
    const result = await completeAiJson({
      feature: "enrich_alert_runbook",
      system,
      user,
      userId: null,
      temperature: 0.25,
    });
    const checklist = Array.isArray(result.data.checklist)
      ? result.data.checklist.map((s) => String(s || "").trim()).filter(Boolean)
      : [];
    if (!checklist.length) return null;
    return {
      checklist,
      notes: String(result.data.notes || "").trim() || null,
      title: baseRunbook?.title || criterionLabel || criterionKey,
    };
  } catch (err) {
    console.warn("[ai] enrichAlertRunbook skipped:", err.message);
    return null;
  }
}
export async function testAiConnection({ provider, apiKey, model } = {}) {
  assertAiEdition();
  const normalizedProvider = normalizeAiProvider(provider);
  if (!normalizedProvider) {
    const err = new Error('Invalid provider — use "openai", "anthropic", or "mammouth"');
    err.code = "AI_INVALID_PROVIDER";
    throw err;
  }
  const key = String(apiKey || "").trim();
  if (!key) {
    const err = new Error("Missing API key");
    err.code = "AI_NOT_CONFIGURED";
    throw err;
  }
  const resolvedModel =
    String(model || "").trim() || getDefaultModelForProvider(normalizedProvider);
  if (normalizedProvider === "anthropic") {
    const response = await fetchAi("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: resolvedModel,
        max_tokens: 16,
        messages: [
          {
            role: "user",
            content: "ping",
          },
        ],
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data?.error?.message || `Anthropic HTTP ${response.status}`);
      err.code = "AI_PROVIDER_ERROR";
      throw err;
    }
  } else {
    const baseUrl = AI_PROVIDER_BASE_URLS[normalizedProvider];
    const response = await fetchAi(`${baseUrl}/models`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${key}`,
      },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data?.error?.message || `LLM HTTP ${response.status}`);
      err.code = "AI_PROVIDER_ERROR";
      throw err;
    }
  }
  return {
    success: true,
    provider: normalizedProvider,
    model: resolvedModel,
  };
}
function asStringList(value, max = 6) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .slice(0, max);
}
function slimStatsPayload(payload, maxChars = 12000) {
  try {
    const json = JSON.stringify(payload ?? {});
    if (json.length <= maxChars) return json;
    return `${json.slice(0, maxChars)}…`;
  } catch {
    return "{}";
  }
}
export async function generateDashboardBriefing({
  stats = {},
  source = "home",
  locale = "fr",
  userId = null,
}) {
  const aiLocale = resolveAiLocale(locale);
  const system = withLocaleInstruction(
    'You are an MSP operations analyst for Veritas. Analyze the KPI snapshot. Be factual, concise, actionable. Never invent numbers not present in the data. Return JSON: {"summary":"...","insights":["..."],"priorities":["..."],"watchpoints":["..."]}. 3-5 items per list max.',
    locale,
  );
  const user = [
    `Language: ${aiLocale.code} (${aiLocale.name})`,
    `Source: ${source}`,
    `KPI snapshot:\n${slimStatsPayload(stats)}`,
  ].join("\n\n");
  const result = await completeAiJson({
    feature: "dashboard_briefing",
    system,
    user,
    userId,
    temperature: 0.3,
  });
  const summary = String(result.data.summary || "").trim();
  if (!summary) {
    const err = new Error("Empty dashboard briefing");
    err.code = "AI_EMPTY";
    throw err;
  }
  return {
    summary,
    insights: asStringList(result.data.insights, 5),
    priorities: asStringList(result.data.priorities, 5),
    watchpoints: asStringList(result.data.watchpoints || result.data.alerts, 5),
    ...result,
  };
}
export async function generateSupervisionBriefing({ stats = {}, locale = "fr", userId = null }) {
  const aiLocale = resolveAiLocale(locale);
  const system = withLocaleInstruction(
    'You are an MSP NOC lead. Prioritize monitoring and contract risks from the snapshot. Return JSON: {"summary":"...","critical":["..."],"priorities":["..."],"watchpoints":["..."]}. Keep lists short (2-5). Do not invent assets.',
    locale,
  );
  const user = [
    `Language: ${aiLocale.code} (${aiLocale.name})`,
    `Supervision snapshot:\n${slimStatsPayload(stats)}`,
  ].join("\n\n");
  const result = await completeAiJson({
    feature: "supervision_briefing",
    system,
    user,
    userId,
    temperature: 0.3,
  });
  const summary = String(result.data.summary || "").trim();
  if (!summary) {
    const err = new Error("Empty monitoring summary");
    err.code = "AI_EMPTY";
    throw err;
  }
  return {
    summary,
    critical: asStringList(result.data.critical, 5),
    priorities: asStringList(result.data.priorities, 5),
    watchpoints: asStringList(result.data.watchpoints, 5),
    ...result,
  };
}
const ENTERPRISE_WATCHPOINT_LEVELS = new Set(["critical", "warning", "info"]);

/** Points d'attention rendus par l'IA : niveau connu, domaine et texte obligatoires. */
function asWatchpointList(value, max = 8) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") {
        const title = item.trim();
        return title ? { level: "warning", domain: "", title, detail: "" } : null;
      }
      if (!item || typeof item !== "object") return null;
      const title = String(item.title || item.text || "").trim();
      if (!title) return null;
      const level = String(item.level || item.severity || "").toLowerCase();
      return {
        level: ENTERPRISE_WATCHPOINT_LEVELS.has(level) ? level : "warning",
        domain: String(item.domain || "").trim(),
        title: title.slice(0, 240),
        detail: String(item.detail || item.details || "")
          .trim()
          .slice(0, 600),
      };
    })
    .filter(Boolean)
    .slice(0, max);
}

/** Commentaire par domaine : seules les clés connues du profil sont gardées. */
function asSectionComments(value, allowedKeys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out = {};
  Object.entries(value).forEach(([key, text]) => {
    if (allowedKeys.size && !allowedKeys.has(key)) return;
    const comment = String(text || "").trim();
    if (comment) out[key] = comment.slice(0, 1200);
  });
  return out;
}

export async function generateEnterpriseSummary({ profile = {}, locale = "fr", userId = null }) {
  const aiLocale = resolveAiLocale(locale);
  const domainKeys = new Set(
    (Array.isArray(profile?.domains) ? profile.domains : [])
      .map((domain) => String(domain?.id || "").trim())
      .filter(Boolean),
  );
  const system = withLocaleInstruction(
    [
      "You are an MSP account manager writing the commentary of a client account report.",
      "The data holds the report period, one entry per domain (support, infrastructure, supervision, backup, cyber, events, projects…) with its figures, and the watchpoints already computed by rules.",
      "Stick strictly to the provided facts and numbers; never invent equipment, dates or figures. When a domain has no data, say so briefly.",
      'Return JSON: {"summary":"3-5 sentences for the client manager","strengths":["..."],"risks":["..."],"watchpoints":[{"level":"critical|warning|info","domain":"<domain id>","title":"...","detail":"..."}],"sectionComments":{"<domain id>":"2-3 sentences"},"nextActions":["..."]}.',
      "watchpoints: at most 6, the most important first; you may merge, reword or add to the computed ones but keep their level when you keep them. sectionComments: one entry per domain id present in the data. 2-5 items per other list.",
    ].join(" "),
    locale,
  );
  const user = [
    `Language: ${aiLocale.code} (${aiLocale.name})`,
    `Client account report data:\n${slimStatsPayload(profile, 16000)}`,
  ].join("\n\n");
  const result = await completeAiJson({
    feature: "enterprise_summary",
    system,
    user,
    userId,
    temperature: 0.3,
    maxTokens: 2200,
  });
  const summary = String(result.data.summary || "").trim();
  if (!summary) {
    const err = new Error("Empty company summary");
    err.code = "AI_EMPTY";
    throw err;
  }
  return {
    summary,
    strengths: asStringList(result.data.strengths, 5),
    risks: asStringList(result.data.risks, 5),
    watchpoints: asWatchpointList(result.data.watchpoints, 6),
    sectionComments: asSectionComments(
      result.data.sectionComments || result.data.section_comments,
      domainKeys,
    ),
    nextActions: asStringList(result.data.nextActions || result.data.next_actions, 5),
    ...result,
  };
}
