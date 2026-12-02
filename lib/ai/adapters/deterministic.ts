// The default adapter: a true no-op. It makes ZERO network calls and needs ZERO
// key. Returning raw:null tells the gateway there is no model answer, so the
// feature uses its own built-in deterministic engine. This is what makes a
// default Plumbline install free of any paid dependency and able to run offline.
import type { Adapter } from '../types';

export const deterministicAdapter: Adapter = {
  name: 'deterministic',
  async complete() {
    return { raw: null };
  },
};
