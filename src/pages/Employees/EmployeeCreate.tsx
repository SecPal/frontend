// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { msg } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useLingui } from "@lingui/react";
import type { EmployeeFormData, EmployeeStatus } from "@/types/api";
import { Button } from "@/ui/button";
import { Input } from "@/ui/input";
import { Select, SelectContent, SelectTrigger, SelectValue } from "@/ui/select";
import { createEmployee } from "../../services/employeeApi";
import { ApiError } from "../../services/ApiError";
import {
  Alert,
  AlertDescription,
  Card,
  CardContent,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  EmployeeFieldset as Fieldset,
  EmployeeLegend as Legend,
  EmployeePageText as PageText,
  EmployeePageTitle as PageTitle,
} from "@/ui";
import { EmployeeStatusSelectItems } from "./EmployeeStatusOptions";
import { useEmployeeStatusSelectItems } from "./useEmployeeStatusSelectItems";
import { EmployeeAddressFields } from "./EmployeeAddressFields";
import {
  buildCreateAddressPayload,
  emptyPostalAddressDraft,
} from "./employeeAddressDraft";
import type { PostalAddressDraft } from "../../lib/employeeAddresses";
import { parseEmployeeDateToISO } from "./employeeDateUtils";

type EmployeeFormField = keyof EmployeeFormData;
type EmployeeFormErrors = Partial<Record<EmployeeFormField, string>>;

const fieldOrder: EmployeeFormField[] = [
  "first_name",
  "last_name",
  "email",
  "date_of_birth",
  "status",
];

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/**
 * Employee Create Form
 */
export function EmployeeCreate() {
  const { i18n } = useLingui();
  const employeeStatusItems = useEmployeeStatusSelectItems();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  // Display values for date inputs
  const [birthDateDisplay, setBirthDateDisplay] = useState("");
  const [fieldErrors, setFieldErrors] = useState<EmployeeFormErrors>({});
  const [submitFeedback, setSubmitFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [addressDraft, setAddressDraft] = useState<PostalAddressDraft>(
    emptyPostalAddressDraft
  );
  const fieldRefs = useRef<
    Partial<Record<EmployeeFormField, HTMLElement | null>>
  >({});
  const [formData, setFormData] = useState<EmployeeFormData>({
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    date_of_birth: "",
    status: "pre_contract",
  });

  function getFieldErrorId(field: EmployeeFormField): string {
    return `${field}-error`;
  }

  function getAriaDescribedBy(field: EmployeeFormField): string | undefined {
    return fieldErrors[field] ? getFieldErrorId(field) : undefined;
  }

  function setFieldRef(field: EmployeeFormField, element: HTMLElement | null) {
    fieldRefs.current[field] = element;
  }

  function focusFirstInvalidField(errors: EmployeeFormErrors) {
    const firstInvalidField = fieldOrder.find((field) => errors[field]);
    if (!firstInvalidField) {
      return;
    }

    const invalidField = fieldRefs.current[firstInvalidField];
    invalidField?.focus();
    window.setTimeout(() => invalidField?.focus(), 0);
  }

  function clearFieldError(field: EmployeeFormField) {
    setFieldErrors((prev) => {
      if (!prev[field]) {
        return prev;
      }

      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function clearSubmitMessages() {
    if (submitFeedback) {
      setSubmitFeedback(null);
    }

    if (error) {
      setError(null);
    }
  }

  function parseApiValidationErrors(
    apiErrors: Record<string, string[]>
  ): EmployeeFormErrors {
    const nextErrors: EmployeeFormErrors = {};

    for (const field of fieldOrder) {
      const messages = apiErrors[field];
      if (messages && messages.length > 0) {
        nextErrors[field] = messages[0];
      }
    }

    return nextErrors;
  }

  function validateForm(): {
    errors: EmployeeFormErrors;
    normalizedData: EmployeeFormData;
    normalizedBirthDateDisplay: string;
  } {
    const errors: EmployeeFormErrors = {};
    const normalizedData: EmployeeFormData = {
      ...formData,
      first_name: formData.first_name.trim(),
      last_name: formData.last_name.trim(),
      email: formData.email.trim(),
      phone: formData.phone?.trim() ?? "",
    };
    const addressPayload = buildCreateAddressPayload(addressDraft);
    if (addressPayload) {
      normalizedData.addresses = addressPayload;
    } else {
      delete normalizedData.addresses;
    }
    let normalizedBirthDateDisplay = birthDateDisplay.trim();

    if (!normalizedData.first_name) {
      errors.first_name = i18n._(msg`First name is required`);
    }

    if (!normalizedData.last_name) {
      errors.last_name = i18n._(msg`Last name is required`);
    }

    if (!normalizedData.email) {
      errors.email = i18n._(msg`Email address is required`);
    } else if (!emailPattern.test(normalizedData.email)) {
      errors.email = i18n._(msg`Please enter a valid email address`);
    }

    if (!normalizedBirthDateDisplay) {
      errors.date_of_birth = i18n._(msg`Date of birth is required`);
    } else {
      const birthDate = parseEmployeeDateToISO(
        normalizedBirthDateDisplay,
        i18n.locale,
        { allowIsoInput: true }
      );
      if (!birthDate.valid) {
        errors.date_of_birth =
          i18n.locale === "de"
            ? "Ungültiges Datum. Bitte verwenden Sie das Format TT.MM.JJJJ"
            : "Invalid date. Please use format MM/DD/YYYY";
      } else {
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const parsedBirthDate = new Date(`${birthDate.iso}T00:00:00`);
        if (parsedBirthDate >= today) {
          errors.date_of_birth = i18n._(msg`Date of birth must be in the past`);
        } else {
          normalizedData.date_of_birth = birthDate.iso;
          normalizedBirthDateDisplay = birthDate.formatted;
        }
      }
    }

    if (!normalizedData.status) {
      errors.status = i18n._(msg`Status is required`);
    }

    return {
      errors,
      normalizedData,
      normalizedBirthDateDisplay,
    };
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    clearSubmitMessages();

    const {
      errors: validationErrors,
      normalizedData,
      normalizedBirthDateDisplay,
    } = validateForm();

    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      setSubmitFeedback(
        i18n._(msg`Please correct the highlighted fields before submitting.`)
      );
      focusFirstInvalidField(validationErrors);
      return;
    }

    try {
      setLoading(true);
      setFieldErrors({});
      setBirthDateDisplay(normalizedBirthDateDisplay);
      setFormData(normalizedData);
      const employee = await createEmployee(normalizedData);
      navigate(`/employees/${employee.id}`);
    } catch (err) {
      console.error("Failed to create employee:", err);
      let errorMessage = "Failed to create employee";

      if (err instanceof ApiError && err.isValidationError() && err.errors) {
        const apiFieldErrors = parseApiValidationErrors(err.errors);
        if (Object.keys(apiFieldErrors).length > 0) {
          setFieldErrors(apiFieldErrors);
          setSubmitFeedback(
            i18n._(
              msg`We couldn't submit the form yet. Please review the highlighted fields.`
            )
          );
          focusFirstInvalidField(apiFieldErrors);
          return;
        }
        errorMessage = err.message;
      } else if (err instanceof Error) {
        errorMessage = err.message;
      } else if (typeof err === "object" && err !== null && "message" in err) {
        errorMessage = String(err.message);
      }

      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  }

  function handleChange(field: keyof EmployeeFormData, value: string) {
    setFormData((prev) => ({ ...prev, [field]: value }));
    clearFieldError(field);
    clearSubmitMessages();
  }

  function handleStatusChange(status: EmployeeStatus) {
    setFormData((prev) => ({
      ...prev,
      status,
    }));
    clearFieldError("status");
    clearSubmitMessages();
  }

  function handleAddressChange(field: keyof PostalAddressDraft, value: string) {
    setAddressDraft((prev) => ({ ...prev, [field]: value }));
    clearSubmitMessages();
  }

  return (
    <div>
      <div className="mb-6">
        <Button variant="ghost" onClick={() => navigate("/employees")}>
          <Trans>← Back to Employees</Trans>
        </Button>
      </div>

      <Card>
        <CardContent className="p-6">
          <PageTitle className="mb-6">
            <Trans>Create New Employee</Trans>
          </PageTitle>

          <form onSubmit={handleSubmit} className="space-y-8" noValidate>
            {submitFeedback && (
              <Alert
                className="border-destructive/30 bg-destructive/10 text-destructive"
                aria-live="assertive"
              >
                <AlertDescription className="text-destructive">
                  {submitFeedback}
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
                      ref={(element) => setFieldRef("first_name", element)}
                      type="text"
                      name="first_name"
                      required
                      aria-invalid={fieldErrors.first_name ? true : undefined}
                      aria-describedby={getAriaDescribedBy("first_name")}
                      data-invalid={fieldErrors.first_name ? true : undefined}
                      value={formData.first_name}
                      onChange={(e) =>
                        handleChange("first_name", e.target.value)
                      }
                    />
                    {fieldErrors.first_name && (
                      <FieldError id={getFieldErrorId("first_name")}>
                        {fieldErrors.first_name}
                      </FieldError>
                    )}
                  </Field>

                  <Field>
                    <FieldLabel htmlFor="last_name">
                      <Trans>Last Name</Trans> *
                    </FieldLabel>
                    <Input
                      id="last_name"
                      ref={(element) => setFieldRef("last_name", element)}
                      type="text"
                      name="last_name"
                      required
                      aria-invalid={fieldErrors.last_name ? true : undefined}
                      aria-describedby={getAriaDescribedBy("last_name")}
                      data-invalid={fieldErrors.last_name ? true : undefined}
                      value={formData.last_name}
                      onChange={(e) =>
                        handleChange("last_name", e.target.value)
                      }
                    />
                    {fieldErrors.last_name && (
                      <FieldError id={getFieldErrorId("last_name")}>
                        {fieldErrors.last_name}
                      </FieldError>
                    )}
                  </Field>

                  <Field>
                    <FieldLabel htmlFor="date_of_birth">
                      <Trans>Date of Birth</Trans> *
                    </FieldLabel>
                    <Input
                      id="date_of_birth"
                      ref={(element) => setFieldRef("date_of_birth", element)}
                      type="text"
                      name="date_of_birth"
                      required
                      aria-invalid={
                        fieldErrors.date_of_birth ? true : undefined
                      }
                      aria-describedby={getAriaDescribedBy("date_of_birth")}
                      data-invalid={
                        fieldErrors.date_of_birth ? true : undefined
                      }
                      placeholder={
                        i18n.locale === "de" ? "TT.MM.JJJJ" : "MM/DD/YYYY"
                      }
                      value={birthDateDisplay}
                      onChange={(e) => {
                        setBirthDateDisplay(e.target.value);
                        clearFieldError("date_of_birth");
                        clearSubmitMessages();
                      }}
                      onBlur={(e) => {
                        const result = parseEmployeeDateToISO(
                          e.target.value,
                          i18n.locale,
                          { allowIsoInput: true }
                        );
                        if (result.valid) {
                          setBirthDateDisplay(result.formatted);
                          handleChange("date_of_birth", result.iso);
                        } else if (e.target.value) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            date_of_birth:
                              i18n.locale === "de"
                                ? "Ungültiges Datum. Bitte verwenden Sie das Format TT.MM.JJJJ"
                                : "Invalid date. Please use format MM/DD/YYYY",
                          }));
                        }
                      }}
                    />
                    {fieldErrors.date_of_birth && (
                      <FieldError id={getFieldErrorId("date_of_birth")}>
                        {fieldErrors.date_of_birth}
                      </FieldError>
                    )}
                  </Field>

                  <Field>
                    <FieldLabel htmlFor="email">
                      <Trans>Email</Trans> *
                    </FieldLabel>
                    <Input
                      id="email"
                      ref={(element) => setFieldRef("email", element)}
                      type="email"
                      name="email"
                      required
                      aria-invalid={fieldErrors.email ? true : undefined}
                      aria-describedby={getAriaDescribedBy("email")}
                      data-invalid={fieldErrors.email ? true : undefined}
                      value={formData.email}
                      onChange={(e) => handleChange("email", e.target.value)}
                    />
                    {fieldErrors.email && (
                      <FieldError id={getFieldErrorId("email")}>
                        {fieldErrors.email}
                      </FieldError>
                    )}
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

            <Fieldset>
              <Legend>
                <Trans>Personnel status</Trans>
              </Legend>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="status">
                    <Trans>Status</Trans> *
                  </FieldLabel>
                  <Select
                    items={employeeStatusItems}
                    value={formData.status}
                    onValueChange={(value) =>
                      handleStatusChange(value as EmployeeStatus)
                    }
                  >
                    <SelectTrigger
                      id="status"
                      ref={(element) => setFieldRef("status", element)}
                      aria-invalid={fieldErrors.status ? true : undefined}
                      aria-describedby={getAriaDescribedBy("status")}
                      data-invalid={fieldErrors.status ? true : undefined}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <EmployeeStatusSelectItems />
                    </SelectContent>
                  </Select>
                  {fieldErrors.status && (
                    <FieldError id={getFieldErrorId("status")}>
                      {fieldErrors.status}
                    </FieldError>
                  )}
                </Field>
              </FieldGroup>
            </Fieldset>

            {error && (
              <Alert
                className="border-destructive/30 bg-destructive/10 text-destructive"
                aria-live="assertive"
              >
                <AlertDescription className="text-destructive">
                  {error}
                </AlertDescription>
              </Alert>
            )}

            <div className="flex justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => navigate("/employees")}
              >
                <Trans>Cancel</Trans>
              </Button>
              <Button type="submit" disabled={loading}>
                {loading ? (
                  <Trans>Creating...</Trans>
                ) : (
                  <Trans>Create Employee</Trans>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default EmployeeCreate;
