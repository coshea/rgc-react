import { useQuery } from "@tanstack/react-query";

import { getAllMemberPrivateDetails } from "@/api/memberPrivate";

export const MEMBER_PRIVATE_KEY = ["memberPrivate"] as const;

/** Admin-only: birth years and shirt sizes keyed by uid. */
export function useMemberPrivateDetails(enabled: boolean) {
  return useQuery({
    queryKey: MEMBER_PRIVATE_KEY,
    queryFn: getAllMemberPrivateDetails,
    enabled,
    staleTime: 60_000,
  });
}
