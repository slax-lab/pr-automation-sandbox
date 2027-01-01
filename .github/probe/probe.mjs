// Probe: call each GitHub API the PR automation plans to use and record the
// HTTP status and the permission GitHub says it accepts. Sandbox only.
const [, , job] = process.argv
const { REPO: repo, PR: pr, SHA: sha, EVENT: event, GH_TOKEN: token } = process.env
const api = 'https://api.github.com'
async function call(name, method, path, body) {
  const res = await fetch(api + path, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let message = ''
  let data
  try { data = JSON.parse(text); message = data.message ?? '' } catch {}
  return { name, method, path: path.replace(/\?.*/, ''), status: res.status, message, accepted: res.headers.get('x-accepted-github-permissions'), data }
}
const r = `/repos/${repo}`
const results = []
const push = x => { const { data, ...rest } = x; results.push(rest); return data }
const meta = push(await call('repo', 'GET', r))
push(await call('pull', 'GET', `${r}/pulls/${pr}`))
push(await call('pull files', 'GET', `${r}/pulls/${pr}/files?per_page=100`))
push(await call('pull reviews', 'GET', `${r}/pulls/${pr}/reviews`))
push(await call('open pulls', 'GET', `${r}/pulls?state=open`))
push(await call('issue', 'GET', `${r}/issues/${pr}`))
const comments = push(await call('issue comments', 'GET', `${r}/issues/${pr}/comments`))
if (Array.isArray(comments) && comments[0]) push(await call('one comment', 'GET', `${r}/issues/comments/${comments[0].id}`))
push(await call('issue events', 'GET', `${r}/issues/${pr}/events?per_page=100`))
push(await call('issue timeline', 'GET', `${r}/issues/${pr}/timeline?per_page=100`))
push(await call('commit', 'GET', `${r}/commits/${sha}`))
push(await call('combined status', 'GET', `${r}/commits/${sha}/status`))
push(await call('check runs all', 'GET', `${r}/commits/${sha}/check-runs?filter=all&per_page=100`))
push(await call('collaborator permission', 'GET', `${r}/collaborators/boxcounter/permission`))
push(await call('repo labels', 'GET', `${r}/labels`))
push(await call('actions runs', 'GET', `${r}/actions/runs?per_page=5`))
push(await call('graphql lastEditedAt', 'POST', '/graphql', { query: `query { repository(owner: "${repo.split('/')[0]}", name: "${repo.split('/')[1]}") { pullRequest(number: ${pr}) { lastEditedAt } } }` }))
push(await call('create check run', 'POST', `${r}/check-runs`, { name: `probe ${job}`, head_sha: sha, status: 'completed', conclusion: 'neutral', external_id: `pr:${pr}:${job}`, output: { title: job, summary: `${event} ${job}` } }))
push(await call('create status', 'POST', `${r}/statuses/${sha}`, { state: 'success', context: `probe ${job}`, description: event }))
push(await call('add existing label', 'POST', `${r}/issues/${pr}/labels`, { labels: ['probe-existing'] }))
push(await call('remove label', 'DELETE', `${r}/issues/${pr}/labels/probe-existing`))
push(await call('add missing label (autocreate)', 'POST', `${r}/issues/${pr}/labels`, { labels: [`probe-auto-${job}`] }))
push(await call('create label', 'POST', `${r}/labels`, { name: `probe-new-${job}`, color: 'cccccc' }))
push(await call('delete label', 'DELETE', `${r}/labels/probe-new-${job}`))
push(await call('dispatch workflow', 'POST', `${r}/actions/workflows/probe-dispatch.yml/dispatches`, { ref: 'dev', inputs: { pr: String(pr), source: `${event}:${job}`, group: `perm-${job}`, sleep: '0' } }))
console.log('PROBE_RESULT ' + JSON.stringify({ job, event, pr, sha, results }))
const rows = results.map(x => `| ${x.name} | ${x.method} | ${x.status} | ${x.accepted ?? ''} | ${String(x.message).slice(0, 80)} |`)
const fs = await import('node:fs')
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, [`### ${job} (${event})`, '', '| call | method | status | accepted | message |', '| --- | --- | --- | --- | --- |', ...rows, ''].join('\n'))
