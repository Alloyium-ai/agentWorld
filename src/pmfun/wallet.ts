import { pm, tradable, type Book, type Hour } from './markets.ts';

// Browser-only EIP-1193. The game server never receives account details,
// transaction data, approvals or signing authority.
export type Wallet = { request: (req: { method: string; params?: unknown[] }) => Promise<unknown> };
export type Side = 'up' | 'down';
export type Review = {
  market: string; start: number; close: number; side: Side; amount: bigint;
  account: string; kind: 'approve' | 'deposit';
};

export function parseStake(text: string) {
  if (!/^(0|[1-9]\d{0,11})(\.\d{1,6})?$/.test(text)) throw Error('Enter USDG with up to six decimals.');
  const [whole, fraction = ''] = text.split('.');
  const amount = BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'));
  if (!amount) throw Error('Enter a positive amount.');
  return amount;
}

const word = (value: bigint) => value.toString(16).padStart(64, '0');
const address = (value: string) => value.slice(2).padStart(64, '0');
const now = () => Math.floor(Date.now()/1000);

async function account(wallet: Wallet, connect: boolean) {
  const accounts = await wallet.request({ method: connect ? 'eth_requestAccounts' : 'eth_accounts' });
  const chain = await wallet.request({ method: 'eth_chainId' });
  if (chain !== '0x' + pm.chain.toString(16)) throw Error('Choose Robinhood Chain mainnet (4663) in your wallet.');
  if (!Array.isArray(accounts) || !/^0x[0-9a-fA-F]{40}$/.test(accounts[0])) throw Error('No connected account.');
  return String(accounts[0]).toLowerCase();
}

async function read(wallet: Wallet, data: string, to: string = pm.usdg) {
  const hex = await wallet.request({ method: 'eth_call', params: [{ to, data }, 'latest'] });
  if (typeof hex !== 'string' || !/^0x[a-fA-F0-9]{64}$/.test(hex)) throw Error('Cannot verify PMfun contracts or funds.');
  return BigInt(hex);
}

export async function review(wallet: Wallet, book: Book, hour: Hour, side: Side, amount: bigint, connect = true): Promise<Review> {
  if (!book.markets.includes(hour) || !tradable(book, hour, now())) throw Error('Entry closed or prices unavailable.');
  if (amount <= 0n || amount + BigInt(hour.gross) > BigInt(book.maxGross)) throw Error('Amount outside remaining capacity.');
  if (side !== 'up' && side !== 'down') throw Error('Select Up or Down.');
  const owner = await account(wallet, connect);
  // Check the controller's hour binding before any allowance request.
  const [balance, allowance, market, pool, paused, blocked] = await Promise.all([
    read(wallet, '0x70a08231' + address(owner)), read(wallet, '0xdd62ed3e' + address(owner) + address(pm.pool)),
    read(wallet, '0x99be2a4c' + word(BigInt(hour.start)), pm.controller), read(wallet, '0x16f0115b', pm.controller),
    read(wallet, '0x6794fe77', pm.controller), read(wallet, '0x6794fe77', pm.pool)
  ]);
  if (paused || blocked || market !== BigInt(hour.id) || pool !== BigInt(pm.pool)) {
    throw Error('PMfun market unavailable on chain.');
  }
  if (balance < amount) throw Error('Insufficient USDG balance.');
  if (allowance && allowance < amount) throw Error('Review the existing partial approval on PMfun or in your wallet.');
  return { market: hour.id, start: hour.start, close: hour.close, account: owner, side, amount,
    kind: allowance >= amount ? 'deposit' : 'approve' };
}

// Called only from a separate, explicit confirmation button. Never chain
// approval into entry. The user reviews each request and the wallet signs it.
export async function submit(wallet: Wallet, book: Book, item: Review, active: () => boolean) {
  const hour = book.markets.find(m => m.id === item.market);
  if (!hour || hour.start !== item.start || hour.close !== item.close) throw Error('Market changed. Review again.');
  const check = await review(wallet, book, hour, item.side, item.amount, false);
  if (check.kind !== item.kind || check.account !== item.account) throw Error('Account or allowance changed. Review again.');
  const approve = item.kind === 'approve';
  // ERC-20 approve(address,uint256) or PMfun depositForHour(uint64,uint256,uint8,uint256).
  const tx = {
    from: item.account, to: approve ? pm.usdg : pm.pool, value: '0x0', chainId: '0x1237',
    data: approve ? '0x095ea7b3' + address(pm.pool) + word(item.amount)
      : '0xc2dbb85b' + word(BigInt(hour.start)) + word(BigInt(hour.id)) +
        word(item.side === 'up' ? 0n : 1n) + word(item.amount)
  };
  const result = await wallet.request({ method: 'eth_call', params: [tx, 'latest'] });
  if (typeof result !== 'string' || !/^0x[\da-fA-F]*$/.test(result) ||
      (approve && result !== '0x' && result !== '0x' + word(1n))) throw Error('Wallet simulation failed.');
  if (await account(wallet, false) !== item.account || !tradable(book, hour, now()) || !active()) {
    throw Error('Review expired. Check the market and account again.');
  }
  const hash = await wallet.request({ method: 'eth_sendTransaction', params: [tx] });
  if (typeof hash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw Error('Unknown outcome. Check your wallet before retrying.');
  return hash;
}
