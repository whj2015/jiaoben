import { describe, it, expect } from 'vitest';
import {
  buildRegistrationOutcome,
  computeScriptRegistrationSignature,
  planRegistration
} from '../domain/registrationPlan';

const baseScript = {
  id: 's1',
  enabled: true,
  updatedAt: 100,
  name: 'Demo',
  version: '1.0.0',
  code: 'console.log(1)',
  runAt: 'document-idle',
  match: ['*://*/*'],
  include: [],
  exclude: [],
  excludeMatch: [],
  grant: [],
  require: [],
  connect: [],
  noFrames: false
};

describe('planRegistration', () => {
  it('should only register changed items in diff mode', () => {
    const plan = planRegistration({
      desired: [
        { id: 'eg_a', signature: 'sig-a' },
        { id: 'eg_b', signature: 'sig-b2' },
        { id: 'eg_c', signature: 'sig-c' }
      ],
      existingIds: ['eg_a', 'eg_b'],
      knownSignatures: { 'eg_a': 'sig-a', 'eg_b': 'sig-b1' }
    });

    expect(plan.mode).toBe('diff');
    expect(plan.toRegister).toEqual(['eg_b', 'eg_c']);
    expect(plan.toUnregister).toEqual(['eg_b']);
  });

  it('should skip when nothing changed', () => {
    const plan = planRegistration({
      desired: [{ id: 'eg_a', signature: 'sig-a' }],
      existingIds: ['eg_a'],
      knownSignatures: { 'eg_a': 'sig-a' }
    });

    expect(plan).toEqual({ mode: 'skip', toUnregister: [], toRegister: [] });
  });

  it('should unregister scripts that were removed or disabled', () => {
    const plan = planRegistration({
      desired: [{ id: 'eg_a', signature: 'sig-a' }],
      existingIds: ['eg_a', 'eg_gone'],
      knownSignatures: { 'eg_a': 'sig-a', 'eg_gone': 'sig-gone' }
    });

    expect(plan.mode).toBe('diff');
    expect(plan.toUnregister).toEqual(['eg_gone']);
    expect(plan.toRegister).toEqual([]);
  });

  it('should re-register everything when signatures are lost after a cold start', () => {
    const plan = planRegistration({
      desired: [
        { id: 'eg_a', signature: 'sig-a' },
        { id: 'eg_b', signature: 'sig-b' }
      ],
      existingIds: ['eg_a', 'eg_b'],
      knownSignatures: {}
    });

    expect(plan.toRegister).toEqual(['eg_a', 'eg_b']);
    expect(plan.toUnregister).toEqual(['eg_a', 'eg_b']);
  });

  it('should fall back to full unregister + register with the legacy strategy', () => {
    const plan = planRegistration({
      desired: [{ id: 'eg_a', signature: 'sig-a' }],
      existingIds: ['eg_a', 'eg_b'],
      knownSignatures: { 'eg_a': 'sig-a' },
      strategy: 'full'
    });

    expect(plan).toEqual({
      mode: 'full',
      toUnregister: ['eg_a', 'eg_b'],
      toRegister: ['eg_a']
    });
  });

  it('should treat force as a full re-registration', () => {
    const plan = planRegistration({
      desired: [{ id: 'eg_a', signature: 'sig-a' }],
      existingIds: ['eg_a'],
      knownSignatures: { 'eg_a': 'sig-a' },
      force: true
    });

    expect(plan.mode).toBe('full');
  });
});

describe('computeScriptRegistrationSignature', () => {
  it('should be stable for identical scripts', () => {
    expect(computeScriptRegistrationSignature(baseScript)).toBe(
      computeScriptRegistrationSignature({ ...baseScript })
    );
  });

  it('should change when code or match rules change', () => {
    const original = computeScriptRegistrationSignature(baseScript);
    const codeChanged = computeScriptRegistrationSignature({
      ...baseScript,
      code: 'console.log(2)'
    });
    const matchChanged = computeScriptRegistrationSignature({
      ...baseScript,
      match: ['*://example.com/*']
    });

    expect(codeChanged).not.toBe(original);
    expect(matchChanged).not.toBe(original);
  });
});


describe('registration outcome', () => {
  it('returns ok only when every desired script registered', () => {
    expect(buildRegistrationOutcome(['eg_a', 'eg_b'], [])).toEqual({
      ok: true,
      failedIds: []
    });
    expect(buildRegistrationOutcome([], ['eg_x'])).toEqual({
      ok: true,
      failedIds: []
    });
  });

  it('reports failed ids and returns ok=false on partial or full failure', () => {
    expect(buildRegistrationOutcome(['eg_a', 'eg_b'], ['eg_b'])).toEqual({
      ok: false,
      failedIds: ['eg_b']
    });
    expect(buildRegistrationOutcome(['eg_a'], ['eg_a', 'eg_other'])).toEqual({
      ok: false,
      failedIds: ['eg_a']
    });
  });
});
