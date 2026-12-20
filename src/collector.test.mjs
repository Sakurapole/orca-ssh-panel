import { execFileSync } from 'node:child_process'
import { assert, test } from 'orca/testing'
import { COMMAND, completeBody, parseMetrics } from './collector.ts'

test('fixed collector executes against real Linux procfs and root filesystem', (context) => {
  if (process.platform !== 'linux') {
    context.skip('Linux collector requires procfs')
    return
  }
  const output = execFileSync('sh', ['-c', COMMAND], { encoding: 'utf8', timeout: 10000 })
  const body = completeBody(output.split('\n'))
  assert.notEqual(body, null)
  const metrics = parseMetrics(body)
  assert.ok(metrics)
  assert.ok(metrics.cpu >= 0 && metrics.cpu <= 100)
  assert.ok(metrics.memory.total > 0)
  assert.ok(metrics.disk.total > 0)
  assert.ok(metrics.processes.length)
  assert.ok(metrics.network.length)
  assert.ok(metrics.network.every(item => item.receiveRate >= 0 && item.sendRate >= 0))
})
