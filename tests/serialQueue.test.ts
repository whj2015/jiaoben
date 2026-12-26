import { describe, it, expect } from 'vitest';
import { createSerialQueue } from '../domain/serialQueue';

describe('createSerialQueue', () => {
  it('should run concurrent tasks one at a time in order', async () => {
    const queue = createSerialQueue();
    let active = 0;
    let maxActive = 0;
    const order: number[] = [];

    const task = (id: number) =>
      queue(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        order.push(id);
        active -= 1;
        return id;
      });

    const results = await Promise.all([task(1), task(2), task(3)]);

    expect(results).toEqual([1, 2, 3]);
    expect(order).toEqual([1, 2, 3]);
    expect(maxActive).toBe(1);
  });

  it('should keep processing after a task rejects', async () => {
    const queue = createSerialQueue();

    await expect(
      queue(async () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');

    await expect(queue(async () => 'ok')).resolves.toBe('ok');
  });
});
