import * as Sentry from "@sentry/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getUserProfile, saveUserProfile } from "@/api/users";
import { getMemberPrivateDetails } from "@/api/memberPrivate";
import { uploadResizedProfilePicture } from "@/api/storage";
import type { UserProfilePayload } from "@/api/users";
import { useAuth } from "@/providers/AuthProvider";
import { isFirestoreOfflineError } from "@/utils/firebaseErrors";

type SaveVars = { data: UserProfilePayload; file?: File | null };

/** The member's own profile, with the private details only they can read. */
async function getOwnProfile(uid: string): Promise<UserProfilePayload | null> {
  const [profile, details] = await Promise.all([
    getUserProfile(uid),
    // The rest of the profile still works without these.
    getMemberPrivateDetails(uid).catch((error: unknown) => {
      if (!isFirestoreOfflineError(error)) Sentry.captureException(error);
      return {};
    }),
  ]);
  return profile && { ...profile, ...details };
}

export function useUserProfile() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const uid = user?.uid;

  const query = useQuery<UserProfilePayload | null>({
    queryKey: ["userProfile", uid],
    queryFn: async () => {
      if (!uid) return null;
      return getOwnProfile(uid);
    },
    enabled: !!uid,
    staleTime: 1000 * 60 * 2, // 2 minutes
    gcTime: 1000 * 60 * 30, // keep cache 30 min so offline reconnect doesn't evict it
  });

  const mutation = useMutation<
    UserProfilePayload | null,
    Error,
    SaveVars,
    { previous: UserProfilePayload | null }
  >({
    mutationFn: async (payload: SaveVars) => {
      if (!uid) throw new Error("Not authenticated");

      // The photo is shrunk in the browser to fit the storage size limit; the
      // `resize_user_avatar` Cloud Function then crops it and writes
      // `profileURL` server-side.
      let photoURL = payload.data.photoURL || null;
      if (payload.file) {
        photoURL = await uploadResizedProfilePicture(uid, payload.file);
      }

      // Derive displayName client-side as well for immediate optimistic consistency
      const first = (payload.data.firstName || "").trim();
      const last = (payload.data.lastName || "").trim();
      let displayName = payload.data.displayName?.trim();
      if (first || last)
        displayName = [first, last].filter(Boolean).join(" ").trim();
      // Don't send profileURL: the function owns it and a stale client value
      // would overwrite the resized URL.
      const { profileURL: _profileURL, ...rest } = payload.data;
      const toSave = { ...rest, displayName, photoURL };
      await saveUserProfile(uid, toSave);
      return toSave as UserProfilePayload;
    },
    onMutate: async (vars: SaveVars) => {
      await qc.cancelQueries({ queryKey: ["userProfile", uid] });
      const previous =
        qc.getQueryData<UserProfilePayload | null>(["userProfile", uid]) ??
        null;
      qc.setQueryData<UserProfilePayload | null>(
        ["userProfile", uid],
        (old) =>
          ({
            ...(old || {}),
            ...(vars.data || {}),
            displayName:
              (vars.data.firstName || "").trim() ||
              (vars.data.lastName || "").trim()
                ? [
                    (vars.data.firstName || "").trim(),
                    (vars.data.lastName || "").trim(),
                  ]
                    .filter(Boolean)
                    .join(" ")
                    .trim()
                : vars.data.displayName,
            photoURL: vars.file ? "__pending_upload__" : vars.data.photoURL,
          }) as UserProfilePayload
      );
      return { previous };
    },
    onError: (_err, _vars, context) => {
      qc.setQueryData(["userProfile", uid], context?.previous ?? null);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["userProfile", uid] });
      // Also invalidate any single-user queries that may be showing this profile
      if (uid) qc.invalidateQueries({ queryKey: ["user", uid] });
    },
  });

  return {
    userProfile: query.data,
    isLoading: query.isLoading,
    // isPending is true whenever there is no data yet (fetching OR paused/offline).
    // Use this in guards to avoid acting on undefined data during reconnect.
    isPending: query.isPending,
    isError: query.isError,
    refetch: query.refetch,
    save: mutation.mutateAsync,
    isSaving: mutation.status === "pending",
    saveError: mutation.error ?? null,
  };
}
