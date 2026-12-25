// What other packages may use from the demo shop.
// The runner starts a shop with a flag. The agent's own code must never
// import this: it may only know the shop's address.
export { BUG_FLAGS, NO_BUGS, parseBugFlags, type BugFlag, type BugFlags } from './flags.js';
export {
  createShop,
  startShop,
  type CreateShopOptions,
  type RunningShop,
  type Shop,
  type StartShopOptions,
} from './shop.js';
