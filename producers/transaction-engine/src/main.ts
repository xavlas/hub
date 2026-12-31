#!/usr/bin/env node
import { runProducer } from "./index.ts";

process.exitCode = await runProducer(process.argv.slice(2), process.env);
