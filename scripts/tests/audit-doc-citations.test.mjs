import assert from 'node:assert/strict'
import fs, { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { spawnSync } from 'node:child_process'
// eslint-disable-next-line test/no-import-node-test -- this fixture lane runs under `node --test`
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.join(__dirname, '..', '..')
const auditorPath = path.join(__dirname, 'audit-doc-citations.mjs')

// Slice the `unit-test` job only, from its header to the next top-level job
// header, so a step placed in a different job cannot satisfy the assertion.
function unitTestStepLines(yaml) {
  const lines = yaml.split('\n')
  const start = lines.findIndex(line => /^ {2}unit-test:\s*$/.test(line))
  assert.notEqual(start, -1, 'ci.yml must define a unit-test job')
  const end = lines.findIndex((line, i) => i > start && /^ {2}[\w-]+:\s*$/.test(line))
  assert.notEqual(end, -1, 'ci.yml must define a job after unit-test')
  return lines.slice(start, end)
}

function fixtureDoc(t, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doc-citations-'))
  const doc = path.join(dir, 'fixture.md')
  fs.writeFileSync(doc, `# Fixture\n\n${body}\n`)
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return doc
}

function runAuditor(doc) {
  return spawnSync(process.execPath, [auditorPath, '--doc', doc], { encoding: 'utf-8' })
}

function outputOf(result) {
  return `${result.stdout ?? ''}${result.stderr ?? ''}`
}

test('RED: a deleted relative path with a line range is reported as broken', (t) => {
  const doc = fixtureDoc(t, 'see `libs/auth.ts:10-15` for the gate')
  const result = runAuditor(doc)
  assert.notEqual(result.status, 0, `auditor accepted a deleted citation:\n${outputOf(result)}`)
  assert.match(outputOf(result), /broken citation/)
  assert.ok(outputOf(result).includes('libs/auth.ts:10-15'), `diagnostic must name the citation:\n${outputOf(result)}`)
})

test('GREEN: an indexed .agents skill SKILL.md:line citation resolves', (t) => {
  const doc = fixtureDoc(t, 'see `.agents/skills/airi-memory-retrieval-engine/SKILL.md:11`')
  const result = runAuditor(doc)
  assert.equal(result.status, 0, `auditor rejected a valid .agents skill citation:\n${outputOf(result)}`)
  assert.doesNotMatch(outputOf(result), /broken citation/)
})

test('Guard A: canonical citation with ports and prose references passes', (t) => {
  const doc = fixtureDoc(t, 'see `packages/stage-ui/src/libs/secret-storage-keys.ts:1` and `ws://localhost:6121/ws` '
    + '(port 6121, localhost:6121, 127.0.0.1:6121, §5, Section 4, Step 3, line 10)')
  const result = runAuditor(doc)
  assert.equal(result.status, 0, `auditor rejected valid prose:\n${outputOf(result)}`)
  assert.doesNotMatch(outputOf(result), /broken citation/)
})

test('Guard B: a valid path plus symbol with no line anchor passes', (t) => {
  const doc = fixtureDoc(t, 'see `scripts/upstream-tracker.mjs` and the `TARGET_CONFIGS` symbol')
  const result = runAuditor(doc)
  assert.equal(result.status, 0, `auditor rejected a symbol-only citation:\n${outputOf(result)}`)
  assert.doesNotMatch(outputOf(result), /broken citation/)
})

test('Guard C: a bare :digits continuation anchor after a cited file passes', (t) => {
  const doc = fixtureDoc(t, 'see `packages/stage-ui/src/libs/secret-storage-keys.ts:5`; '
    + 'the helper is at `:37`')
  const result = runAuditor(doc)
  assert.equal(result.status, 0, `auditor rejected a continuation anchor:\n${outputOf(result)}`)
  assert.doesNotMatch(outputOf(result), /broken citation/)
})

test('Out-of-range: a uniquely resolvable relative path past EOF is broken', (t) => {
  const doc = fixtureDoc(t, 'see `libs/secret-storage-keys.ts:999999` for keys')
  const result = runAuditor(doc)
  assert.notEqual(result.status, 0, `auditor accepted a past-EOF relative anchor:\n${outputOf(result)}`)
  assert.match(outputOf(result), /cited line out of range/)
  assert.ok(outputOf(result).includes('libs/secret-storage-keys.ts:999999'), `diagnostic must name the citation:\n${outputOf(result)}`)
})

test('Ambiguous: two fixture files sharing a suffix are reported as broken', (t) => {
  const doc = fixtureDoc(t, 'see `libs/auth.ts:10-15` for the gate')
  const dir = path.dirname(doc)
  for (const twin of ['a', 'b']) {
    const nested = path.join(dir, twin, 'libs')
    fs.mkdirSync(nested, { recursive: true })
    fs.writeFileSync(path.join(nested, 'auth.ts'), 'export const gate = true\n')
  }
  const result = runAuditor(doc)
  assert.notEqual(result.status, 0, `auditor accepted an ambiguous relative path:\n${outputOf(result)}`)
  assert.match(outputOf(result), /cited path is ambiguous/)
  assert.ok(outputOf(result).includes('libs/auth.ts:10-15'), `diagnostic must name the citation:\n${outputOf(result)}`)
})

test('Wiring: package.json defines test:doc-citations:unit with the exact command', () => {
  const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf-8'))
  assert.equal(
    pkg.scripts?.['test:doc-citations:unit'],
    'node --test scripts/tests/audit-doc-citations.test.mjs',
    'package.json is missing the exact "test:doc-citations:unit" script value',
  )
})

test('Wiring: unit-test job runs the doc-citation unit test after the audit step', () => {
  const ciYaml = readFileSync(path.join(repoRoot, '.github/workflows/ci.yml'), 'utf-8')
  const steps = unitTestStepLines(ciYaml)
  const auditStep = '      - run: pnpm run test:doc-citations'
  const unitStep = '      - run: node --test scripts/tests/audit-doc-citations.test.mjs'
  const auditIdx = steps.indexOf(auditStep)
  assert.notEqual(auditIdx, -1, 'unit-test job is missing the test:doc-citations step')
  assert.ok(
    steps.indexOf(unitStep) > auditIdx,
    'unit-test job is missing the exact "- run: node --test scripts/tests/audit-doc-citations.test.mjs" step after test:doc-citations',
  )
})
