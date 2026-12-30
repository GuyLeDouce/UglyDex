// Compile from this directory with solc 0.8.30 and @openzeppelin/contracts 5.4.0.
import fs from 'node:fs';
import solc from 'solc';
const queue = process.argv.includes('--queue');
const name = queue ? 'QueueTest' : 'UglyAgentDrop';
const file = name + '.sol';
const build = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: 'Solidity',
      sources: { [file]: { content: fs.readFileSync(file, 'utf8') } },
      settings: {
        optimizer: { enabled: true, runs: 200 },
        evmVersion: 'cancun',
        outputSelection: {
          '*': { '*': ['evm.bytecode.object', 'evm.deployedBytecode.object'] },
        },
      },
    }),
    {
      import: (path) => ({
        contents: fs.readFileSync('node_modules/' + path, 'utf8'),
      }),
    },
  ),
);
if (!build.contracts) throw Error(JSON.stringify(build.errors));
const { bytecode, deployedBytecode } = build.contracts[file][name].evm;
fs.writeFileSync(
  queue ? 'queue.json' : 'drop.json',
  JSON.stringify(
    { data: '0x' + bytecode.object, runtime: '0x' + deployedBytecode.object },
    null,
    2,
  ) + '\n',
);
