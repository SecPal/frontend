// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// OpenAPI component and operation types from SecPal/contracts@71e3e012d72d62fa30db6659749e1c7623e22d3b.

export interface components {
  schemas: {
    Error: {
      message: string;
      code: string;
      details?: {
        [key: string]: unknown;
      };
    };
    ValidationProblem: {
      message: string;
      errors: {
        [key: string]: string[];
      };
    };
    ApiTimestamp: string;
    NullableApiTimestamp: components["schemas"]["ApiTimestamp"] | null;
    PaginationMeta: {
      current_page: number;
      per_page: number;
      last_page?: number;
      total: number;
      from?: number | null;
      to?: number | null;
    };
    PaginationLinks: {
      first?: string | null;
      last?: string | null;
      prev?: string | null;
      next?: string | null;
    };
    EmployeeUserSummary: {
      id: string;
      name: string;
      email: string;
    };
    QualificationCategory:
      | "bewachv_34a"
      | "first_aid"
      | "fire_safety"
      | "safety_officer"
      | "specialized"
      | "education"
      | "custom";
    QualificationResource: {
      id: string;
      tenant_id: number | null;
      name: string;
      description?: string | null;
      category: components["schemas"]["QualificationCategory"];
      requires_renewal: boolean;
      renewal_period_months: number | null;
      is_mandatory: boolean;
      is_system_qualification: boolean;
      sort_order: number;
      created_at: components["schemas"]["ApiTimestamp"];
      updated_at: components["schemas"]["ApiTimestamp"];
    };
    EmployeeQualificationStatus: "valid" | "expiring_soon" | "expired";
    EmployeeQualificationResource: {
      id: string;
      employee_id: string;
      qualification_id: string;
      obtained_date: string;
      expiry_date?: string | null;
      certificate_number?: string | null;
      issuing_authority?: string | null;
      notes?: string | null;
      status: components["schemas"]["EmployeeQualificationStatus"];
      created_at: components["schemas"]["ApiTimestamp"];
      updated_at: components["schemas"]["ApiTimestamp"];
      qualification?: components["schemas"]["QualificationResource"];
      employee?: components["schemas"]["Employee"];
    };
    SimpleMessageResponse: {
      message: string;
    };
    EmployeeAddress: {
      id: string;
      street?: string | null;
      house_number?: string | null;
      postal_code?: string | null;
      city?: string | null;
      supplement?: string | null;
      country?: string | null;
      resided_from?: string | null;
      resided_until?: string | null;
    };
    EmployeeAddressInput: {
      street?: string | null;
      house_number?: string | null;
      postal_code?: string | null;
      city?: string | null;
      supplement?: string | null;
      country?: string | null;
      resided_from?: string | null;
      resided_until?: string | null;
    };
    EmployeeEmergencyContactEntry: {
      name: string;
      relationship?: string | null;
      phone: string;
      email?: string | null;
      notes?: string | null;
    };
    EmployeeStatus:
      "applicant" | "pre_contract" | "active" | "on_leave" | "terminated";
    EmployeeCreateRequest: {
      first_name: string;
      last_name: string;
      date_of_birth: string;
      email: string;
      phone?: string | null;
      bwr_id?: string | null;
      gender?: "male" | "female" | "diverse" | null;
      birth_name?: string | null;
      previous_names?: string[] | null;
      birth_city?: string | null;
      birth_country?: string | null;
      nationalities?: string[] | null;
      addresses?: components["schemas"]["EmployeeAddressInput"][] | null;
      emergency_contacts?:
        components["schemas"]["EmployeeEmergencyContactEntry"][] | null;
      intended_activities?: string[] | null;
      id_document_type?: "passport" | "id_card" | "residence_permit" | null;
      id_document_number?: string | null;
      id_document_expiry?: string | null;
      tax_id?: string | null;
      social_security_number?: string | null;
      status: components["schemas"]["EmployeeStatus"];
      health_insurance_type?: "public" | "private" | "foreign" | null;
      health_insurance_provider?: string | null;
      health_insurance_number?: string | null;
      sachkunde_type?: string | null;
      sachkunde_certificate?: string | null;
      sachkunde_ihk_number?: string | null;
      sachkunde_exam_date?: string | null;
      sachkunde_issued_date?: string | null;
      work_permit_type?:
        | "none"
        | "temporary"
        | "permanent"
        | "blue_card"
        | "seasonal"
        | "student"
        | null;
      work_permit_number?: string | null;
      work_permit_expiry?: string | null;
      residence_permit_type?: "unlimited" | "limited" | "none" | null;
      residence_permit_number?: string | null;
      residence_permit_expiry?: string | null;
      criminal_record_status?: "valid" | "expired" | "pending" | null;
      criminal_record_check_date?: string | null;
    };
    EmployeeUpdateRequest: {
      employee_number?: string | null;
      first_name?: string | null;
      last_name?: string | null;
      email?: string | null;
      phone?: string | null;
      date_of_birth?: string | null;
      gender?: "male" | "female" | "diverse" | null;
      birth_name?: string | null;
      previous_names?: string[] | null;
      birth_city?: string | null;
      birth_country?: string | null;
      nationalities?: string[] | null;
      addresses?: components["schemas"]["EmployeeAddressInput"][] | null;
      emergency_contacts?:
        components["schemas"]["EmployeeEmergencyContactEntry"][] | null;
      intended_activities?: string[] | null;
      id_document_type?: "passport" | "id_card" | "residence_permit" | null;
      id_document_number?: string | null;
      id_document_expiry?: string | null;
      tax_id?: string | null;
      social_security_number?: string | null;
      status?: components["schemas"]["EmployeeStatus"];
      health_insurance_type?: "public" | "private" | "foreign" | null;
      health_insurance_provider?: string | null;
      health_insurance_number?: string | null;
      sachkunde_type?: string | null;
      sachkunde_certificate?: string | null;
      sachkunde_ihk_number?: string | null;
      sachkunde_exam_date?: string | null;
      sachkunde_issued_date?: string | null;
      work_permit_type?:
        | "none"
        | "temporary"
        | "permanent"
        | "blue_card"
        | "seasonal"
        | "student"
        | null;
      work_permit_number?: string | null;
      work_permit_expiry?: string | null;
      residence_permit_type?: "unlimited" | "limited" | "none" | null;
      residence_permit_number?: string | null;
      residence_permit_expiry?: string | null;
      criminal_record_status?: "valid" | "expired" | "pending" | null;
      criminal_record_check_date?: string | null;
    };
    EmployeeResponse: {
      data: components["schemas"]["Employee"];
    };
    EmployeeCollectionResponse: {
      data: components["schemas"]["Employee"][];
      links: components["schemas"]["PaginationLinks"];
      meta: components["schemas"]["PaginationMeta"];
    };
    EmployeeComplianceAlertStatus: "warning" | "critical" | "expired";
    EmployeeComplianceAlertDocument: {
      type:
        | "work_permit"
        | "residence_permit"
        | "id_document"
        | "firearms_license"
        | "first_aid_certificate"
        | "fire_safety_certificate"
        | "evacuation_certificate"
        | "additional_certification";
      label: string;
      expiry: string;
      status: components["schemas"]["EmployeeComplianceAlertStatus"];
      days_until_expiry: number;
    };
    Employee: {
      id: string;
      tenant_id: string;
      employee_number: string;
      first_name: string;
      last_name: string;
      full_name: string;
      date_of_birth: string | null;
      email: string;
      phone: string | null;
      bwr_id: string | null;
      bwr_status:
        | "not_registered"
        | "pending"
        | "active"
        | "suspended"
        | "revoked"
        | null;
      bwr_registered_at: components["schemas"]["NullableApiTimestamp"];
      readonly bwr_submission_date: string | null;
      gender: "male" | "female" | "diverse" | null;
      birth_name: string | null;
      previous_names: string[] | null;
      birth_city: string | null;
      birth_country: string | null;
      nationalities: string[] | null;
      addresses?: components["schemas"]["EmployeeAddress"][];
      current_address?: components["schemas"]["EmployeeAddress"] | null;
      structured_address: string | null;
      emergency_contacts:
        components["schemas"]["EmployeeEmergencyContactEntry"][] | null;
      intended_activities: string[] | null;
      id_document_type: "passport" | "id_card" | "residence_permit" | null;
      id_document_number?: string | null;
      id_document_expiry: string | null;
      tax_id?: string | null;
      social_security_number?: string | null;
      status: components["schemas"]["EmployeeStatus"];
      health_insurance_type: "public" | "private" | "foreign" | null;
      health_insurance_provider: string | null;
      health_insurance_number?: string | null;
      sachkunde_type: string | null;
      sachkunde_certificate: string | null;
      sachkunde_ihk_number?: string | null;
      sachkunde_exam_date: string | null;
      sachkunde_issued_date: string | null;
      work_permit_type:
        | "none"
        | "temporary"
        | "permanent"
        | "blue_card"
        | "seasonal"
        | "student"
        | null;
      work_permit_number?: string | null;
      work_permit_expiry: string | null;
      work_permit_issued_by: string | null;
      firearms_license_number?: string | null;
      firearms_license_expiry: string | null;
      firearms_license_issued_by: string | null;
      first_aid_cert_number?: string | null;
      first_aid_cert_date: string | null;
      first_aid_cert_expiry: string | null;
      fire_safety_cert_date: string | null;
      fire_safety_cert_expiry: string | null;
      evacuation_cert_date: string | null;
      evacuation_cert_expiry: string | null;
      additional_certifications: components["schemas"]["EmployeeAdditionalCertification"][];
      residence_permit_type: "unlimited" | "limited" | "none" | null;
      residence_permit_number?: string | null;
      residence_permit_expiry: string | null;
      requires_work_permit: boolean;
      has_valid_work_authorization: boolean;
      expiring_documents: components["schemas"]["EmployeeComplianceAlertDocument"][];
      criminal_record_status: "valid" | "expired" | "pending" | null;
      criminal_record_check_date: string | null;
      user_id: string | null;
      user_account_active: boolean;
      user_account_activated_at: components["schemas"]["NullableApiTimestamp"];
      user_account_deactivated_at: components["schemas"]["NullableApiTimestamp"];
      onboarding_completed: boolean;
      onboarding_steps: Record<string, never> | null;
      onboarding_started_at: components["schemas"]["NullableApiTimestamp"];
      onboarding_completed_at: components["schemas"]["NullableApiTimestamp"];
      onboarding_workflow: components["schemas"]["OnboardingWorkflow"];
      user?: components["schemas"]["EmployeeUserSummary"] | null;
      qualifications?: components["schemas"]["EmployeeQualificationResource"][];
      created_at: components["schemas"]["ApiTimestamp"];
      updated_at: components["schemas"]["ApiTimestamp"];
      deleted_at: components["schemas"]["NullableApiTimestamp"];
    };
    EmployeeAdditionalCertification: {
      name: string;
      number?: string | null;
      issued_date?: string | null;
      expiry_date?: string | null;
      issuer?: string | null;
    };
    OnboardingWorkflowStatus:
      | "invited"
      | "account_initialized"
      | "in_progress"
      | "submitted_for_review"
      | "changes_requested"
      | "contract_confirmed"
      | "ready_for_activation"
      | "active";
    OnboardingWorkflow: {
      status: components["schemas"]["OnboardingWorkflowStatus"] | null;
    };
    TenantResourceId: string;
    EmploymentPeriodCreateRequest: {
      valid_from: string;
      valid_until: string | null;
      initial_terms: components["schemas"]["InitialEmploymentTerms"];
      establishment_id: components["schemas"]["TenantResourceId"];
    };
    EmploymentContractType: "full_time" | "part_time" | "minijob" | "freelance";
    InitialEmploymentTerms: {
      evidence_id: components["schemas"]["TenantResourceId"];
      contract_type: components["schemas"]["EmploymentContractType"];
      position?: string | null;
      weekly_hours?: number | null;
      monthly_hours?: number | null;
    };
    EmploymentPeriod: {
      id: components["schemas"]["TenantResourceId"];
      employee_id: components["schemas"]["TenantResourceId"];
      valid_from: components["schemas"]["ApiTimestamp"];
      valid_until: components["schemas"]["NullableApiTimestamp"];
    };
    EmploymentTermsVersion: {
      id: components["schemas"]["TenantResourceId"];
      employment_period_id: components["schemas"]["TenantResourceId"];
      effective_from: components["schemas"]["ApiTimestamp"];
      recorded_at: components["schemas"]["ApiTimestamp"];
      evidence_id: string | null;
      contract_type: components["schemas"]["EmploymentContractType"];
      position?: string | null;
      weekly_hours?: number | null;
      monthly_hours?: number | null;
    };
    Establishment: {
      id: components["schemas"]["TenantResourceId"];
      name: string;
      code: string | null;
      address: components["schemas"]["Address"];
      closed_at: components["schemas"]["NullableApiTimestamp"];
    };
    HistoricalEstablishment: {
      id: components["schemas"]["TenantResourceId"];
      name: string;
      code: string | null;
      address: components["schemas"]["Address"];
    };
    EmployeeEstablishmentAssignmentCreateRequest: {
      establishment_id: components["schemas"]["TenantResourceId"];
      replaces_assignment_id?: components["schemas"]["TenantResourceId"];
      valid_from: string;
      valid_until: string | null;
    };
    EmployeeEstablishmentAssignment: {
      id: components["schemas"]["TenantResourceId"];
      employee_id: components["schemas"]["TenantResourceId"];
      establishment: components["schemas"]["HistoricalEstablishment"];
      valid_from: components["schemas"]["ApiTimestamp"];
      valid_until: components["schemas"]["NullableApiTimestamp"];
    };
    PersonnelEvidence: {
      id: components["schemas"]["TenantResourceId"];
      classification: components["schemas"]["PersonnelDocumentClassification"];
      title: string | null;
      file_name: string | null;
    };
    PersonnelDocumentClassification:
      | "agreement"
      | "qualification"
      | "identity"
      | "work_authorization"
      | "termination"
      | "dispute"
      | "banking"
      | "tax"
      | "health"
      | "criminal_records"
      | "onboarding";
    PersonnelConflict: {
      message:
        | "The requested interval conflicts with existing effective history."
        | "Employment terms are unavailable at the requested instant."
        | "The requested removal is unavailable.";
      code: "TEMPORAL_CONFLICT" | "TERMS_NOT_APPLICABLE" | "RETENTION_CONFLICT";
    };
    Address: {
      street: string;
      house_number?: string | null;
      city: string;
      postal_code: string;
      country: string;
      latitude?: number | null;
      longitude?: number | null;
    };
    Contact: {
      name: string;
      email?: string | null;
      phone?: string | null;
      position?: string | null;
    };
    Customer: {
      id: string;
      customer_number: string;
      vat_id?: string | null;
      name: string;
      billing_address: components["schemas"]["Address"];
      is_active: boolean;
      sites_count?: components["schemas"]["NonNegativeRelationshipCount"];
      sites?: components["schemas"]["CustomerSitesRelationship"];
      customer_establishments?: components["schemas"]["CustomerEstablishmentRelationship"];
      created_at: components["schemas"]["ApiTimestamp"];
      updated_at: components["schemas"]["ApiTimestamp"];
      deleted_at?: components["schemas"]["NullableApiTimestamp"];
    };
    NonNegativeRelationshipCount: number;
    CustomerSitesRelationship: components["schemas"]["Site"][];
    CustomerEstablishmentRelationship: components["schemas"]["CustomerEstablishment"][];
    CustomerEstablishment: {
      id: string;
      customer_id: string;
      establishment_id: string;
      contact_name?: string | null;
      phone?: string | null;
      email?: string | null;
      comments?: string | null;
      created_at: components["schemas"]["ApiTimestamp"];
      updated_at: components["schemas"]["ApiTimestamp"];
    };
    CustomerEstablishmentCreateRequest: {
      customer_id: string;
      establishment_id: string;
      contact_name?: string | null;
      phone?: string | null;
      email?: string | null;
      comments?: string | null;
    };
    CustomerEstablishmentUpdateRequest: {
      contact_name?: string | null;
      phone?: string | null;
      email?: string | null;
      comments?: string | null;
    };
    CustomerTransactionalEditEstablishmentRequest: components["schemas"]["CustomerEstablishmentCreateRequest"];
    CustomerCreateRequest: {
      customer_number?: string | null;
      vat_id?: string | null;
      name: string;
      billing_address: components["schemas"]["Address"];
      is_active: boolean | null;
    };
    CustomerUpdateRequest: {
      vat_id?: string | null;
      name?: string;
      billing_address?: components["schemas"]["Address"];
      is_active?: boolean;
    };
    CustomerTransactionalEditCustomerRequest: {
      billing_address?: components["schemas"]["Address"];
    } & components["schemas"]["CustomerUpdateRequest"];
    StrongEntityTag: string;
    CustomerTransactionalEditRequest: {
      customer: components["schemas"]["CustomerTransactionalEditCustomerRequest"];
      customer_establishments: components["schemas"]["CustomerTransactionalEditEstablishmentRequest"][];
    };
    CustomerTransactionalEditRequiredRelationships: {
      customer_establishments: components["schemas"]["CustomerEstablishmentRelationship"];
      sites?: never;
      sites_count?: never;
    };
    CustomerTransactionalEditResult: components["schemas"]["Customer"] &
      components["schemas"]["CustomerTransactionalEditRequiredRelationships"];
    CustomerTransactionalEditResponse: {
      data: components["schemas"]["CustomerTransactionalEditResult"];
    };
    Site: {
      id: string;
      customer_id: string;
      establishment_id: string;
      site_number: string;
      name: string;
      type: "permanent" | "temporary";
      address: components["schemas"]["Address"];
      contact?: components["schemas"]["Contact"] | null;
      access_instructions?: string | null;
      notes?: string | null;
      metadata?: {
        [key: string]: unknown;
      } | null;
      is_active: boolean;
      valid_from?: string | null;
      valid_until?: string | null;
      customer?: components["schemas"]["SiteCustomerRelationship"];
      cost_centers_count?: components["schemas"]["NonNegativeRelationshipCount"];
      is_expired: boolean;
      full_address: string;
      created_at: components["schemas"]["ApiTimestamp"];
      updated_at: components["schemas"]["ApiTimestamp"];
      deleted_at?: components["schemas"]["NullableApiTimestamp"];
    };
    SiteCustomerRelationship: components["schemas"]["Customer"];
    SiteCreateRequest: {
      name: string;
      site_number?: string | null;
      customer_id: string;
      establishment_id: string;
      type: "permanent" | "temporary";
      address: components["schemas"]["Address"];
      contact?: components["schemas"]["Contact"] | null;
      access_instructions?: string | null;
      notes?: string | null;
      metadata?: {
        [key: string]: unknown;
      } | null;
      is_active: boolean | null;
      valid_from?: string | null;
      valid_until?: string | null;
    };
    SiteUpdateRequest: {
      name?: string;
      site_number?: string;
      customer_id?: string;
      establishment_id?: string;
      type?: "permanent" | "temporary";
      address?: components["schemas"]["Address"];
      contact?: components["schemas"]["Contact"] | null;
      access_instructions?: string | null;
      notes?: string | null;
      metadata?: {
        [key: string]: unknown;
      } | null;
      is_active?: boolean;
      valid_from?: string | null;
      valid_until?: string | null;
    };
  };
  responses: {
    PersonnelEvidenceUnavailable: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["SimpleMessageResponse"];
      };
    };
    PersonnelTemporalConflict: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["PersonnelConflict"];
      };
    };
    Unauthorized: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["Error"];
      };
    };
    Forbidden: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["Error"];
      };
    };
    NotFound: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["Error"];
      };
    };
    ValidationError: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["ValidationProblem"];
      };
    };
    TooManyRequests: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["Error"];
      };
    };
    InternalServerError: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["Error"];
      };
    };
  };
  parameters: {
    PersonnelEmployee: components["schemas"]["TenantResourceId"];
    PersonnelEffectiveAt: string;
    EmployeePage: number;
    EmployeePerPage: number;
    EmployeeStatusFilter: components["schemas"]["EmployeeStatus"];
    EmployeeSearchFilter: string;
    EmployeeEstablishmentFilter: string;
  };
}

export interface operations {
  listEmployees: {
    parameters: {
      query?: {
        page?: components["parameters"]["EmployeePage"];
        per_page?: components["parameters"]["EmployeePerPage"];
        status?: components["parameters"]["EmployeeStatusFilter"];
        search?: components["parameters"]["EmployeeSearchFilter"];
        establishment_id?: components["parameters"]["EmployeeEstablishmentFilter"];
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EmployeeCollectionResponse"];
        };
      };
      401: components["responses"]["Unauthorized"];
      403: components["responses"]["Forbidden"];
      500: components["responses"]["InternalServerError"];
    };
  };
  listEstablishments: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Establishment"][];
        };
      };
      401: components["responses"]["Unauthorized"];
      403: components["responses"]["Forbidden"];
      500: components["responses"]["InternalServerError"];
    };
  };
  getEstablishment: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        establishment: components["schemas"]["TenantResourceId"];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Establishment"];
        };
      };
      401: components["responses"]["Unauthorized"];
      403: components["responses"]["Forbidden"];
      404: components["responses"]["NotFound"];
      500: components["responses"]["InternalServerError"];
    };
  };
  listEmploymentPeriods: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        employee: components["parameters"]["PersonnelEmployee"];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EmploymentPeriod"][];
        };
      };
      401: components["responses"]["Unauthorized"];
      403: components["responses"]["Forbidden"];
      404: components["responses"]["NotFound"];
      500: components["responses"]["InternalServerError"];
    };
  };
  createEmploymentPeriod: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        employee: components["parameters"]["PersonnelEmployee"];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["EmploymentPeriodCreateRequest"];
      };
    };
    responses: {
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EmploymentPeriod"];
        };
      };
      401: components["responses"]["Unauthorized"];
      403: components["responses"]["Forbidden"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["PersonnelTemporalConflict"];
      422: components["responses"]["ValidationError"];
      500: components["responses"]["InternalServerError"];
    };
  };
  getApplicableEmploymentTerms: {
    parameters: {
      query: {
        effective_at: components["parameters"]["PersonnelEffectiveAt"];
      };
      header?: never;
      path: {
        employee: components["parameters"]["PersonnelEmployee"];
        period: components["schemas"]["TenantResourceId"];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EmploymentTermsVersion"];
        };
      };
      401: components["responses"]["Unauthorized"];
      403: components["responses"]["Forbidden"];
      404: components["responses"]["NotFound"];
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PersonnelConflict"];
        };
      };
      422: components["responses"]["ValidationError"];
      500: components["responses"]["InternalServerError"];
    };
  };
  getEffectiveEstablishmentAssignment: {
    parameters: {
      query: {
        effective_at: components["parameters"]["PersonnelEffectiveAt"];
      };
      header?: never;
      path: {
        employee: components["parameters"]["PersonnelEmployee"];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EmployeeEstablishmentAssignment"];
        };
      };
      401: components["responses"]["Unauthorized"];
      403: components["responses"]["Forbidden"];
      404: components["responses"]["NotFound"];
      422: components["responses"]["ValidationError"];
      500: components["responses"]["InternalServerError"];
    };
  };
  createEmployeeEstablishmentAssignment: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        employee: components["parameters"]["PersonnelEmployee"];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["EmployeeEstablishmentAssignmentCreateRequest"];
      };
    };
    responses: {
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EmployeeEstablishmentAssignment"];
        };
      };
      401: components["responses"]["Unauthorized"];
      403: components["responses"]["Forbidden"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["PersonnelTemporalConflict"];
      422: components["responses"]["ValidationError"];
      500: components["responses"]["InternalServerError"];
    };
  };
  listPersonnelEvidence: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        employee: components["parameters"]["PersonnelEmployee"];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PersonnelEvidence"][];
        };
      };
      401: components["responses"]["Unauthorized"];
      403: components["responses"]["PersonnelEvidenceUnavailable"];
      429: components["responses"]["TooManyRequests"];
      500: components["responses"]["InternalServerError"];
    };
  };
  listSites: {
    parameters: {
      query?: {
        page?: number;
        per_page?: number;
        search?: string;
        customer_id?: string;
        establishment_id?: string;
        type?: "permanent" | "temporary";
        is_active?: boolean;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            data: components["schemas"]["Site"][];
            meta: components["schemas"]["PaginationMeta"];
          };
        };
      };
      401: components["responses"]["Unauthorized"];
      403: components["responses"]["Forbidden"];
      500: components["responses"]["InternalServerError"];
    };
  };
}
