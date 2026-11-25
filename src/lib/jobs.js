// Async work goes through a Forge queue so LLM calls are never bound by the
// 25-second limit on UI resolvers and product-event triggers.
import { Queue } from '@forge/events';

export const QUEUE_KEY = 'precedent-jobs';

const queue = new Queue({ key: QUEUE_KEY });

export async function enqueue(body, { delayInSeconds } = {}) {
  const event = delayInSeconds ? { body, delayInSeconds } : { body };
  return queue.push(event);
}
