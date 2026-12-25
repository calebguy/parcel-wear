import { useEffect, useRef, useState } from 'react';
import { discoverWallets, signIn } from '../lib/wallet';
import type { Wallet } from '../lib/wallet';
import { message } from '../lib/api';

export function WalletDialog({
  onConnect,
  onClose,
}: {
  onConnect: (address: string, wallet: Wallet) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
    return discoverWallets((wallet) =>
      setWallets((previous) =>
        previous.some((item) => item.provider === wallet.provider)
          ? previous
          : [...previous, wallet],
      ),
    );
  }, []);
  async function connect(wallet: Wallet) {
    setBusy(wallet.info.uuid);
    setError('');
    try {
      onConnect(await signIn(wallet), wallet);
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy('');
    }
  }
  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dialog-heading">
        <h2>Connect your wallet</h2>
        <button aria-label="Close wallet selection" onClick={onClose}>
          ×
        </button>
      </div>
      <p>Sign a message to verify your wallet. No transaction, gas fee, or token approval.</p>
      <div className="wallet-options">
        {wallets.map((wallet) => (
          <button
            key={wallet.info.uuid}
            disabled={Boolean(busy)}
            onClick={() => void connect(wallet)}
          >
            {wallet.info.name}
            <span>{busy === wallet.info.uuid ? 'Check wallet…' : '↗'}</span>
          </button>
        ))}
      </div>
      {!wallets.length ? (
        <p className="empty-note">
          Open this site in your wallet’s browser, or use a browser with an Ethereum wallet
          extension.
        </p>
      ) : null}
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
    </dialog>
  );
}
