import { runForeground, startWatcher } from "./watcher";

export { runForeground, startWatcher };

function main(): void {
  runForeground();
}

if (require.main === module) {
  main();
}
