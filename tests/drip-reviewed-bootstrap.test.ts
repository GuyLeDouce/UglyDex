import { describe, expect, it } from 'vitest';
import { reviewedDripBootstrapBindings } from '../src/server/drip-reviewed-bootstrap';
import { deploymentCommit } from '../src/domain/deployment';

const realm = 'a'.repeat(24);
const currency = 'b'.repeat(24);
const configured = { realm, currency };
const bots = {
  uglyBotRealm: realm,
  uglyBotCurrency: currency,
  gauntletRealm: realm,
  gauntletCurrency: currency,
};
const empty = {
  alignment: null,
  alignmentHash: null,
  alignmentAt: null,
  alignmentCommit: null,
  currencyId: currency,
  errorCode: null,
};
const input = JSON.stringify(bots);
describe('initial reviewed DRIP alignment bindings', () => {
  it('accepts separately supplied exact settings for a fresh proof', () => {
    expect(reviewedDripBootstrapBindings(empty, configured, input)).toEqual(
      bots,
    );
  });
  it.each([undefined, '', '{}', '[]', 'null', 'invalid', 'x'.repeat(513)])(
    'fails closed for absent or malformed review data: %s',
    (raw) => {
      expect(reviewedDripBootstrapBindings(empty, configured, raw)).toBeNull();
    },
  );
  it.each(Object.keys(bots) as (keyof typeof bots)[])(
    'rejects a mismatched %s independently',
    (key) => {
      expect(
        reviewedDripBootstrapBindings(
          empty,
          configured,
          JSON.stringify({ ...bots, [key]: 'c'.repeat(24) }),
        ),
      ).toBeNull();
      const incomplete = { ...bots };
      delete (incomplete as Partial<typeof bots>)[key];
      expect(
        reviewedDripBootstrapBindings(
          empty,
          configured,
          JSON.stringify(incomplete),
        ),
      ).toBeNull();
    },
  );
  it('cannot override stored or rejected alignment evidence', () => {
    for (const saved of [
      { ...empty, alignment: { readOnly: true } },
      { ...empty, alignmentHash: 'old-proof' },
      { ...empty, alignmentAt: new Date() },
      { ...empty, alignmentCommit: 'abcdef1' },
      { ...empty, currencyId: 'c'.repeat(24) },
      { ...empty, errorCode: 'CHARM_ECONOMY_MISMATCH' },
    ]) {
      expect(
        reviewedDripBootstrapBindings(saved, configured, input),
      ).toBeNull();
    }
  });
  it('never treats extra input as reviewed configuration', () => {
    expect(
      reviewedDripBootstrapBindings(
        empty,
        configured,
        JSON.stringify({ ...bots, approved: true }),
      ),
    ).toBeNull();
  });
});
describe('deployed release identity', () => {
  it('prefers the deployment revision over a stale manual pin', () => {
    expect(
      deploymentCommit({
        RAILWAY_GIT_COMMIT_SHA: 'a'.repeat(40),
        APP_COMMIT: 'b'.repeat(40),
      }),
    ).toBe('a'.repeat(40));
  });
  it('retains the explicit pin for a non-Railway operator', () => {
    expect(deploymentCommit({ APP_COMMIT: 'abcdef1' })).toBe('abcdef1');
  });
  it('does not invent a revision when deployment metadata is invalid', () => {
    expect(
      deploymentCommit({
        RAILWAY_GIT_COMMIT_SHA: 'invalid',
        APP_COMMIT: 'abcdef1',
      }),
    ).toBe('unknown');
    expect(deploymentCommit({})).toBe('unknown');
  });
});
