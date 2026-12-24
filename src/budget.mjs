// src/budget.mjs - Asks neon1's dev spending meter for room before work that costs money, and tells it what the work
// used. The meter (neon1-aws-core dev-guard) holds the limits; this only calls it, through the AWS CLI.
// Usage: const held = hold("replays", 0.02, "replay CSW-E01"); held.extend(0.02); held.settle(0.013)

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const METER = "neon1-dev-budgets-job";
const micro = (usd) => Math.round(usd * 1e6);

/** The meter's answer from what the CLI prints: the reply, then the name of a function error or None */
export function answer(printed) {
  const reply = JSON.parse(printed.trim().replace(/(None|Handled|Unhandled)$/, ""));
  if (typeof reply?.ok !== "boolean") throw new Error(reply?.errorMessage ?? "no answer");
  return reply;
}

/** One question to the meter, with the caller's AWS credentials (profile neon1 when none are named) */
export function ask(event) {
  const env = process.env.AWS_PROFILE || process.env.AWS_ACCESS_KEY_ID ? process.env : { ...process.env, AWS_PROFILE: "neon1" };
  const args = ["lambda", "invoke", "--region", "us-east-1", "--function-name", METER, "--cli-binary-format", "raw-in-base64-out", "--payload", JSON.stringify(event), "--query", "FunctionError", "--output", "text", "/dev/stdout"];
  return answer(execFileSync("aws", args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 }));
}

/** Room for `usd` of a budget, or an error that says why not. A meter that can't be read refuses: this work can wait */
export function hold(budget, usd, what, meter = ask) {
  const room = (event) => {
    let reply;
    try {
      reply = meter(event);
    } catch (error) {
      const why = String(error.stderr || error.message).trim().split("\n")[0];
      throw new Error(`The spending meter can't be read, so this stops here: ${why}`);
    }
    if (!reply.ok) throw new Error(reply.message ?? reply.error ?? `The spending meter said no (${reply.reason})`);
    return reply;
  };
  // N1_BUDGET_TEST=1 marks a trial of the meter itself: it counts the same and never alerts the phone
  const { id } = room({ do: "reserve", budget, micro: micro(usd), what, request: randomUUID(), ...(process.env.N1_BUDGET_TEST ? { test: true } : {}) });
  let open = true;
  return {
    extend: (more) => void room({ do: "extend", id, micro: micro(more) }),
    // What it really used. A settle that doesn't arrive leaves the whole hold counted, so nothing is lost
    settle: (used) => {
      if (!open) return;
      open = false;
      try {
        const reply = meter({ do: "settle", id, ...(used === undefined ? {} : { micro: micro(used) }) });
        if (!reply.ok) throw new Error("refused");
      } catch {
        console.error("The spending meter didn't take the final amount; the full estimate will count");
      }
    },
  };
}
