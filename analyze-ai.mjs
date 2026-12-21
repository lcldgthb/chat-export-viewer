#!/usr/bin/env node
// LocalChatArchive V2 AI analysis entry point.
// V1 entry points (build-archive.mjs / verify-archive.mjs) never import this file.

import { runAiCli } from './src/ai/cli.mjs';
import { createTerminalIO } from './src/ai/terminal.mjs';
import { installInterruptHandler } from './src/ai/signals.mjs';

const io = createTerminalIO();
const interrupts = installInterruptHandler(io);
const code = await runAiCli(process.argv.slice(2), { io, shouldStop: interrupts.shouldStop });
interrupts.dispose();
process.exitCode = code;
