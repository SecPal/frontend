<!--
SPDX-FileCopyrightText: 2026 SecPal Contributors
SPDX-License-Identifier: CC0-1.0
-->

# Live onboarding test account

Use a private SecPal workspace with the protected API and PostgreSQL. Create a
disposable personnel record in `pre_contract` status and invite the account
through the regular membership invitation flow. Select the active workspace
membership linked to that employee. The membership needs `onboarding.self.read`
and `onboarding.self.update` for its linked employee.

Use an editable onboarding dossier in `account_initialized` or `in_progress`.
Create the applicable employment period through the employment API if the test
scenario needs a contractual start. The wizard obtains the date from
`GET /v1/onboarding/steps` for the selected membership.

Set `TEST_USER_EMAIL` and `TEST_USER_PASSWORD` for the accepted invitation and
run `npm run test:e2e:live:onboarding` in the assigned workspace. Use a fresh
disposable dossier to run the full wizard again after submission.
