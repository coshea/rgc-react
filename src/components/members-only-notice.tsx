import { buttonVariants } from "@heroui/react";
import { Link as RouterLink } from "react-router-dom";

import { EmptyStateMessage } from "@/components/empty-state-message";
import { siteConfig } from "@/config/site";

/** Shown in place of member details to accounts that have never paid dues. */
export function MembersOnlyNotice({ className }: { className?: string }) {
  return (
    <EmptyStateMessage
      icon="lucide:lock"
      title="For paid members"
      description="Member names and contact details appear once your first dues payment is recorded. If you paid by check, that's after the club confirms it."
      className={className}
      action={
        <RouterLink
          to={siteConfig.pages.membership.link}
          className={buttonVariants({ className: "h-11" })}
        >
          View membership options
        </RouterLink>
      }
    />
  );
}
