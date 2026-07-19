export async function runWorker() {
  console.info("OVK worker scaffold started.");
  console.info("Next step: claim email_outbox rows with SKIP LOCKED and process retries.");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void runWorker();
}
