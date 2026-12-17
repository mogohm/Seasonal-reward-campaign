// Starts the disposable test stack in-process so teardown is graceful on every platform.
import { startStack } from '../../scripts/lib/e2e-stack.mjs';

export default async function globalSetup() {
  const stack = await startStack();
  return () => stack.stop();
}
