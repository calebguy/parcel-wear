import { createWalletClient, custom, getAddress } from 'viem';
import type { EIP1193Provider } from 'viem';
import { mainnet } from 'viem/chains';
import { post } from './api';
import type { Session } from '../../shared/types';

export type Wallet = {
  info: { uuid: string; name: string; icon: string };
  provider: EIP1193Provider;
};
export async function signIn(wallet: Wallet): Promise<string> {
  const client = createWalletClient({ chain: mainnet, transport: custom(wallet.provider) });
  const [account] = await client.requestAddresses();
  if (!account) throw new Error('No wallet account was selected.');
  const address = getAddress(account);
  const challenge = await post<{ nonce: string; message: string }>('/api/auth/challenge', {
    address,
  });
  const signature = await client.signMessage({ account, message: challenge.message });
  const session = await post<Session>('/api/auth/verify', { nonce: challenge.nonce, signature });
  if (!session.address) throw new Error('The wallet could not be connected.');
  return session.address;
}
export function discoverWallets(onWallet: (wallet: Wallet) => void) {
  const announce = (event: Event) => {
    const detail = (event as CustomEvent<Wallet>).detail;
    if (typeof detail?.provider?.request === 'function' && detail.info?.uuid) onWallet(detail);
  };
  window.addEventListener('eip6963:announceProvider', announce);
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  const legacy = (window as Window & { ethereum?: EIP1193Provider }).ethereum;
  if (legacy)
    onWallet({ info: { uuid: 'injected', name: 'Browser wallet', icon: '' }, provider: legacy });
  return () => window.removeEventListener('eip6963:announceProvider', announce);
}
