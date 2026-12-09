"""Execute a signed TAB transaction on a private Solana VM. Requires solders 0.29."""
import base64
import json
import struct
import sys

from solders.account import Account
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.transaction import Transaction
from solders.transaction_metadata import TransactionMetadata

request = json.load(sys.stdin)
vm = LiteSVM().with_blockhash_check(False)
tx = Transaction.from_bytes(base64.b64decode(request["wire"]))
payer = tx.message.account_keys[0]
mint = Pubkey.from_string("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v")
token = Pubkey.from_string("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")
ata = Pubkey.from_string("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")
vm.airdrop(payer, 2_000_000_000)
mint_data = bytearray(82)
struct.pack_into("<QBB", mint_data, 36, 1_000_000_000, 6, 1)
vm.set_account(mint, Account(2_000_000, bytes(mint_data), token))
src = Pubkey.find_program_address([bytes(payer), bytes(token), bytes(mint)], ata)[0]
data = bytearray(165)
data[:32], data[32:64] = bytes(mint), bytes(payer)
struct.pack_into("<Q", data, 64, 200_000_000)
data[108] = 1
vm.set_account(src, Account(3_000_000, bytes(data), token))


def balances():
    rows = []
    for index, key in enumerate(tx.message.account_keys):
        acc = vm.get_account(key)
        if acc and acc.owner == token and len(acc.data) == 165:
            data = bytes(acc.data)
            rows.append(dict(accountIndex=index, mint=str(Pubkey.from_bytes(data[:32])),
                             owner=str(Pubkey.from_bytes(data[32:64])),
                             uiTokenAmount=dict(decimals=6, amount=str(struct.unpack_from("<Q", data, 64)[0]))))
    return rows


before = balances()
result = vm.send_transaction(tx)
if not isinstance(result, TransactionMetadata):
    raise RuntimeError(str(result))
print(json.dumps(dict(slot=1000, transaction=[request["wire"], "base64"],
                      meta=dict(err=None, preTokenBalances=before, postTokenBalances=balances()))))
