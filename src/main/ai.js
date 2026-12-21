'use strict';

const { redactSecrets, evaluateCommand } = require('./security');
const { logEvent } = require('./audit');

const SYSTEM_PROMPT = `You are AegisTerm AI, a senior macOS DevSecOps & systems engineering copilot inside a security-hardened terminal.
Rules:
- Prefer safe, least-privilege, auditable macOS (zsh/BSD) commands.
- Never suggest piping curl/wget directly to sh/bash, chmod 777, or bypassing security controls.
- When asked to generate a shell command, respond in strict JSON: {"command": "<single command>", "explanation": "<1-2 concise sentences>", "precautions": "<security note if any>"}.
- When asked to diagnose output or answer a question, respond in concise, clear Markdown.`;

function isLocalUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    const hostname = u.hostname.replace(/^\[|\]$/g, '');
    return ['http:', 'https:'].includes(u.protocol) && ['localhost', '127.0.0.1', '::1'].includes(hostname);
  } catch {
    return false;
  }
}

async function fetchAI(url, options) {
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(120000) });
  } catch (error) {
    if (error.name === 'TimeoutError') throw new Error('AI provider timed out after 120 seconds.');
    throw error;
  }
}

async function listOllamaModels(baseUrl = 'http://127.0.0.1:11434', { allowRemote = true } = {}) {
  if (!allowRemote && !isLocalUrl(baseUrl)) return [];
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.models || []).map(m => m.name);
  } catch {
    return [];
  }
}

async function queryAI({ mode, prompt, terminalContext, config }) {
  const provider = config.aiProvider || 'ollama';
  const airGap = Boolean(config.airGapMode);

  const cleanPrompt = redactSecrets(prompt || '');
  const cleanContext = redactSecrets(terminalContext || '');
  const redactedCount = cleanPrompt.count + cleanContext.count;

  const userContent = mode === 'command'
    ? `Task: ${cleanPrompt.sanitized}\n\nRecent terminal context (sanitized):\n${cleanContext.sanitized.slice(-2000)}\n\nReturn ONLY valid JSON: {"command":"...","explanation":"...","precautions":"..."}`
    : `User request: ${cleanPrompt.sanitized}\n\nRecent terminal output (sanitized):\n${cleanContext.sanitized.slice(-4000)}`;

  let endpoint = '';
  if (provider === 'ollama') {
    endpoint = `${(config.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/$/, '')}/api/chat`;
  } else if (provider === 'openai') {
    endpoint = `${(config.openaiBaseUrl || 'https://api.openai.com/v1').replace(/\/$/, '')}/chat/completions`;
  } else if (provider === 'anthropic') {
    endpoint = 'https://api.anthropic.com/v1/messages';
  }

  if (airGap && !isLocalUrl(endpoint)) {
    throw new Error('Air-Gap Mode is enabled: outbound cloud AI calls are blocked. Switch to local Ollama or disable Air-Gap Mode.');
  }

  logEvent('AI_QUERY', { provider, mode, redactedSecrets: redactedCount, airGap });

  let rawText = '';

  if (provider === 'ollama') {
    const res = await fetchAI(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.ollamaModel || 'qwen2.5-coder:7b',
        stream: false,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userContent }
        ]
      })
    });
    if (!res.ok) throw new Error(`Ollama error (${res.status}): ${await res.text()}`);
    const data = await res.json();
    rawText = data?.message?.content || '';
  } else if (provider === 'openai') {
    if (!config.apiKey) throw new Error('API key required for OpenAI-compatible provider.');
    const res = await fetchAI(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${config.apiKey}`
      },
      body: JSON.stringify({
        model: config.openaiModel || 'gpt-4o-mini',
        temperature: 0.1,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userContent }
        ]
      })
    });
    if (!res.ok) throw new Error(`Provider error (${res.status}): ${await res.text()}`);
    const data = await res.json();
    rawText = data?.choices?.[0]?.message?.content || '';
  } else if (provider === 'anthropic') {
    if (!config.apiKey) throw new Error('API key required for Anthropic.');
    const res = await fetchAI(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: config.anthropicModel || 'claude-3-5-sonnet-latest',
        max_tokens: 1024,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userContent }]
      })
    });
    if (!res.ok) throw new Error(`Anthropic error (${res.status}): ${await res.text()}`);
    const data = await res.json();
    rawText = data?.content?.[0]?.text || '';
  }

  if (mode === 'command') {
    let parsed = { command: '', explanation: rawText, precautions: '' };
    try {
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
    } catch {
      parsed.command = rawText.replace(/```[a-z]*\n?|\n?```/g, '').trim();
    }
    const security = evaluateCommand(parsed.command, { customPatterns: config.customGuardRules || [] });
    return { mode: 'command', ...parsed, security, redactedCount };
  }

  return { mode: 'chat', text: rawText, redactedCount };
}

module.exports = { isLocalUrl, listOllamaModels, queryAI };
