// Manual use: keeps the Playwright test stack running until Ctrl+C (see scripts/lib/e2e-stack.mjs).
import { startStack } from './lib/e2e-stack.mjs';

const stack = await startStack();
const bye = () => { void stack.stop().then(() => process.exit(0)); };
process.on('SIGINT', bye);
process.on('SIGTERM', bye);
