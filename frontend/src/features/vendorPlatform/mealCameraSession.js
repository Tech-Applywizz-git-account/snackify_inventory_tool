// A camera permission prompt cannot be cancelled, but its eventual stream must
// never attach or decode after Stop, navigation, access loss or another start.
export function createMealCameraSession() {
  let generation = 0,
    stream = null,
    controls = null;
  const stopStream = (s) => s?.getTracks?.().forEach((t) => t.stop());
  function stop() {
    generation++;
    controls?.stop();
    controls = null;
    stopStream(stream);
    stream = null;
  }
  return {
    stop,
    async start({ openStream, decode, onResult }) {
      stop();
      const g = generation;
      let opened;
      try {
        opened = await openStream();
        if (g !== generation) {
          stopStream(opened);
          return false;
        }
        stream = opened;
        const controller = await decode(opened, (result) => {
          if (g === generation) onResult(result);
        });
        if (g !== generation) {
          controller?.stop();
          stopStream(opened);
          return false;
        }
        controls = controller;
        return true;
      } catch (e) {
        if (g !== generation) {
          stopStream(opened);
          return false;
        }
        stop();
        throw e;
      }
    },
  };
}
