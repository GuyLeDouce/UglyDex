'use client';

import { useState } from 'react';
import { stringToHex, type Address } from 'viem';
import {
  createSiweMessage,
  parseSiweMessage,
  validateSiweMessage,
} from 'viem/siwe';
import { connect } from '@/app/admin/recognition/wallet';
import { RECOGNITION_PATH, RECOGNITION_STATEMENT } from '@/domain/recognition';
import styles from './owner-login.module.css';

async function requestSession(
  body:
    | { action: 'challenge'; address: Address }
    | { action: 'verify'; signature: string },
) {
  const response = await fetch('/api/recognition/session', {
    method: 'POST',
    credentials: 'same-origin',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function checkedMessage(value: unknown, address: Address) {
  if (typeof value !== 'string') throw new Error('INVALID_CHALLENGE');
  const parsed = parseSiweMessage(value);
  const { nonce, issuedAt, expirationTime } = parsed;
  const { host: domain, origin } = window.location;
  // Only sign the complete canonical message for this wallet and this page.
  if (
    !nonce ||
    !issuedAt ||
    !expirationTime ||
    !Number.isFinite(issuedAt.getTime()) ||
    !validateSiweMessage({ message: parsed, address, domain }) ||
    value !==
      createSiweMessage({
        address,
        domain,
        chainId: 1,
        version: '1',
        uri: origin + RECOGNITION_PATH,
        statement: RECOGNITION_STATEMENT,
        nonce,
        issuedAt,
        expirationTime,
      })
  )
    throw new Error('INVALID_CHALLENGE');
  return value;
}

function explain(error: unknown) {
  if (
    typeof error === 'object' &&
    error &&
    'code' in error &&
    error.code === 4001
  )
    return 'Sign-in cancelled. You can try again when you’re ready.';
  const message = error instanceof Error ? error.message : '';
  if (
    message.startsWith('Select the approved owner wallet') ||
    message.startsWith('Switch to Ethereum mainnet') ||
    message.startsWith('Reconnect the owner wallet')
  )
    return message;
  if (message === 'INVALID_CHALLENGE')
    return 'The sign-in request expired or didn’t match this page. Please sign in again.';
  if (message === 'INVALID_SIGNATURE')
    return 'Check that you signed with the owner wallet and try again.';
  if (message === 'RATE_LIMITED')
    return 'Too many sign-in attempts. Wait a minute, then try again.';
  return 'Sign-in couldn’t be completed. Check your wallet and try again.';
}

export default function OwnerLogin() {
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const [walletUrl, setWalletUrl] = useState('');

  async function signIn() {
    if (step) return;
    setError('');
    if (!('ethereum' in window) || !window.ethereum) {
      setWalletUrl(window.location.origin + RECOGNITION_PATH);
      return;
    }
    setWalletUrl('');
    setStep('Connecting wallet…');
    try {
      const { account, provider } = await connect();
      const challenge = await requestSession({
        action: 'challenge',
        address: account,
      });
      const message = checkedMessage(challenge.message, account);
      setStep('Sign the message in your wallet…');
      const signature = await provider.request({
        method: 'personal_sign',
        params: [stringToHex(message), account],
      });
      setStep('Verifying signature…');
      const result = await requestSession({ action: 'verify', signature });
      if (result.ok !== true) throw new Error('INVALID_SIGNATURE');
      window.location.replace(RECOGNITION_PATH);
    } catch (err) {
      setError(explain(err));
      setStep('');
    }
  }

  return (
    <section className={styles.login} aria-labelledby="recognition-title">
      <div className={styles.kicker}>
        Ugly Labs &nbsp; / &nbsp; Ethereum mainnet
      </div>
      <h1 id="recognition-title">Recognition cards</h1>
      <p>
        Use the owner wallet <strong>0x1929…5808</strong> to open the card
        manager. No Discord account or profile linking required.
      </p>
      <button type="button" onClick={signIn} disabled={!!step}>
        {step || 'Sign in with owner wallet'}
      </button>
      <p className={styles.note}>
        The signature only signs you in. It costs no gas and grants no spending
        permissions.
      </p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {walletUrl && (
        <div className={styles.help} role="status">
          <strong>No browser wallet detected</strong>
          <p>
            On your phone, open this address in your wallet’s built-in browser.
            On desktop, enable your wallet extension.
          </p>
          <code>{walletUrl}</code>
          <a
            href={
              'https://link.metamask.io/dapp/' +
              walletUrl.replace(/^https?:\/\//, '')
            }
          >
            Open in MetaMask ↗
          </a>
        </div>
      )}
    </section>
  );
}
