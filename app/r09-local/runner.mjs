import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export function isolatedRunner(fence, commands) {
  const runner = randomUUID();
  const child = fork(
    fileURLToPath(new URL('./fence-runner.mjs', import.meta.url)),
    [],
    {
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      windowsHide: true,
      serialization: 'advanced',
      execArgv: [],
    },
  );
  const pending = new Map();
  let stopped = false;
  let exited;
  const closed = new Promise((resolve) => {
    exited = resolve;
  });
  function send(value) {
    if (child.connected) child.send(value, () => {});
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    fence.disconnect(runner);
    for (const { reject } of pending.values())
      reject(Error('Isolated runner disconnected'));
    pending.clear();
  }
  child.once('disconnect', stop);
  child.once('error', stop);
  child.once('exit', () => {
    stop();
    exited();
  });
  child.on('message', (message) => {
    const task = pending.get(message?.id);
    if (!task) return;
    if (message.type === 'invoke' && !task.started) {
      task.started = true;
      Promise.resolve()
        .then(() =>
          fence.forRunner(
            runner,
            () => commands[task.command](task.input, runner),
            task.generation,
          ),
        )
        .then(
          (value) => send({ type: 'done', id: message.id, value }),
          (error) =>
            send({ type: 'done', id: message.id, error: error.message }),
        );
    } else if (message.type === 'result' && task.started) {
      pending.delete(message.id);
      if (message.error) task.reject(Error(message.error));
      else task.resolve(message.value);
    }
  });
  return {
    pid: child.pid,
    submit(command, generation, input) {
      if (stopped || pending.size >= 8 || !Object.hasOwn(commands, command))
        return Promise.reject(Error('Isolated runner unavailable'));
      return new Promise((resolve, reject) => {
        const id = randomUUID();
        pending.set(id, { command, generation, input, resolve, reject });
        send({ type: 'submit', id });
      });
    },
    async close() {
      if (!stopped) {
        stop();
        child.kill();
      }
      await closed;
    },
  };
}
