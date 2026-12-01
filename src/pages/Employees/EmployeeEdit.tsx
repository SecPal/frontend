// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { msg } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useLingui } from "@lingui/react";
import type {
  Employee,
  EmployeeAddress,
  EmployeeFormData,
  EmployeeUpdateRequest,
} from "@/types/api";
import { Button } from "@/ui/button";
import { Input } from "@/ui/input";
import { FormSkeleton } from "@/ui/loading";
import { fetchEmployee, updateEmployee } from "../../services/employeeApi";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Card,
  CardContent,
  FieldGroup,
  Field,
  FieldError,
  FieldLabel,
  EmployeeFieldset as Fieldset,
  EmployeeLegend as Legend,
  EmployeeLinkButton as LinkButton,
  EmployeePageText as PageText,
  EmployeePageTitle as PageTitle,
} from "@/ui";
import { EmployeeAddressFields } from "./EmployeeAddressFields";
import {
  employeeAddressToDraft,
  emptyPostalAddressDraft,
  hasPostalAddressDraftValue,
} from "./employeeAddressDraft";
import {
  buildAddressesPayloadForCurrentEdit,
  getCurrentAddressFromList,
  mergeAddressBaseList,
  type PostalAddressDraft,
} from "../../lib/employeeAddresses";
import {
  formatEmployeeDateForDisplay,
  parseEmployeeDateToISO,
} from "./employeeDateUtils";

/**
 * Employee Edit Form
 */
export function EmployeeEdit() {
  const { i18n } = useLingui();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const activeRouteOwner = useRef<object | null>(null);
  const [loading, setLoading] = useState(false);
  // Display values for date inputs
  const [birthDateDisplay, setBirthDateDisplay] = useState("");
  const [birthDateDirty, setBirthDateDirty] = useState(false);
  // Date validation errors
  const [birthDateError, setBirthDateError] = useState<string | null>(null);
  const [fetchLoading, setFetchLoading] = useState(id !== undefined);
  const [loadError, setLoadError] = useState<string | null>(
    id === undefined ? i18n._(msg`Employee ID is missing.`) : null
  );
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [addressDraft, setAddressDraft] = useState<PostalAddressDraft>(
    emptyPostalAddressDraft
  );
  const [addressRowsSnapshot, setAddressRowsSnapshot] = useState<
    EmployeeAddress[]
  >([]);
  const [formData, setFormData] = useState<Omit<EmployeeFormData, "status">>({
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    date_of_birth: "",
  });

  useLayoutEffect(() => {
    const routeOwner = {};
    activeRouteOwner.current = routeOwner;
    return () => {
      if (activeRouteOwner.current === routeOwner) {
        activeRouteOwner.current = null;
      }
    };
  }, [id]);

  useEffect(() => {
    if (!id) {
      return;
    }

    let active = true;
    async function loadEmployee() {
      setFetchLoading(true);
      setLoading(false);
      setLoadError(null);
      setSubmitError(null);
      setBirthDateError(null);
      try {
        const employee: Employee = await fetchEmployee(id!);
        if (!active) {
          return;
        }

        setLoadError(null);
        setFormData({
          first_name: employee.first_name || "",
          last_name: employee.last_name || "",
          email: employee.email,
          phone: employee.phone || "",
          date_of_birth: employee.date_of_birth || "",
        });
        const addressRows = mergeAddressBaseList(
          employee.addresses,
          employee.current_address
        );
        setAddressRowsSnapshot(addressRows);
        setAddressDraft(
          employeeAddressToDraft(
            employee.current_address ?? getCurrentAddressFromList(addressRows)
          )
        );

        setBirthDateDirty(false);
      } catch (err) {
        if (!active) {
          return;
        }

        console.error("Failed to load employee:", err);
        let errorMessage = "Failed to load employee";

        if (err instanceof Error) {
          errorMessage = err.message;
        } else if (
          typeof err === "object" &&
          err !== null &&
          "message" in err
        ) {
          errorMessage = String(err.message);
        }

        setLoadError(errorMessage);
      } finally {
        if (active) {
          setFetchLoading(false);
        }
      }
    }
    void loadEmployee();

    return () => {
      active = false;
    };
  }, [id]);

  const dateDisplayLocale = i18n.locale === "de" ? "de" : "en";
  const birthDateInputValue = birthDateDirty
    ? birthDateDisplay
    : formatEmployeeDateForDisplay(formData.date_of_birth, dateDisplayLocale);
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!id) {
      console.error("Cannot submit employee form: missing employee ID.");
      setSubmitError(i18n._(msg`Employee ID is missing. Cannot submit form.`));
      return;
    }

    let normalizedBirthDateIso = formData.date_of_birth;
    let normalizedBirthDateDisplay: string;
    if (birthDateDirty) {
      const birthDateResult = parseEmployeeDateToISO(
        birthDateDisplay,
        i18n.locale
      );
      if (!birthDateResult.valid) {
        const format = i18n.locale === "de" ? "TT.MM.JJJJ" : "MM/DD/YYYY";
        setBirthDateError(
          i18n._(msg`Invalid date. Please use format ${format}`)
        );
        return;
      }

      normalizedBirthDateIso = birthDateResult.iso;
      normalizedBirthDateDisplay = birthDateResult.formatted;
    } else {
      normalizedBirthDateDisplay = formatEmployeeDateForDisplay(
        formData.date_of_birth,
        dateDisplayLocale
      );
    }

    const employeeId = id;
    const routeOwner = activeRouteOwner.current;
    if (!routeOwner) {
      return;
    }

    try {
      setLoading(true);
      setSubmitError(null);
      setBirthDateDisplay(normalizedBirthDateDisplay);
      setBirthDateError(null);
      setBirthDateDirty(false);

      const updatePayload: EmployeeUpdateRequest = {
        ...formData,
        date_of_birth: normalizedBirthDateIso,
      };
      if (
        addressRowsSnapshot.length > 0 ||
        hasPostalAddressDraftValue(addressDraft)
      ) {
        updatePayload.addresses = buildAddressesPayloadForCurrentEdit(
          addressRowsSnapshot,
          addressDraft,
          { emptyCountryCodes: ["DE"] }
        );
      }
      await updateEmployee(employeeId, updatePayload);
      if (activeRouteOwner.current !== routeOwner) {
        return;
      }
      navigate(`/employees/${employeeId}`);
    } catch (err) {
      if (activeRouteOwner.current !== routeOwner) {
        return;
      }
      console.error("Failed to update employee:", err);
      let errorMessage = "Failed to update employee";

      if (err instanceof Error) {
        errorMessage = err.message;
      } else if (typeof err === "object" && err !== null && "message" in err) {
        errorMessage = String(err.message);
      }

      setSubmitError(errorMessage);
    } finally {
      if (activeRouteOwner.current === routeOwner) {
        setLoading(false);
      }
    }
  }

  function handleChange(
    field: keyof Omit<EmployeeFormData, "status">,
    value: string
  ) {
    setFormData((prev) => ({ ...prev, [field]: value }));
  }

  function handleAddressChange(field: keyof PostalAddressDraft, value: string) {
    setAddressDraft((prev) => ({ ...prev, [field]: value }));
  }

  if (loadError) {
    return (
      <div className="flex items-center justify-center py-16">
        <Alert className="max-w-md border-destructive/30 bg-destructive/10 p-6 text-center text-foreground">
          <AlertTitle className="text-destructive">
            <Trans>Error Loading Employee</Trans>
          </AlertTitle>
          <AlertDescription className="text-destructive mt-2">
            {loadError}
          </AlertDescription>
          <div className="mt-4">
            <LinkButton to="/employees" variant="destructive">
              <Trans>Back to Employees</Trans>
            </LinkButton>
          </div>
        </Alert>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <Button variant="ghost" onClick={() => navigate(`/employees/${id}`)}>
          <Trans>← Back to Employee</Trans>
        </Button>
      </div>

      <Card>
        <CardContent className="p-6">
          <PageTitle className="mb-6">
            <Trans>Edit Employee</Trans>
          </PageTitle>

          {fetchLoading ? (
            <FormSkeleton
              loadingLabel={i18n._(msg`Loading employee form`)}
              fields={10}
            />
          ) : (
            <form onSubmit={handleSubmit} className="space-y-8">
              {submitError && (
                <Alert
                  role="alert"
                  className="border-destructive/30 bg-destructive/10 text-foreground"
                >
                  <AlertTitle className="text-destructive">
                    <Trans>Error Updating Employee</Trans>
                  </AlertTitle>
                  <AlertDescription className="text-destructive">
                    {submitError}
                  </AlertDescription>
                </Alert>
              )}
              {/* Personal Information */}
              <Fieldset>
                <Legend>
                  <Trans>Personal Information</Trans>
                </Legend>
                <FieldGroup>
                  <div className="grid grid-cols-1 gap-8 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="first_name">
                        <Trans>First Name</Trans> *
                      </FieldLabel>
                      <Input
                        id="first_name"
                        type="text"
                        name="first_name"
                        required
                        value={formData.first_name}
                        onChange={(e) =>
                          handleChange("first_name", e.target.value)
                        }
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="last_name">
                        <Trans>Last Name</Trans> *
                      </FieldLabel>
                      <Input
                        id="last_name"
                        type="text"
                        name="last_name"
                        required
                        value={formData.last_name}
                        onChange={(e) =>
                          handleChange("last_name", e.target.value)
                        }
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="date_of_birth">
                        <Trans>Date of Birth</Trans> *
                      </FieldLabel>
                      <Input
                        id="date_of_birth"
                        type="text"
                        name="date_of_birth"
                        required
                        aria-invalid={birthDateError ? true : undefined}
                        aria-describedby={
                          birthDateError ? "date_of_birth-error" : undefined
                        }
                        placeholder={
                          i18n.locale === "de" ? "TT.MM.JJJJ" : "MM/DD/YYYY"
                        }
                        value={birthDateInputValue}
                        onChange={(e) => {
                          setBirthDateDisplay(e.target.value);
                          setBirthDateDirty(true);
                          setBirthDateError(null); // Clear error on change
                        }}
                        onBlur={(e) => {
                          const result = parseEmployeeDateToISO(
                            e.target.value,
                            i18n.locale
                          );
                          if (result.valid) {
                            setBirthDateDisplay(result.formatted);
                            handleChange("date_of_birth", result.iso);
                            setBirthDateDirty(false);
                            setBirthDateError(null);
                          } else if (e.target.value) {
                            const format =
                              i18n.locale === "de"
                                ? "TT.MM.JJJJ"
                                : "MM/DD/YYYY";
                            setBirthDateError(
                              i18n._(
                                msg`Invalid date. Please use format ${format}`
                              )
                            );
                          }
                        }}
                      />
                      {birthDateError && (
                        <FieldError id="date_of_birth-error">
                          {birthDateError}
                        </FieldError>
                      )}
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="email">
                        <Trans>Email</Trans> *
                      </FieldLabel>
                      <Input
                        id="email"
                        type="email"
                        name="email"
                        required
                        value={formData.email}
                        onChange={(e) => handleChange("email", e.target.value)}
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="phone">
                        <Trans>Phone</Trans>
                      </FieldLabel>
                      <Input
                        id="phone"
                        type="tel"
                        name="phone"
                        value={formData.phone ?? ""}
                        onChange={(e) => handleChange("phone", e.target.value)}
                      />
                    </Field>

                    <div className="sm:col-span-2">
                      <PageText className="text-foreground text-sm font-semibold">
                        <Trans>Current Address</Trans>
                      </PageText>
                    </div>

                    <EmployeeAddressFields
                      draft={addressDraft}
                      onChange={handleAddressChange}
                    />
                  </div>
                </FieldGroup>
              </Fieldset>

              <div className="flex justify-end gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigate(`/employees/${id}`)}
                >
                  <Trans>Cancel</Trans>
                </Button>
                <Button type="submit" disabled={loading}>
                  {loading ? (
                    <Trans>Saving...</Trans>
                  ) : (
                    <Trans>Save Changes</Trans>
                  )}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default EmployeeEdit;
