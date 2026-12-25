/**
 * 串行队列：把并发调用排队成一次只跑一个的任务链。
 * 用于 userScripts 注册流程，避免并发的 unregister/register 相互覆盖。
 */

export type SerialQueue = <T>(task: () => Promise<T>) => Promise<T>;

export function createSerialQueue(): SerialQueue {
  let tail: Promise<unknown> = Promise.resolve();

  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task, task);
    // 保留队列可继续执行，同时不吞掉调用方拿到的错误
    tail = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };
}
