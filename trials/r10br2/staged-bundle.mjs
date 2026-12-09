import { build } from 'esbuild';

export async function buildTrialQueue(outdir) {
  const options = {
    outdir,
    bundle: true,
    platform: 'browser',
    format: 'esm',
    minify: true,
    metafile: true,
    write: false,
  };
  const [scheduler, consumer] = await Promise.all([
    build({ ...options, entryPoints: ['trials/r10br2/staged-scheduler.ts'] }),
    build({
      ...options,
      entryPoints: ['trials/r10br2/staged-consumer.ts'],
      splitting: true,
    }),
  ]);
  return {
    outputFiles: [...scheduler.outputFiles, ...consumer.outputFiles],
    metafile: {
      inputs: { ...scheduler.metafile.inputs, ...consumer.metafile.inputs },
      outputs: { ...scheduler.metafile.outputs, ...consumer.metafile.outputs },
    },
  };
}
