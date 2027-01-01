#!/usr/bin/env node
// Stands in for `gh pr list`. $FAKE/prs.json maps a branch to its pull requests. Without the file GitHub is out of reach.
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
try { console.log(JSON.stringify(JSON.parse(fs.readFileSync(path.join(process.env.FAKE, 'prs.json')))[args[args.indexOf('--head') + 1]] ?? [])); } catch { console.error('error connecting to api.github.com'); process.exit(1); }
