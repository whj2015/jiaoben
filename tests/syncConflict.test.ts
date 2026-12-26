import { describe, it, expect } from 'vitest';
import { UserScript } from '../types';
import { findSyncConflicts, getConflictNames } from '../domain/syncConflict';

const makeCode = (name: string, version: string, body = 'console.log(1);') =>
  [
    '// ==UserScript==',
    `// @name         ${name}`,
    `// @version      ${version}`,
    '// @match        *://example.com/*',
    '// ==/UserScript==',
    body,
    ''
  ].join('\n');

const localScript = (code: string, version = '0.1.2', name = 'Demo', id = `local-${name}`): UserScript => ({
  id,
  name,
  description: '',
  version,
  match: ['*://example.com/*'],
  exclude: [],
  code,
  enabled: true,
  runAt: 'document-idle',
  updatedAt: 1
});

describe('findSyncConflicts', () => {
  it('flags same @name with different content as a conflict', () => {
    const localCode = makeCode('Demo', '0.1.2', 'console.log("local");');
    const cloudCode = makeCode('Demo', '0.1.3', 'console.log("cloud");');
    const conflicts = findSyncConflicts(
      [{ name: 'Demo.user.js', path: 'Demo.user.js', code: cloudCode }],
      [localScript(localCode)]
    );

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].name).toBe('Demo');
    expect(conflicts[0].localVersion).toBe('0.1.2');
    expect(conflicts[0].cloudVersion).toBe('0.1.3');
    expect(conflicts[0].added).toBeGreaterThan(0);
    expect(conflicts[0].removed).toBeGreaterThan(0);
  });

  it('does not flag identical content', () => {
    const code = makeCode('Demo', '0.1.2');
    const conflicts = findSyncConflicts(
      [{ name: 'Demo.user.js', path: 'Demo.user.js', code }],
      [localScript(code)]
    );

    expect(conflicts).toEqual([]);
  });

  it('does not flag scripts that only exist in the cloud', () => {
    const cloudCode = makeCode('Other', '1.0.0');
    const conflicts = findSyncConflicts(
      [{ name: 'Other.user.js', path: 'Other.user.js', code: cloudCode }],
      [localScript(makeCode('Demo', '0.1.2'))]
    );

    expect(conflicts).toEqual([]);
  });

  it('collects conflict names for skip mode', () => {
    const a = makeCode('Alpha', '1.0.0');
    const b = makeCode('Beta', '1.0.0', 'console.log("beta");');
    const conflicts = findSyncConflicts(
      [
        { name: 'Alpha.user.js', path: 'Alpha.user.js', code: a },
        { name: 'Beta.user.js', path: 'Beta.user.js', code: b }
      ],
      [localScript(makeCode('Alpha', '0.9.0'), '0.9.0', 'Alpha'), localScript(b, '1.0.0', 'Beta')]
    );

    expect(conflicts.map((item) => item.name)).toEqual(['Alpha']);
    expect(Array.from(getConflictNames(conflicts))).toEqual(['Alpha']);
  });

  it('treats duplicate local names as synced when any copy matches the cloud code', () => {
    const cloudCode = makeCode('Demo', '0.1.3', 'console.log("cloud");');
    const localA = makeCode('Demo', '0.1.1', 'console.log("a");');
    const conflicts = findSyncConflicts(
      [{ name: 'Demo.user.js', path: 'Demo.user.js', code: cloudCode }],
      [
        localScript(localA, '0.1.1', 'Demo', 'local-a'),
        localScript(cloudCode, '0.1.3', 'Demo', 'local-b')
      ]
    );

    expect(conflicts).toEqual([]);
  });

  it('reports a conflict with the first local id when no duplicate copy matches', () => {
    const cloudCode = makeCode('Demo', '0.1.3', 'console.log("cloud");');
    const conflicts = findSyncConflicts(
      [{ name: 'Demo.user.js', path: 'Demo.user.js', code: cloudCode }],
      [
        localScript(makeCode('Demo', '0.1.1', 'console.log("a");'), '0.1.1', 'Demo', 'local-a'),
        localScript(makeCode('Demo', '0.1.2', 'console.log("b");'), '0.1.2', 'Demo', 'local-b')
      ]
    );

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].localId).toBe('local-a');
  });
});
