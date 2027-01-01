import { resolveTargetUrl } from '../../scripts/morning-pages/import-page';

export {};

/*
 * scripts/morning-pages/import-page.ts writes public.morning_pages. Staging is selected by
 * STG_DIRECT_URL + STG_PROJECT_REF (unchanged); production by PROD_DIRECT_URL + PROD_PROJECT_REF.
 * The URL must name its own project, the two pairs never mix, and production never accepts the
 * staging project ref. The database path itself is checked by the operator's preview / --write run.
 */

const STG_REF = 'stgprojectref';
const PROD_REF = 'prodprojectref';
const STG_URL = `postgresql://postgres:secret@db.postgres.${STG_REF}:5432/postgres`;
const PROD_URL = `postgresql://postgres:secret@db.postgres.${PROD_REF}:5432/postgres`;

describe('import-page resolveTargetUrl: staging (existing behaviour)', () => {
  it('accepts STG_DIRECT_URL naming STG_PROJECT_REF', () => {
    expect(resolveTargetUrl({ STG_DIRECT_URL: STG_URL, STG_PROJECT_REF: STG_REF })).toEqual({
      name: 'staging',
      url: STG_URL,
    });
  });

  it('refuses a staging URL that names another project', () => {
    expect(() => resolveTargetUrl({ STG_DIRECT_URL: PROD_URL, STG_PROJECT_REF: STG_REF })).toThrow(
      /STG_DIRECT_URL does not name project/
    );
  });

  it('refuses a partial STG pair with the original message', () => {
    for (const env of [{ STG_DIRECT_URL: STG_URL }, { STG_PROJECT_REF: STG_REF }]) {
      expect(() => resolveTargetUrl(env)).toThrow(
        'STG_DIRECT_URL and STG_PROJECT_REF are required'
      );
    }
  });

  it('refuses an empty environment with a message naming both targets', () => {
    expect(() => resolveTargetUrl({})).toThrow(/no target: set STG_DIRECT_URL and STG_PROJECT_REF/);
  });
});

describe('import-page resolveTargetUrl: production', () => {
  it('accepts PROD_DIRECT_URL naming PROD_PROJECT_REF', () => {
    expect(resolveTargetUrl({ PROD_DIRECT_URL: PROD_URL, PROD_PROJECT_REF: PROD_REF })).toEqual({
      name: 'production',
      url: PROD_URL,
    });
  });

  it('accepts PROD_* when STG_PROJECT_REF is also set and differs', () => {
    expect(
      resolveTargetUrl({
        PROD_DIRECT_URL: PROD_URL,
        PROD_PROJECT_REF: PROD_REF,
        STG_PROJECT_REF: STG_REF,
      })
    ).toEqual({ name: 'production', url: PROD_URL });
  });

  it('refuses a production URL that names another project', () => {
    expect(() =>
      resolveTargetUrl({ PROD_DIRECT_URL: STG_URL, PROD_PROJECT_REF: PROD_REF })
    ).toThrow(/PROD_DIRECT_URL does not name project/);
  });

  it('refuses PROD_PROJECT_REF equal to STG_PROJECT_REF', () => {
    expect(() =>
      resolveTargetUrl({
        PROD_DIRECT_URL: PROD_URL,
        PROD_PROJECT_REF: STG_REF,
        STG_PROJECT_REF: STG_REF,
      })
    ).toThrow(/PROD_PROJECT_REF equals STG_PROJECT_REF/);
  });

  it('refuses a partial PROD pair', () => {
    for (const env of [
      { PROD_DIRECT_URL: PROD_URL },
      { PROD_PROJECT_REF: PROD_REF },
      { PROD_DIRECT_URL: PROD_URL, STG_PROJECT_REF: STG_REF },
    ]) {
      expect(() => resolveTargetUrl(env)).toThrow(
        'PROD_DIRECT_URL and PROD_PROJECT_REF are required together'
      );
    }
  });
});

describe('import-page resolveTargetUrl: mixed pairs', () => {
  it('refuses STG_DIRECT_URL together with PROD_*', () => {
    for (const env of [
      { STG_DIRECT_URL: STG_URL, PROD_PROJECT_REF: PROD_REF },
      { STG_DIRECT_URL: STG_URL, STG_PROJECT_REF: STG_REF, PROD_PROJECT_REF: PROD_REF },
      {
        STG_DIRECT_URL: STG_URL,
        STG_PROJECT_REF: STG_REF,
        PROD_DIRECT_URL: PROD_URL,
        PROD_PROJECT_REF: PROD_REF,
      },
    ]) {
      expect(() => resolveTargetUrl(env)).toThrow(/STG_DIRECT_URL and PROD_\* are exclusive/);
    }
  });
});
