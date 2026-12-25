import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { getBytes, ref, uploadString } from "firebase/storage";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

import { people } from "../people.ts";
import { seed } from "../seed.ts";
import { signedInAs, startRulesTest } from "./helpers.ts";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await startRulesTest();
});
beforeEach(async () => {
  await Promise.all([seed(), env.clearStorage()]);
});
afterAll(() => env.cleanup());

const { member, admin, oldFlag } = people;

describe("club files", () => {
  it("can be added only by admins", async () => {
    for (const path of ["docs/minutes.txt", "public-docs/letter.txt"]) {
      for (const person of [member, oldFlag]) {
        const storage = signedInAs(env, person).storage();
        await assertFails(uploadString(ref(storage, path), "hello"));
      }
      const storage = signedInAs(env, admin).storage();
      await assertSucceeds(uploadString(ref(storage, path), "hello"));
    }
  });

  it("in docs/ need a signed-in reader; public-docs/ doesn't", async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      const storage = context.storage();
      await uploadString(ref(storage, "docs/minutes.txt"), "hello");
      await uploadString(ref(storage, "public-docs/letter.txt"), "hello");
    });
    const visitor = env.unauthenticatedContext().storage();
    const signedIn = signedInAs(env, member).storage();
    await assertFails(getBytes(ref(visitor, "docs/minutes.txt")));
    await assertSucceeds(getBytes(ref(signedIn, "docs/minutes.txt")));
    await assertSucceeds(getBytes(ref(visitor, "public-docs/letter.txt")));
  });
});
