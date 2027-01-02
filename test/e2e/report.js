// Puts the result of `npm run test:e2e` on the commit at GitHub, as the check `e2e` that main asks for. These checks need a signed-in Claude
// and the server, so GitHub cannot run them. In CI this file runs with --ci: work that only changes documents passes without a run, and
// anything else says what to do.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const run = (cmd, ...a) => execFileSync(cmd, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const post = (sha, state, description, repo = '{owner}/{repo}') => run('gh', 'api', `repos/${repo}/statuses/${sha}`, '-f', 'context=e2e', '-f', `state=${state}`, '-f', `description=${description.slice(0, 140)}`);

// What is in plugin/ is read by Claude, so a document there is code.
export const docsOnly = files => files.length > 0 && files.every(f => /\.md$/.test(f) && !f.startsWith('plugin/'));
export const verdict = ({ failed, passed, skipped, seconds }) => ({ state: failed ? 'failure' : 'success', description: `${failed ? `${failed} failed, ` : ''}${passed} passed in ${seconds}s${skipped.length ? `. Skipped: ${skipped.join(', ')}` : ''}` });
// Why a result would not be about what is on GitHub, or null.
export const unfit = ({ began, head, dirty, pushed }) => (dirty ? 'there are changes that are not committed' : head !== began ? 'another commit was checked out meanwhile' : !pushed ? 'this commit is not on GitHub. Push it, then run this again' : null);

const look = began => { const head = run('git', 'rev-parse', 'HEAD'); let pushed = true; try { run('gh', 'api', `repos/{owner}/{repo}/commits/${head}`, '-q', '.sha'); } catch { pushed = false; } return { began: began ?? head, head, dirty: !!run('git', 'status', '--porcelain'), pushed }; };
// Called before the first check. Returns what to call with the result.
export function reporter() {
  const first = look(), early = unfit(first); if (early) console.log(`NOTE  the result will not go to GitHub: ${early}`);
  return result => {
    const why = early ?? unfit(look(first.began)); if (why) return console.log(`Not reported to GitHub: ${why}`);
    const { state, description } = verdict(result); try { post(first.began, state, description); console.log(`Reported to GitHub: ${state}`); } catch (e) { console.log(`Not reported to GitHub: ${e.stderr || e.message}`); }
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--ci')) {
  const { pull_request: { number, head }, repository: { full_name: repo } } = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  // A renamed file counts under both names.
  const files = run('gh', 'api', '--paginate', `repos/${repo}/pulls/${number}/files`, '-q', '.[] | .filename, .previous_filename // empty').split('\n').filter(Boolean);
  const known = run('gh', 'api', `repos/${repo}/commits/${head.sha}/status`, '-q', '[.statuses[] | select(.context == "e2e" and .state != "pending")] | length') !== '0';
  if (docsOnly(files)) post(head.sha, 'success', 'Only documents changed', repo); else if (!known) post(head.sha, 'pending', 'Run npm run test:e2e on this commit, once it is pushed', repo);
}
