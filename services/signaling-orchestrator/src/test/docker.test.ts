import test from 'node:test';
import assert from 'node:assert/strict';
import { ContainerOrchestrator } from '../docker';

function createFakeDocker(initialContainers: number) {
  let count = initialContainers;
  return {
    listContainers: async () => Array.from({ length: count }, (_, i) => ({ Id: `ctr-${i}` })),
    createContainer: async (opts: any) => {
      count++;
      return {
        id: `ctr-${opts.name}`,
        start: async () => {}
      };
    },
    getContainer: (id: string) => ({
      inspect: async () => ({ State: { Running: true } }),
      stop: async () => {
        count = Math.max(0, count - 1);
      }
    })
  };
}

test('ContainerOrchestrator enforces 3-session GPU admission control cap', async () => {
  const fakeDocker = createFakeDocker(0);
  const orch = new ContainerOrchestrator({
    dockerClient: fakeDocker as any,
    maxContainers: 3
  });

  const c1 = await orch.spawnSessionContainer('sess-1');
  const c2 = await orch.spawnSessionContainer('sess-2');
  const c3 = await orch.spawnSessionContainer('sess-3');

  assert.ok(c1 && c2 && c3);
  assert.equal(await orch.getActiveContainerCount(), 3);

  await assert.rejects(
    () => orch.spawnSessionContainer('sess-4'),
    /GPU VRAM Capacity Reached \(3\/3 active sessions\)/
  );
});
