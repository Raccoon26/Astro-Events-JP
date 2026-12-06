import { parentPort, workerData } from 'node:worker_threads';
import jpeg from 'jpeg-js';

try {
  const image = jpeg.decode(workerData, {
    useTArray: true,
    formatAsRGBA: false,
    tolerantDecoding: false,
    maxResolutionInMP: 4.2,
    maxMemoryUsageInMB: 64,
  });
  parentPort.postMessage({ width: image.width, height: image.height });
} catch {
  parentPort.postMessage(null);
}
