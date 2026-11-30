#!/usr/bin/env node
import { runPrGuard } from "../src/pr-guard.mjs"

runPrGuard()
  .then((result) => {
    if (result.commentResult && result.commentResult.action !== "skipped") {
      console.log(
        `[memoreal-pr-guard] Comment ${result.commentResult.action} successfully (id: ${result.commentResult.commentId})`
      )
    } else {
      const reason = result.commentResult?.reason ? ` (${result.commentResult.reason})` : ""
      console.log(
        `[memoreal-pr-guard] Analyzed diff locally (Risk: ${result.local.riskLevel.toUpperCase()})${reason}`
      )
      console.log("\n" + result.commentBody)
    }
  })
  .catch((err) => {
    console.error(`[memoreal-pr-guard] Error: ${err.message}`)
    process.exit(1)
  })
