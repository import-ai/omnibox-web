import { isSorting, runOrderChange } from './orderActivity';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => {
    resolve = done;
  });
  return { resolve, promise };
}

it('blocks either sort until the last queued drop settles, even after an error', async () => {
  const last = deferred();
  const change = jest.fn();
  const first = runOrderChange('ns', 'drop', async () => {
    throw new Error('write');
  });
  const second = runOrderChange('ns', 'drop', () => last.promise);
  await expect(first).rejects.toThrow('write');
  await runOrderChange('ns', 'teamspace', change);
  await runOrderChange('ns', 'private', change);
  expect(change).not.toHaveBeenCalled();
  last.resolve();
  await second;
  await runOrderChange('ns', 'private', change);
  expect(change).toHaveBeenCalledTimes(1);
});

it('blocks drops and duplicate confirms during a sort, without blocking another namespace', async () => {
  const request = deferred();
  const change = jest.fn();
  const sorting = runOrderChange('ns', 'private', () => request.promise);
  expect(isSorting('ns')).toBe(true);
  await runOrderChange('ns', 'drop', change);
  await runOrderChange('ns', 'teamspace', change);
  expect(change).not.toHaveBeenCalled();
  await runOrderChange('other', 'drop', change);
  expect(change).toHaveBeenCalledTimes(1);
  request.resolve();
  await sorting;
  expect(isSorting('ns')).toBe(false);
  await expect(
    runOrderChange('ns', 'private', () => {
      throw new Error('sort');
    })
  ).rejects.toThrow('sort');
  await runOrderChange('ns', 'drop', change);
  expect(change).toHaveBeenCalledTimes(2);
});
