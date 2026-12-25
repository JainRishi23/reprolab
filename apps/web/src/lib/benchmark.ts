import { BenchmarkSchema, type Benchmark } from '@reprolab/shared';

/** Loads /benchmark.json, a static file that ships with the site. */
export async function loadBenchmark(): Promise<Benchmark> {
  const response = await fetch('/benchmark.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error('The benchmark file could not be loaded.');
  return BenchmarkSchema.parse(await response.json());
}
