import readline from "node:readline";
import { PublicDataClient } from "./public-data";
import { answerMcp } from "./tools";

const data = new PublicDataClient();
const write = (value: object) => process.stdout.write(JSON.stringify(value) + "\n");
readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on("line", async (line) => {
  let message: unknown;
  try { message = JSON.parse(line); }
  catch { write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); return; }
  const answer = await answerMcp(message, data);
  if (answer) write(answer);
});
