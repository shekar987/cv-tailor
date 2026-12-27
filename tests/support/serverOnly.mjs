// Next supplies the "server-only" marker for server modules. This runs an import of one
// in plain Node, as tests/sponsorRegister does, and takes the stand-in away afterwards.
import { registerHooks } from "node:module";

export async function withServerOnly(load) {
  const marker = registerHooks({
    resolve(id, context, next) {
      return id === "server-only" ? { url: "data:text/javascript,export{}", shortCircuit: true } : next(id, context);
    },
  });
  try {
    return await load();
  } finally {
    marker.deregister();
  }
}
