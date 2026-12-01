import { env } from '../config/env.ts';
import { HttpError } from '../middleware/errors.ts';
export async function generateAdvice(system: string, message: string): Promise<{ reply: string; mode: string }> {
  if (env.AI_PROVIDER === 'none') throw new HttpError(503, 'AI is not configured. You can still use the rule-based priority and task planner.');
  try {
    let reply: string | undefined;
    if (env.AI_PROVIDER === 'gemini') {
      if (!env.GEMINI_API_KEY) throw new HttpError(503, 'Set GEMINI_API_KEY in backend/.env.');
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY }, signal: AbortSignal.timeout(30000),
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: message }] }], generationConfig: { maxOutputTokens: 1200, temperature: 0.3 } }),
      });
      if (!response.ok) throw new HttpError(502, `Gemini request failed (${response.status}). Check your model, key and quota.`);
      const data = await response.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      reply = data.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('');
    } else {
      const response = await fetch(`${env.OLLAMA_URL.replace(/\/$/, '')}/api/chat`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(60000),
        body: JSON.stringify({ model: env.OLLAMA_MODEL, stream: false, messages: [{ role: 'system', content: system }, { role: 'user', content: message }] }),
      });
      if (!response.ok) throw new HttpError(502, `Ollama request failed (${response.status}). Check the server and downloaded model.`);
      const data = await response.json() as { message?: { content?: string } };
      reply = data.message?.content;
    }
    if (!reply?.trim()) throw new HttpError(502, 'The model returned no text. Try rephrasing your request.');
    return { reply: reply.trim().slice(0, 16000), mode: env.AI_PROVIDER };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, 'The AI provider could not be reached. Check the connection and provider configuration.');
  }
}
