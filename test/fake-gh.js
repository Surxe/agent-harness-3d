#!/usr/bin/env node
// Stands in for `gh`. $FAKE/prs.json maps a branch to its pull requests, for `gh pr list`. $FAKE/views.json maps an address
// to one pull request, for `gh pr view`. Without the file GitHub is out of reach. $FAKE/merges.json lists what the user had merged, for the
// search with `gh api`, and each search is added to $FAKE/searches.
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2), read = f => JSON.parse(fs.readFileSync(path.join(process.env.FAKE, f)));
if (args[0] === 'api') {
  const since = args.find(a => a.startsWith('q=')).match(/merged:>=(\S+)/)[1]; fs.appendFileSync(path.join(process.env.FAKE, 'searches'), `${since}\n`);
  let all = []; try { all = read('merges.json'); } catch (e) { if (e.code !== 'ENOENT') { console.error('error connecting to api.github.com'); process.exit(1); } }
  for (const p of all) if (p.mergedAt >= since) console.log(JSON.stringify(p)); process.exit();
}
try { console.log(JSON.stringify(args[1] === 'view' ? read('views.json')[args[2]] : (read('prs.json')[args[args.indexOf('--head') + 1]] ?? []))); } catch { console.error('error connecting to api.github.com'); process.exit(1); }
