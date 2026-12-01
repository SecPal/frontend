// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { formatDate, formatDateTime } from "@/lib/dateUtils";
import type { Employee } from "@/types/api";
import { DescriptionDetails, DescriptionList, DescriptionTerm } from "@/ui";

const statuses = {
  not_registered: msg`Not Registered`,
  pending: msg`Pending`,
  active: msg`Active`,
  suspended: msg`Suspended`,
  revoked: msg`Revoked`,
};

export function EmployeeBwrPanel({ employee }: { employee: Employee }) {
  const { _, i18n } = useLingui();

  return (
    <DescriptionList>
      <DescriptionTerm>
        <Trans>BWR Status</Trans>
      </DescriptionTerm>
      <DescriptionDetails>
        {_(statuses[employee.bwr_status ?? "not_registered"])}
      </DescriptionDetails>
      <DescriptionTerm>
        <Trans>Bewacher-ID</Trans>
      </DescriptionTerm>
      <DescriptionDetails>{employee.bwr_id ?? "—"}</DescriptionDetails>
      <DescriptionTerm>
        <Trans>BWR Submission Date</Trans>
      </DescriptionTerm>
      <DescriptionDetails>
        {employee.bwr_submission_date
          ? formatDate(employee.bwr_submission_date, i18n.locale)
          : "—"}
      </DescriptionDetails>
      <DescriptionTerm>
        <Trans>BWR Registration Date</Trans>
      </DescriptionTerm>
      <DescriptionDetails>
        {employee.bwr_registered_at
          ? formatDateTime(employee.bwr_registered_at, i18n.locale)
          : "—"}
      </DescriptionDetails>
    </DescriptionList>
  );
}
