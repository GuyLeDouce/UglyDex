'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

export function Miracle({ initial, claim, remaining, end }: {
  initial: string;
  claim: (checkOnly: boolean) => Promise<string | { before: number; after: number }>;
  remaining: number;
  end: number;
}) {
  const [state, setState] = useState(initial);
  const [balances, setBalances] = useState<{ before: number; after: number } | null>(null);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), Math.min(remaining, end - Date.now()));
    function check() {
      if (Date.now() >= end) setExpired(true);
    }
    window.addEventListener('pageshow', check);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pageshow', check);
    };
  }, [end, remaining]);

  if (expired || state === 'expired') return null;
  async function unwrap() {
    const checkOnly = state === 'pending' || state === 'retry';
    setState(checkOnly ? 'checking' : 'busy');
    try {
      const result = await claim(checkOnly);
      if (typeof result === 'string') setState(result);
      else {
        setBalances(result);
        setState(Math.abs(result.after - result.before - 5000) < 0.000001 ? 'paid' : 'pending');
      }
    } catch {
      setState('retry');
    }
  }

  return (
    <aside aria-label="Ugly Christmas Miracle" style={{
      background: 'repeating-linear-gradient(45deg,#c9233d 0 11px,#fff9e4 11px 22px)',
      borderRadius: 24, padding: 6, marginBlock: 16,
    }}>
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexWrap: 'wrap', gap: 18, padding: '22px 16px', borderRadius: 19,
        color: '#fff9e4', textAlign: 'center',
        background: 'radial-gradient(circle at 12% 8%,#ffffff45 1px,transparent 2px) 0 0/39px 43px,linear-gradient(115deg,#075a44,#032c29)',
      }}>
        <span aria-hidden="true" style={{ fontSize: 56 }}>🎁</span>
        <div>
          <div style={{ color: '#ffe289', fontWeight: 900, letterSpacing: 2, fontSize: 12 }}>
            ❄ FROM UGLY LABS ❄
          </div>
          <div style={{ fontSize: 'clamp(23px,4vw,38px)', fontWeight: 950, lineHeight: 1.15, marginBlock: 6 }}>
            Ugly Christmas Miracle
          </div>
          <div style={{ fontSize: 14 }}>One gift per person · Ends Jan 1 at 8:23 AM ET</div>
        </div>
        <div aria-live="polite" style={{ maxWidth: 320 }}>
          {balances && <div style={{ fontWeight: 800, marginBottom: 6 }}>
            {balances.before.toLocaleString('en-CA')} → {balances.after.toLocaleString('en-CA')} $CHARM
          </div>}
          {state === 'paid' ? <b>5,000 $CHARM sent to DRIP 🎄 Merry Christmas!</b>
            : state === 'connect' ? <Link href="/settings/wallets" style={{ color: '#ffe289', textDecoration: 'underline' }}>
              Connect Discord and DRIP and enable reward tracking for 5,000 $CHARM
            </Link> : (
              <>
                <button type="button" disabled={state === 'busy' || state === 'checking'} onClick={unwrap}
                  style={{ cursor: 'pointer', border: '2px solid #fff5bc', borderRadius: 14,
                    background: '#ffda58', color: '#342008', fontSize: 19, fontWeight: 900,
                    padding: '15px 19px', boxShadow: '0 4px 0 #aa6311' }}>
                  {state === 'busy' ? 'Unwrapping…'
                    : state === 'checking' ? 'Checking…'
                    : state === 'pending' ? 'Check balance'
                    : state === 'retry' ? 'Check claim status'
                    : 'Claim 5,000 $CHARM'}
                </button>
                {state === 'pending' && <div style={{ marginTop: 10 }}>
                  Waiting for a 5,000 $CHARM increase. Checking again won’t send a second gift.
                </div>}
                {state === 'retry' && <div style={{ marginTop: 10 }}>Couldn’t verify your gift. Check its status before trying again.</div>}
              </>
            )}
        </div>
      </div>
    </aside>
  );
}
