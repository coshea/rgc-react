import { useQuery } from "@tanstack/react-query";
import { getUsers, getUsersByIds, type User } from "@/api/users";
import { useMemberAccess } from "@/hooks/useMemberAccess";
import { useAuth } from "@/providers/AuthProvider";
import { useMemo } from "react";

/**
 * useUsers
 * React Query powered fetch of all user profiles (alphabetically ordered).
 * Caches for 5 minutes (stale) and keeps previous data to avoid UI flicker.
 *
 * Accounts that have never paid dues can't read other profiles, so they get
 * only their own; visitors get none. Callers should fall back to the names
 * stored on winners, registrations and championships.
 */
export function useUsers() {
  const { user, userLoggedIn } = useAuth();
  const { canViewMembers, loading: loadingAccess } = useMemberAccess();
  const uid = user?.uid;

  const query = useQuery<User[]>({
    queryKey: ["users", canViewMembers ? "full" : (uid ?? "none")],
    queryFn: () => (canViewMembers ? getUsers() : getUsersByIds([uid!])),
    enabled: userLoggedIn && !!uid && !loadingAccess,
    staleTime: 1000 * 60 * 5, // 5 minutes
    gcTime: 1000 * 60 * 10, // garbage collect after 10 minutes idle
    refetchOnWindowFocus: false,
    placeholderData: (prev) => prev, // keep previous to prevent flash
  });

  return {
    users: query.data || [],
    isLoading: query.isLoading || loadingAccess,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error as Error | null,
    refetch: query.refetch,
  };
}

/**
 * useUsersMap
 * Lightweight derived hook returning an id->User map for O(1) lookups.
 * Memoized off the users array reference.
 */
export function useUsersMap() {
  const { users, isLoading, isFetching } = useUsers();
  const map = useMemo(() => {
    const m = new Map<string, User>();
    for (const u of users) m.set(u.id, u);
    return m;
  }, [users]);
  return { usersMap: map, isLoading, isFetching, count: users.length };
}
