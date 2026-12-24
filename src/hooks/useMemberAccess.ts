import { useAdminFlag } from "@/components/membership/hooks";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useAuth } from "@/providers/AuthProvider";
import { hasEverPaid } from "@/utils/membership";

/**
 * Whether the signed-in person may see other members' profiles: anyone who
 * has ever paid dues, board members and admins. Mirrors `canViewMembers()` in
 * `firestore.rules`; reads outside it are denied.
 */
export function useMemberAccess() {
  const { user } = useAuth();
  const { userProfile, isPending } = useUserProfile();
  const fromProfile =
    !!user && (hasEverPaid(userProfile) || userProfile?.boardMember === true);
  // Most people are covered by their profile, so skip the admin listener.
  const { isAdmin, loadingAdmin } = useAdminFlag(fromProfile ? null : user);

  const canViewMembers = fromProfile || (!!user && isAdmin);
  return {
    canViewMembers,
    loading: !!user && !canViewMembers && (isPending || loadingAdmin),
  };
}
