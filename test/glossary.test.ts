import { describe, expect, it } from 'vitest';
import { GLOSSARY } from '../src/domain/glossary';
import { TELEMETRY_LIMITS } from '../src/domain/telemetry';

describe('glossary', () => {
  it('every term has a name and a short plain meaning', () => {
    for (const [id, e] of Object.entries(GLOSSARY)) {
      expect(e.term, id).not.toBe('');
      expect(e.meaning.length, id).toBeGreaterThan(30);
      expect(e.meaning.length, id).toBeLessThan(260);
    }
  });

  it('gauge meanings quote the same limits the gauges are coloured by', () => {
    expect(GLOSSARY.tyre.meaning).toContain(`Watch from ${TELEMETRY_LIMITS.tyreWear.watch}, act from ${TELEMETRY_LIMITS.tyreWear.box}`);
    expect(GLOSSARY.engineTemp.meaning).toContain(`Watch from ${TELEMETRY_LIMITS.engineTemp.watch}, act from ${TELEMETRY_LIMITS.engineTemp.box}`);
    expect(GLOSSARY.pace.meaning).toContain(TELEMETRY_LIMITS.pace.watch.toFixed(2));
    expect(GLOSSARY.pace.meaning).toContain(`${TELEMETRY_LIMITS.pace.boxAfterElapsed * 100}%`);
  });

  it('team-level signals say so (no individual ranking)', () => {
    expect(GLOSSARY.engineTemp.meaning).toMatch(/team-level/i);
  });
});
