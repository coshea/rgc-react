import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";

import type { Person } from "../people.ts";

// The emulators load firestore.rules and storage.rules from firebase.json.
export const startRulesTest = (): Promise<RulesTestEnvironment> =>
  initializeTestEnvironment({
    projectId: "demo-rgc",
    firestore: { host: "127.0.0.1", port: 8080 },
    storage: { host: "127.0.0.1", port: 9199 },
  });

export const signedInAs = (env: RulesTestEnvironment, person: Person) =>
  env.authenticatedContext(person.uid, {
    email: person.email,
    email_verified: true,
  });
