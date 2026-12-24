import {beforeEach, describe, expect, test, vi} from 'vitest';

const mocks = vi.hoisted(() => ({
  attempts: 0,
  installed: false,
  importError: new Error("Cannot find package 'gsap'"),
  gsap: {name: 'gsap'},
}));

vi.mock('gsap', () => {
  mocks.attempts++;
  if (!mocks.installed) {
    throw mocks.importError;
  }
  return {gsap: mocks.gsap, default: mocks.gsap};
});

/**
 * The error and everything it was caused by. Vitest wraps a factory's error in
 * one from outside the test's VM context, where `instanceof Error` is false.
 */
function causeChain(error: unknown): unknown[] {
  const chain: unknown[] = [];
  let next = error as {cause?: unknown} | undefined;
  while (next) {
    chain.push(next);
    next = next.cause as {cause?: unknown} | undefined;
  }
  return chain;
}

describe('gsap loader without gsap', () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.attempts = 0;
    mocks.installed = false;
  });

  test('given the import fails, when importGsap is called, then it rejects with the install hint and the cause', async () => {
    const {getImportedGsap, importGsap} = await import(
      '@util/gsap/gsap-loader.ts'
    );

    expect(getImportedGsap()).toBeUndefined();
    const error = await importGsap().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(
      'GSAP is an optional peer dependency of Eligius. Install it with: npm install gsap'
    );
    expect(causeChain((error as Error).cause)).toContain(mocks.importError);
    expect(getImportedGsap()).toBeUndefined();
  });

  test('given a failed load, when importGsap is called again, then it tries again', async () => {
    const {getImportedGsap, importGsap} = await import(
      '@util/gsap/gsap-loader.ts'
    );
    await expect(importGsap()).rejects.toThrow(/npm install gsap/);

    mocks.installed = true;

    await expect(importGsap()).resolves.toBe(mocks.gsap);
    expect(getImportedGsap()).toBe(mocks.gsap);
    expect(mocks.attempts).toBe(2);
  });
});
