// Saves a finished run from the API as a recorded run in the web app.
//
//   npm run export-run -- --api=https://your-api.onrender.com --run=<run id>
//   npm run export-run -- --api=http://localhost:10000 --run=<run id> --name=coupon-demo
//
// A recorded run is a real run, replayed from files. The web app always
// labels it "Recorded". Commit the new folder to publish it.
import { exportRun } from './lib/exportRun.mjs';

const arg = (name) =>
  process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);

const apiBase = arg('api');
const runId = arg('run');
if (!apiBase || !runId) {
  console.error('Usage: npm run export-run -- --api=<API address> --run=<run id> [--name=<folder name>]');
  process.exit(2);
}

try {
  const result = await exportRun({ apiBase, runId, name: arg('name') });
  console.log(`Recorded "${result.name}": ${String(result.files)} files, ${String(Math.round(result.bytes / 1024))} KB`);
  console.log(`Folder: ${result.dir}`);
  if (result.bytes > 8_000_000) {
    console.log('Note: this recording is over 8 MB. Consider whether it should go into git.');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'The export failed.');
  process.exit(1);
}
