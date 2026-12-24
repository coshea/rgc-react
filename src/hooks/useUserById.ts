import { useQuery } from "@tanstack/react-query";
import { getUserProfile } from "@/api/users";
import type { User } from "@/api/users";
import { useMemberAccess } from "@/hooks/useMemberAccess";
import { useAuth } from "@/providers/AuthProvider";

/**
 * Hook to fetch a specific user's profile by their ID
 * More efficient than useUsersMap when you only need one user.
 * Other members' profiles load only for people who may see them.
 */
export function useUserById(userId: string | undefined) {
  const { user } = useAuth();
  const { canViewMembers, loading: loadingAccess } = useMemberAccess();
  const isOwn = !!userId && user?.uid === userId;

  const query = useQuery<User | null>({
    queryKey: ["user", userId],
    queryFn: async () => {
      if (!userId) return null;
      const profile = await getUserProfile(userId);
      if (!profile) return null;

      // Convert UserProfilePayload to User by adding the id
      return {
        ...profile,
        id: userId,
      } as User;
    },
    enabled: !!userId && (isOwn || canViewMembers),
    staleTime: 1000 * 60 * 5, // 5 minutes - user profiles don't change frequently
  });

  return {
    user: query.data,
    isLoading: query.isLoading || (!isOwn && loadingAccess),
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
