// From this folder, use solc@0.8.30 and @openzeppelin/contracts@5.4.0.
import { readFileSync, writeFileSync } from 'node:fs';
import solc from 'solc';
const compilation = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: 'Solidity',
      sources: {
        'WalletCheck.sol': { content: readFileSync('WalletCheck.sol', 'utf8') },
      },
      settings: {
        optimizer: { enabled: true, runs: 200 },
        evmVersion: 'cancun',
        outputSelection: { '*': { '*': ['evm.bytecode.object'] } },
      },
    }),
    {
      import: (path) => ({
        contents: readFileSync('node_modules/' + path, 'utf8'),
      }),
    },
  ),
);
if (!compilation.contracts) throw Error(JSON.stringify(compilation.errors));
writeFileSync(
  'sepolia.json',
  JSON.stringify(
    {
      data:
        '0x' +
        compilation.contracts['WalletCheck.sol'].WalletCheck.evm.bytecode
          .object,
    },
    null,
    2,
  ) + '\n',
);
