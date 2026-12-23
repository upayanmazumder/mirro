import {
  getMyPreferences,
  putMyPreferences,
  type Preferences,
  type PreferencesInput,
} from "../../api/gen";
import { adoptChoices, onChoice, themeStore } from "../../lib/theme";
import { session } from "./session";

type PreferenceDeps = {
  user: () => { id: string } | null;
  subscribe: (listener: () => void) => () => void;
  load: () => Promise<Preferences>;
  save: (preferences: PreferencesInput) => Promise<unknown>;
};

const browserDeps: PreferenceDeps = {
  user: session.user,
  subscribe: session.subscribe,
  load: async () => (await getMyPreferences({ throwOnError: true })).data,
  save: (body) => putMyPreferences({ body, throwOnError: true }),
};

/**
 * Keeps the look of a signed-in person in their account.
 * At sign-in a saved account value wins. An account with nothing saved takes the look of this device.
 * Each new choice saves to the account.
 * Sign-out changes nothing, so the page keeps its current look.
 */
export function syncPreferences(
  deps: PreferenceDeps = browserDeps,
): () => void {
  let userId: string | null = null;
  // A choice made while the account value loads is newer, so the loaded value is dropped.
  let choices = 0;

  const load = (id: string) => {
    const before = choices;
    deps.load().then(
      (preferences) => {
        if (choices !== before || deps.user()?.id !== id) return;
        if (preferences.saved) {
          adoptChoices(preferences);
          return;
        }
        const { theme, contrast } = themeStore.getState();
        deps.save({ theme, contrast }).catch(() => undefined);
      },
      // The page keeps the look of this device when the account cannot answer.
      () => undefined,
    );
  };

  const follow = () => {
    const id = deps.user()?.id ?? null;
    if (id !== null && id !== userId) load(id);
    userId = id;
  };

  const stopSession = deps.subscribe(follow);
  const stopChoice = onChoice((preferences) => {
    choices += 1;
    // A failed save keeps the choice on this device. The next choice tries again.
    if (deps.user() !== null) deps.save(preferences).catch(() => undefined);
  });
  follow();
  return () => {
    stopSession();
    stopChoice();
  };
}
