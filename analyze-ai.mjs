#!/usr/bin/env node
// LocalChatArchive V2 AI analysis entry point.
// V1 entry points (build-archive.mjs / verify-archive.mjs) never import this file.

import { runAiCli } from './src/ai/cli.mjs';

const code = await runAiCli(process.argv.slice(2));
process.exitCode = code;
