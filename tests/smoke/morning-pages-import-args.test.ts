import { parseArgs, USAGE, type Args } from '../../scripts/morning-pages/import-page';

export {};

/*
 * scripts/morning-pages/import-page.ts takes the owner as --user-email (auth.users lookup) or
 * --user-id (a uuid written as given, for persona owners that have no auth.users account).
 * The argument rules are checked here; the database path is checked by the operator's preview
 * and --write run on staging.
 */

const FILE = 'page.json';
const PERSONA_OWNER = '3d3d5754-d677-5f32-b374-bc05497f6539';

function args(extra: Partial<Args> = {}): Args {
  return { file: FILE, email: '', userId: '', write: false, ...extra };
}

describe('import-page parseArgs: --user-id', () => {
  it('accepts --user-email alone, as before', () => {
    expect(parseArgs(['--file', FILE, '--user-email', 'someone@example.com'])).toEqual(
      args({ email: 'someone@example.com' })
    );
  });

  it('accepts --user-id alone and keeps --write', () => {
    expect(parseArgs(['--file', FILE, '--user-id', PERSONA_OWNER, '--write'])).toEqual(
      args({ userId: PERSONA_OWNER, write: true })
    );
  });

  it('accepts a persona-owner uuid (v5) and lowercases hex', () => {
    const upper = PERSONA_OWNER.toUpperCase();
    expect(parseArgs(['--file', FILE, '--user-id', upper]).userId).toBe(PERSONA_OWNER);
  });

  it('refuses both --user-email and --user-id', () => {
    expect(() =>
      parseArgs(['--file', FILE, '--user-email', 'a@b.c', '--user-id', PERSONA_OWNER])
    ).toThrow(/exactly one/);
  });

  it('refuses a missing owner and a missing file', () => {
    expect(() => parseArgs(['--file', FILE])).toThrow(USAGE);
    expect(() => parseArgs(['--user-id', PERSONA_OWNER])).toThrow(USAGE);
  });

  it('refuses a --user-id that is not a uuid', () => {
    for (const bad of [
      'someone@example.com',
      '3d3d5754-d677-5f32-b374',
      'zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz',
    ]) {
      expect(() => parseArgs(['--file', FILE, '--user-id', bad])).toThrow(
        /--user-id must be a uuid/
      );
    }
    expect(() => parseArgs(['--file', FILE, '--user-id'])).toThrow(/missing value for --user-id/);
  });

  it('still refuses unknown arguments', () => {
    expect(() => parseArgs(['--file', FILE, '--user-id', PERSONA_OWNER, '--user-email'])).toThrow(
      /missing value for --user-email/
    );
    expect(() => parseArgs(['--file', FILE, '--user-id', PERSONA_OWNER, '--apply'])).toThrow(
      /unknown argument: --apply/
    );
  });
});
