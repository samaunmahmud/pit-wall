import { chat, list, type ChatResponse } from '@forge/llm';
import { NO_FINISH_VERDICT, noFinishReason } from '../domain/forecast';
import type { RaceState } from '../domain/types';

/**
 * Optional LLM layer (Atlassian-hosted, no data egress).
 * The deterministic engine owns every number; the model only turns facts into
 * race-engineer language. If the call fails, callers fall back to rule-based text.
 */

/** Preference order — first active model wins. Update as new models appear in list(). */
const PREFERRED = [/opus/i, /sonnet/i, /haiku/i];
let cachedModel: string | null = null;

export async function pickModel(): Promise<string> {
  if (cachedModel) return cachedModel;
  const { models } = await list();
  const active = models.filter((m) => m.status === 'active').map((m) => m.model);
  for (const re of PREFERRED) {
    const hit = active.find((m) => re.test(m));
    if (hit) return (cachedModel = hit);
  }
  if (!active[0]) throw new Error('No active Forge LLM models available');
  return (cachedModel = active[0]);
}

export function extractText(response: ChatResponse): string | null {
  const content = response.choices?.[0]?.message?.content;
  if (!content) return null;
  if (typeof content === 'string') return content;
  return content.map((p) => p.text).join('');
}

export async function writeRaceReport(state: RaceState): Promise<string | null> {
  const facts = {
    target: state.forecast.targetDate,
    onTime: state.forecast.onTimeProbability,
    // Null = that share of simulated races never finished; the model must not invent a date.
    p50: state.forecast.p50Date,
    p85: state.forecast.p85Date,
    p95: state.forecast.p95Date,
    finishInSight: state.forecast.finishInSight,
    noFinish: state.forecast.finishInSight ? null : `${NO_FINISH_VERDICT}: ${noFinishReason(state.forecast)}`,
    cars: state.cars.map((c) => ({
      epic: c.name,
      progressPct: Math.round(c.progress * 100),
      pace: c.pace,
      tyreWear: c.tyreWear,
      engineTemp: c.engineTemp,
      blockers: c.blockers,
      state: c.state,
    })),
  };
  try {
    const response = await chat({
      model: await pickModel(),
      max_completion_tokens: 600,
      temperature: 0.3,
      messages: [
        {
          role: 'system',
          content:
            'You are an F1 race engineer writing a short post-session report about a software release. ' +
            'Use ONLY the numbers provided. Never name or rank individual people. ' +
            'A null date means no finish within the forecast horizon: say so in words and never invent a date. ' +
            'Sections: Headline, Pace, Problems, Strategy recommendation. Under 200 words.',
        },
        { role: 'user', content: JSON.stringify(facts) },
      ],
    });
    return extractText(response);
  } catch (err) {
    console.error('LLM race report failed, falling back to rule-based text', err);
    return null;
  }
}
