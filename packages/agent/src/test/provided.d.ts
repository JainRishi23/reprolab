// The shop's test setup (apps/demo-shop/src/test/globalSetup.ts) starts an
// in-memory MongoDB and shares its address under this name.
import 'vitest';

declare module 'vitest' {
  export interface ProvidedContext {
    shopMongoUri: string;
  }
}
