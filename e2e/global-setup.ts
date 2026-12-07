import { execFileSync } from "node:child_process";
import path from "node:path";

export default function globalSetup() {
  execFileSync("node", [path.resolve(import.meta.dirname, "../scripts/make-fixtures.mjs")], { stdio: "inherit" });
}
