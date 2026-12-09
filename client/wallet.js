import {getWallets} from '@wallet-standard/app';
const needed=['standard:connect','solana:signMessage','solana:signTransaction'];
export function wallets(){return getWallets().get().filter(w=>needed.every(f=>w.features[f])&&w.chains.includes('solana:mainnet'))}
export function watch(cb){return getWallets().on('register',cb)}
export async function connect(wallet,address){
 await wallet.features['standard:connect'].connect();
 const account=wallet.accounts.find(a=>(!address||a.address===address)&&a.chains.includes('solana:mainnet')&&a.features.includes('solana:signTransaction')&&a.features.includes('solana:signMessage'));
 if(!account)throw new Error(address?'Select the wallet address linked to your TAB account.':'Select a mainnet account with signing enabled.');
 return {address:account.address,
  async signMessage(message){
   const [result]=await wallet.features['solana:signMessage'].signMessage({account,message:new TextEncoder().encode(message)});
   return btoa(String.fromCharCode(...result.signature));
  },
  async signTransaction(wire){
   const transaction=Uint8Array.from(atob(wire),ch=>ch.charCodeAt(0));
   const [result]=await wallet.features['solana:signTransaction'].signTransaction({account,transaction,chain:'solana:mainnet'});
   return btoa(String.fromCharCode(...result.signedTransaction));
  }
 };
}
