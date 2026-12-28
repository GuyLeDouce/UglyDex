import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import solc from "solc";
import { keccak256 } from "ethers";

const dir = dirname(fileURLToPath(import.meta.url));
const name = "SquigsRecognition";
const source = name + ".sol";
const read = file => readFileSync(join(dir, file), "utf8");
const input = {
  language: "Solidity",
  sources: { [source]: { content: read(source) } },
  settings: {
    evmVersion: "cancun",
    optimizer: { enabled: true, runs: 200 },
    outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object", "evm.deployedBytecode.immutableReferences"] } }
  }
};
const result = JSON.parse(solc.compile(JSON.stringify(input), {
  import(path) {
    if (!path.startsWith("@openzeppelin/contracts/") || path.includes("..")) throw new Error(path);
    const content = read("node_modules/" + path);
    input.sources[path] = { content };
    return { contents: content };
  }
}));
for (const message of result.errors ?? []) {
  console.error(message.formattedMessage);
  if (message.severity === "error") process.exitCode = 1;
}
if (process.exitCode) process.exit(process.exitCode);
const { abi, evm } = result.contracts[source][name];
if (Object.keys(evm.deployedBytecode.immutableReferences).length) throw new Error("Expected constant runtime");
const bytecode = "0x" + evm.bytecode.object;
const deployedBytecode = "0x" + evm.deployedBytecode.object;
const artifact = JSON.stringify({
  contractName: name,
  compiler: solc.version(),
  abi,
  bytecode,
  deployedBytecode,
  runtimeHash: keccak256(deployedBytecode)
}, null, 2) + "\n";
const path = name + ".json";
if (process.argv.includes("--standard-json")) {
  const again = JSON.parse(solc.compile(JSON.stringify(input)));
  if (again.contracts[source][name].evm.bytecode.object !== evm.bytecode.object) throw new Error("Verification input mismatch");
  writeFileSync(join(dir, "standard-input.json"), JSON.stringify(input, null, 2) + "\n");
} else if (process.argv.includes("--check")) {
  if (artifact !== read(path)) throw new Error("Generated artifact differs. Review the change before rebuilding.");
} else {
  writeFileSync(join(dir, path), artifact);
}
console.log(name, solc.version(), keccak256(deployedBytecode));
