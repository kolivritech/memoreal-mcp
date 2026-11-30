#!/usr/bin/env node
import { runPrGuard } from "../src/pr-guard.mjs"

runPrGuard()
  .then((result) => {
    if (result.commentResult) {
      console.log(
        `[memoreal-pr-guard] Comment ${result.commentResult.action} successfully (id: ${result.commentResult.commentId})`
      )
    } else {
      console.log(
        `[memoreal-pr-guard] Analyzed diff locally (Risk: ${result.local.riskLevel.toUpperCase()})`
      )
      if (process.stdout.isTTY) {
        console.log("\n" + result.commentBody)
      }
    }
  })
  .catch((err) => {
    console.error(`[memoreal-pr-guard] Error: ${err.message}`)
    process.exit(1)
  })
