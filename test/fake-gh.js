#!/usr/bin/env node
// Stands in for `gh`. $FAKE/prs.json maps a branch to its pull requests, for `gh pr list`. $FAKE/views.json maps an address
// to one pull request, for `gh pr view`. Without the file GitHub is out of reach.
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2), read = f => JSON.parse(fs.readFileSync(path.join(process.env.FAKE, f)));
try { console.log(JSON.stringify(args[1] === 'view' ? read('views.json')[args[2]] : (read('prs.json')[args[args.indexOf('--head') + 1]] ?? []))); } catch { console.error('error connecting to api.github.com'); process.exit(1); }
