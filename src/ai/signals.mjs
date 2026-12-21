// SIGINT handling for the V2 AI CLI. First Ctrl+C requests a graceful stop: the pipeline
// stops dispatching further requests, saves resumable state and releases only its own lock.

export function installInterruptHandler(io) {
  let interrupted = false;
  const handler = () => {
    interrupted = true;
    if (io && typeof io.cancel === 'function') io.cancel();
  };
  process.on('SIGINT', handler);
  return {
    shouldStop: () => interrupted,
    dispose: () => process.removeListener('SIGINT', handler),
  };
}
