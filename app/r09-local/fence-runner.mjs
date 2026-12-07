// This child has no storage bindings or provider credentials.
if (!process.send) throw Error('Isolated runner requires a parent IPC channel');
process.on('message', (message) => {
  if (message?.type === 'submit') {
    process.send({ ...message, type: 'invoke' });
  } else if (message?.type === 'done') {
    process.send({ ...message, type: 'result' });
  }
});
