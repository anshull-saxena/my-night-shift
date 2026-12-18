import { Factory } from '../../src/factory.mjs';
const factory = new Factory(process.argv[2], { demo: true });
const transition = factory.transition.bind(factory);
factory.transition = async (phase, details) => {
  await transition(phase, details);
  if (phase === process.argv[3] && (!process.argv[4] || factory.job.id === process.argv[4])) {
    process.send({ phase });
    await new Promise(() => setInterval(() => {}, 1000));
  }
};
await factory.run();
