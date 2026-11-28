#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 SecPal Contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
# Exact Frontend publisher stages; not an arbitrary registry-command interface.
set -euo pipefail
stage=${1:?publisher stage}
test "${GITHUB_REPOSITORY:?}" = SecPal/frontend
case "${GITHUB_EVENT_NAME:?}:$stage" in
  push:*|workflow_dispatch:qualify|workflow_dispatch:prepare) ;;
  workflow_dispatch:verify|workflow_dispatch:evidence|workflow_dispatch:retain-evidence|workflow_dispatch:accept)
    test "${PUBLISH_RETAINED:-false}" = true ;;
  *) exit 1 ;;
esac
test "${GITHUB_REF:?}" = refs/heads/main
test "${GITHUB_REF_PROTECTED:?}" = true
repo_root=$(git rev-parse --show-toplevel)
cd "$repo_root"
repository=ghcr.io/secpal/frontend
prepared="$repo_root/.context/publisher"
tools="${RUNNER_TEMP:?}/secpal-publisher-tools"
governance="$repo_root/.context/publisher-governance"
continuation="$governance/scripts/secpal-publisher-continuation.py"
vex_root="$repo_root/.context/reviewed-vex"
native_run="$GITHUB_RUN_ID"
native_attempt="$GITHUB_RUN_ATTEMPT"
artifact_source="$GITHUB_SHA"
source_root="$repo_root"
retained=false
require_writer_security() {
  local evidence=$1
  python3 scripts/container-publisher.py source-security --input "$evidence" --commit "$GITHUB_SHA"
  jq -e '.findings == []' "$evidence" >/dev/null
}
if [[ "$stage" == prepare && "$GITHUB_EVENT_NAME" == workflow_dispatch ]]; then
  [[ "${QUALIFIED_RUN:-}" =~ ^[1-9][0-9]{0,17}$ && "${QUALIFIED_ATTEMPT:-}" =~ ^[1-9][0-9]{0,5}$ ]]
  retained=true
  native_run="$QUALIFIED_RUN"
  native_attempt="$QUALIFIED_ATTEMPT"
  require_writer_security .context/writer-security/result.json
  python3 "$continuation" restore --root .context --run "$native_run" --attempt "$native_attempt"
  mkdir -p .context/repository-security "$prepared"
  cp .context/writer-security/result.json "$prepared/writer-source-security.json"
  cp .context/retained/publisher/source-security.json .context/repository-security/result.json
  artifact_source=$(jq -er .source_commit .context/retained/producer.json)
  [[ "$artifact_source" =~ ^[0-9a-f]{40}$ ]]
  if [[ "$artifact_source" != "$GITHUB_SHA" ]]; then
    source_root="$RUNNER_TEMP/secpal-original-source"
    git worktree add --detach "$source_root" "$artifact_source"
  fi
fi
auth_root=$(mktemp -d "$RUNNER_TEMP/secpal-frontend-registry.XXXXXX")
export DOCKER_CONFIG="$auth_root"
export REGISTRY_AUTH_FILE="$auth_root/config.json"
cleanup() {
  rm -f -- "$REGISTRY_AUTH_FILE"
  rmdir "$auth_root"
}
trap cleanup EXIT
login_registry() {
  printf '%s' "${GH_TOKEN:?}" | "$tools/oras" login ghcr.io --registry-config "$REGISTRY_AUTH_FILE" \
    --username "${GITHUB_ACTOR:?}" --password-stdin
  chmod 0600 "$REGISTRY_AUTH_FILE"
}
require_registry_binding() {
  local binding
  binding="sha256:$(sha256sum "$prepared/pre-registry.json" | cut -d ' ' -f 1)"
  if [[ ! "${PRE_REGISTRY_BINDING:-}" =~ ^sha256:[0-9a-f]{64}$ || "$binding" != "$PRE_REGISTRY_BINDING" ]]; then
    echo 'Exact unpublished qualification does not match the inputs. Registry access rejected.' >&2
    exit 1
  fi
}
case "$stage" in
  verify)
    printf '%s' "${GH_TOKEN:?}" | podman login ghcr.io --authfile "$REGISTRY_AUTH_FILE" \
      --username "${GITHUB_ACTOR:?}" --password-stdin
    chmod 0600 "$REGISTRY_AUTH_FILE" ;;
  retain-evidence|accept) require_registry_binding; login_registry ;;
esac
verify_attestation() {
  local digest=$1 output=$2
  gh attestation verify "oci://$repository@$digest" --bundle-from-oci \
    --repo SecPal/frontend --signer-workflow SecPal/frontend/.github/workflows/publish-container.yml \
    --signer-digest "$GITHUB_SHA" --source-ref refs/heads/main --source-digest "$GITHUB_SHA" \
    --deny-self-hosted-runners --format json > "$output"
  python3 "$governance/scripts/secpal-vulnerability-reevaluation.py" verify-attestation \
    --input "$output" --digest "$digest"
}
read_staged_subject() {
  local reference=$1 output="$RUNNER_TEMP/staged-manifest.json" error="$RUNNER_TEMP/staged-manifest-error"
  if "$tools/oras" manifest fetch --registry-config "$REGISTRY_AUTH_FILE" "$reference" > "$output" 2> "$error"; then
    if [[ "sha256:$(sha256sum "$output" | cut -d ' ' -f 1)" != "${reference##*@}" ]]; then
      echo 'Staged subject digest mismatch.' >&2
      exit 1
    fi
    return 0
  fi
  if [[ "$(cat "$error")" != "Error response from registry: failed to fetch the content of \"$reference\": $reference: not found" ]]; then
    echo 'Staged subject presence could not be authenticated.' >&2
    exit 1
  fi
  return 1
}
verify_staged_sbom() {
  local reference=$1 native=$2
  read_staged_subject "$reference" || return 1
  jq -e --arg spdx "sha256:$(sha256sum "$native/syft.spdx.json" | cut -d ' ' -f 1)" \
    --arg association "sha256:$(sha256sum "$native/association.json" | cut -d ' ' -f 1)" \
    --argjson spdx_size "$(wc -c < "$native/syft.spdx.json")" \
    --argjson association_size "$(wc -c < "$native/association.json")" '
      .schemaVersion == 2 and .mediaType == "application/vnd.oci.image.manifest.v1+json" and
      .artifactType == "application/vnd.secpal-syft.spdx.v1+json" and
      ([.layers[] | [.annotations["org.opencontainers.image.title"], .mediaType, .digest, .size]] | sort) ==
      [["association.json", "application/json", $association, $association_size],
       ["syft.spdx.json", "application/spdx+json", $spdx, $spdx_size]]
    ' "$RUNNER_TEMP/staged-manifest.json" >/dev/null
}
if [[ "$stage" == qualify || "$stage" == prepare ]]; then
  security_file=.context/repository-security/result.json
  python3 - "$governance/docs/schemas/secpal-trivy-repository-scan-v5.schema.json" "$security_file" <<'PY'
import json,sys
from jsonschema import Draft202012Validator, ValidationError
try:
    schema=json.load(open(sys.argv[1],encoding="utf-8"))
    Draft202012Validator(schema,format_checker=Draft202012Validator.FORMAT_CHECKER).validate(
        json.load(open(sys.argv[2],encoding="utf-8")))
except (ValidationError, json.JSONDecodeError, OSError):
    raise SystemExit("FAIL: malformed source-security evidence") from None
PY
  GITHUB_RUN_ID="$native_run" GITHUB_RUN_ATTEMPT="$native_attempt" python3 scripts/container-publisher.py prepare \
      --root "$source_root" --source-commit "$artifact_source" \
      --native .context/native --security "$security_file" --output "$prepared"
  if [[ "$source_root" != "$repo_root" ]]; then git worktree remove "$source_root"; fi
  if [[ "$stage" == qualify ]]; then
    accepted=true
    for arch in amd64 arm64; do
      if ! scripts/scan-container-artifact.sh "$arch" --unpublished; then accepted=false; fi
    done
    if [[ "$accepted" != true ]]; then exit 1; fi
    python3 scripts/container-publisher.py qualification --root "$repo_root" \
      --prepared "$prepared/prepared.json" --scan-root .context/scan --output "$prepared/pre-registry.json"
    exit 0
  fi
  if [[ "$retained" == true ]]; then
    cmp "$prepared/prepared.json" .context/retained/publisher/prepared.json
    cmp "$prepared/index.json" .context/retained/publisher/index.json
    for arch in amd64 arm64; do
      native=".context/native/frontend-native-$arch-$native_run-$native_attempt"
      cmp "$native/syft.spdx.json" ".context/retained/scan/$arch/sbom/syft.spdx.json"
      cmp "$native/association.json" ".context/retained/scan/$arch/sbom/association.json"
    done
    evidence_sha=$(python3 "$continuation" snapshot --root .context --vex-root "$vex_root" \
      --output "$prepared/risk-evidence.json")
    printf 'Canonical retained evidence SHA-256: %s\n' "$evidence_sha" >> "$GITHUB_STEP_SUMMARY"
    if [[ "${PUBLISH_RETAINED:-false}" != true ]]; then exit 0; fi
    python3 "$continuation" observe --evidence "$prepared/risk-evidence.json" --vex-root "$vex_root" \
      --output "$prepared/risk-admission.json"
    cp -a .context/retained/scan "$prepared/retained-scan"
    cp .context/retained/publisher/pre-registry.json "$prepared/pre-registry.json"
    cp .context/retained/publisher/pre-registry.bundle.json "$prepared/pre-registry.bundle.json"
    PRE_REGISTRY_BINDING="sha256:$(sha256sum "$prepared/pre-registry.json" | cut -d ' ' -f 1)"
  else
    python3 scripts/container-publisher.py qualification --root "$repo_root" \
      --prepared "$prepared/prepared.json" --scan-root .context/pre-registry/scan \
      --output "$prepared/pre-registry.json" --recheck
    require_registry_binding
    receipt=.context/pre-registry/publisher/pre-registry.json
    bundle=.context/pre-registry/publisher/pre-registry.bundle.json
    test -s "$bundle"
    cmp -- "$prepared/pre-registry.json" "$receipt"
    "$tools/gh" attestation verify "$receipt" --bundle "$bundle" \
      --repo SecPal/frontend --signer-workflow SecPal/frontend/.github/workflows/publish-container.yml \
      --signer-digest "$GITHUB_SHA" --source-ref refs/heads/main --source-digest "$GITHUB_SHA" \
      --deny-self-hosted-runners
  fi
  printf 'binding=%s\n' "$PRE_REGISTRY_BINDING" >> "$GITHUB_OUTPUT"
fi
case "$stage" in
  prepare)
    index_digest=$(jq -er .index_digest "$prepared/prepared.json")
    sboms='[]'
    staged_sboms=${STAGED_SBOM_DIGESTS:-}
    if [[ -n "$staged_sboms" ]]; then
      [[ "$retained" == true ]]
      jq -e 'keys == ["linux/amd64", "linux/arm64"] and all(.[]; test("^sha256:[0-9a-f]{64}$"))' \
        <<< "$staged_sboms" >/dev/null
      login_registry
    fi
    subjects=$(jq -c '[.index_digest]+[.records[].subject.manifest_digest]' "$prepared/prepared.json")
    for arch in amd64 arm64; do
      native="$repo_root/.context/native/frontend-native-$arch-$native_run-$native_attempt"
      manifest=$(jq -er .subject.manifest_digest "$native/record.json")
      layout="$RUNNER_TEMP/sbom-$arch"
      if [[ -n "$staged_sboms" ]]; then
        sbom_digest=$(jq -er --arg platform "linux/$arch" '.[$platform]' <<< "$staged_sboms")
        verify_staged_sbom "$repository@$sbom_digest" "$native"
        cp "$RUNNER_TEMP/staged-manifest.json" "$prepared/sbom-manifest-$arch.json"
      else
        (
          cd "$native"
          "$tools/oras" push --oci-layout --image-spec v1.1 --artifact-type application/vnd.secpal-syft.spdx.v1+json \
            --export-manifest "$prepared/sbom-manifest-$arch.json" "$layout:sbom" \
            syft.spdx.json:application/spdx+json association.json:application/json
        )
        sbom_digest="sha256:$(sha256sum "$prepared/sbom-manifest-$arch.json" | cut -d ' ' -f1)"
      fi
      spdx_digest=$(jq -er .spdx_digest "$native/association.json")
      sboms=$(jq -c --arg platform "linux/$arch" --arg digest "$manifest" --arg artifact "$repository@$sbom_digest" \
        --arg spdx "$spdx_digest" '.+[{platform:$platform,subject_digest:$digest,artifact:$artifact,spdx_sha256:$spdx,syft_version:"1.54.1"}]' <<< "$sboms")
      subjects=$(jq -c --arg value "$sbom_digest" '.+[$value]' <<< "$subjects")
      printf '%s_digest=%s\n%s_sbom=%s\n%s_sbom_digest=%s\n' "$arch" "$manifest" "$arch" "$repository@$sbom_digest" "$arch" "$sbom_digest" >> "$GITHUB_OUTPUT"
    done
    printf '%s\n' "$sboms" > "$prepared/sboms.json"
    if [[ -z "$staged_sboms" ]]; then login_registry; fi
    for arch in amd64 arm64; do
      native="$repo_root/.context/native/frontend-native-$arch-$native_run-$native_attempt"
      manifest=$(jq -er --arg arch "linux/$arch" '.records[]|select(.subject.platform==$arch)|.subject.manifest_digest' "$prepared/prepared.json")
      sbom=$(jq -er --arg arch "linux/$arch" '.[]|select(.platform==$arch)|.artifact' "$prepared/sboms.json")
      if [[ "$retained" != true ]] || ! read_staged_subject "$repository@$manifest"; then
        "$tools/oras" cp --to-registry-config "$REGISTRY_AUTH_FILE" --from-oci-layout \
          "$native/image@$manifest" "$repository@$manifest"
      fi
      if [[ -z "$staged_sboms" ]] && { [[ "$retained" != true ]] || ! read_staged_subject "$sbom"; }; then
        "$tools/oras" cp --to-registry-config "$REGISTRY_AUTH_FILE" --from-oci-layout \
          "$RUNNER_TEMP/sbom-$arch:sbom" "$sbom"
      fi
    done
    if [[ "$retained" != true ]] || ! read_staged_subject "$repository@$index_digest"; then
      "$tools/oras" manifest push --registry-config "$REGISTRY_AUTH_FILE" \
        "$repository@$index_digest" "$prepared/index.json"
    fi
    "$tools/oras" manifest fetch --registry-config "$REGISTRY_AUTH_FILE" "$repository@$index_digest" > "$prepared/remote-index.json"
    cmp "$prepared/index.json" "$prepared/remote-index.json"
    for arch in amd64 arm64; do
      manifest=$(jq -er --arg arch "linux/$arch" '.records[]|select(.subject.platform==$arch)|.subject.manifest_digest' "$prepared/prepared.json")
      config=$(jq -er --arg arch "linux/$arch" '.records[]|select(.subject.platform==$arch)|.subject.config_digest' "$prepared/prepared.json")
      "$tools/oras" manifest fetch --registry-config "$REGISTRY_AUTH_FILE" "$repository@$manifest" > "$prepared/remote-platform-$arch.json"
      "$tools/oras" blob fetch --registry-config "$REGISTRY_AUTH_FILE" --output "$prepared/remote-config-$arch.json" "$repository@$config"
      cmp "$prepared/platform-$arch.json" "$prepared/remote-platform-$arch.json"
      cmp "$prepared/config-$arch.json" "$prepared/remote-config-$arch.json"
      python3 "$governance/scripts/secpal-vulnerability-reevaluation.py" verify-index \
        --index-manifest "$prepared/remote-index.json" --index-digest "$index_digest" \
        --platform-manifest "$prepared/remote-platform-$arch.json" --platform-digest "$manifest" --platform "linux/$arch"
    done
    printf 'index_digest=%s\nsubjects=%s\n' "$index_digest" "$subjects" >> "$GITHUB_OUTPUT"
    ;;
  verify)
    arch=${2:?native architecture}
    case "$arch:$(uname -m):${RUNNER_ARCH:-}" in amd64:x86_64:X64|arm64:aarch64:ARM64) ;; *) exit 1 ;; esac
    test "$(podman info --format '{{.Host.Security.Rootless}}')" = true
    manifest=$(jq -er --arg arch "linux/$arch" '.records[]|select(.subject.platform==$arch)|.subject.manifest_digest' "$prepared/prepared.json")
    verify_attestation "$manifest" "$RUNNER_TEMP/platform-attestation.json"
    podman pull --authfile "$REGISTRY_AUTH_FILE" "$repository@$manifest"
    test "$(podman image inspect --format '{{.Digest}}' "$repository@$manifest")" = "$manifest"
    SECPAL_CONTAINER_SKIP_BUILD=1 SECPAL_CONTAINER_IMAGE="$repository@$manifest" SECPAL_CONTAINER_PLATFORM="linux/$arch" scripts/container-smoke.sh
    SECPAL_CONTAINER_SKIP_BUILD=1 SECPAL_CONTAINER_IMAGE="$repository@$manifest" SECPAL_CONTAINER_PLATFORM="linux/$arch" scripts/container-browser.sh
    mkdir -p .context/smoke
    jq -n --arg platform "linux/$arch" --arg digest "$manifest" --arg arch "$arch" \
      --arg completed "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --arg run "$GITHUB_RUN_ID" --arg attempt "$GITHUB_RUN_ATTEMPT" \
      '{platform:$platform,digest:$digest,runner_architecture:$arch,test:"scripts/container-smoke.sh+scripts/container-browser.sh",result:"SUCCEEDED",completed_at:$completed,workflow_run_id:$run,workflow_run_attempt:$attempt}' \
      > .context/smoke/smoke.json
    ;;
  evidence)
    python3 scripts/container-publisher.py complete --prepared "$prepared" --scan-root .context/scan \
      --smoke-root .context/smoke --root "$repo_root" --output "$prepared/build-evidence.json"
    ;;
  retain-evidence)
    # The file attestation already exists; retain its exact bytes and bundle as
    # one immutable OCI artifact in the existing official package, never a new tag.
    evidence_files=(build-evidence.json:application/json source-security.json:application/json
      build-evidence.bundle.json:application/json)
    if [[ -f "$prepared/risk-admission.json" ]]; then
      evidence_files+=(risk-admission.json:application/json risk-evidence.json:application/json)
      evidence_files+=(writer-source-security.json:application/json pre-registry.json:application/json
        pre-registry.bundle.json:application/json)
    fi
    (
      cd "$prepared"
      "$tools/oras" push --oci-layout --image-spec v1.1 --artifact-type application/vnd.secpal-build-evidence.v1+json \
        --export-manifest build-evidence-manifest.json "$RUNNER_TEMP/build-evidence:build" "${evidence_files[@]}"
    )
    evidence_digest="sha256:$(sha256sum "$prepared/build-evidence-manifest.json" | cut -d ' ' -f1)"
    "$tools/oras" cp --to-registry-config "$REGISTRY_AUTH_FILE" --from-oci-layout \
      "$RUNNER_TEMP/build-evidence:build" "$repository@$evidence_digest"
    printf 'evidence_digest=%s\n' "$evidence_digest" >> "$GITHUB_OUTPUT"
    ;;
  accept)
    if [[ "${PUBLISH_RETAINED:-false}" == true ]]; then
      cmp .context/writer-security/result.json "$prepared/writer-source-security.json"
      require_writer_security "$prepared/writer-source-security.json"
      artifact_source=$(jq -er .source.commit "$prepared/risk-evidence.json")
    fi
    python3 scripts/container-publisher.py source-security --input "$prepared/source-security.json" --commit "$artifact_source"
    index_digest=$(jq -er .subject.index_digest "$prepared/build-evidence.json")
    evidence_digest=${2:?attested build evidence artifact digest}
    verify_attestation "$evidence_digest" "$prepared/build-evidence-artifact-attestation.json"
    readback=$(mktemp -d "$RUNNER_TEMP/secpal-evidence-readback.XXXXXX")
    "$tools/oras" pull --registry-config "$REGISTRY_AUTH_FILE" --output "$readback" "$repository@$evidence_digest"
    for name in build-evidence.json source-security.json build-evidence.bundle.json; do
      cmp "$prepared/$name" "$readback/$name"
    done
    if [[ -f "$prepared/risk-admission.json" ]]; then
      for name in risk-admission.json risk-evidence.json writer-source-security.json pre-registry.json pre-registry.bundle.json; do
        cmp "$prepared/$name" "$readback/$name"
      done
    fi
    gh attestation verify "$readback/build-evidence.json" --bundle "$readback/build-evidence.bundle.json" \
      --repo SecPal/frontend --signer-workflow SecPal/frontend/.github/workflows/publish-container.yml \
      --signer-digest "$GITHUB_SHA" --source-ref refs/heads/main --source-digest "$GITHUB_SHA" --deny-self-hosted-runners
    rm -rf -- "$readback"
    verify_attestation "$index_digest" "$prepared/index-attestation.json"
    for manifest in $(jq -er '.subject.platforms[].manifest_digest' "$prepared/build-evidence.json"); do
      verify_attestation "$manifest" "$RUNNER_TEMP/verified-platform-attestation.json"
    done
    while IFS= read -r reference; do
      verify_attestation "${reference##*@}" "$RUNNER_TEMP/verified-sbom-attestation.json"
    done < <(jq -er '.sboms[].artifact' "$prepared/build-evidence.json")
    "$tools/oras" manifest fetch --registry-config "$REGISTRY_AUTH_FILE" "$repository@$index_digest" > "$prepared/accepted-index.json"
    cmp "$prepared/index.json" "$prepared/accepted-index.json"
    if [[ -f "$prepared/risk-admission.json" ]]; then
      require_writer_security "$prepared/writer-source-security.json"
      python3 scripts/container-publisher.py source-security --input "$prepared/source-security.json" --commit "$artifact_source"
      python3 "$continuation" observe --vex-root "$vex_root" --evidence "$prepared/risk-evidence.json" \
        --compare "$prepared/risk-admission.json" --output "$prepared/risk-final-recheck.json"
    fi
    published_tag="build-$GITHUB_SHA-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
    "$tools/oras" tag --registry-config "$REGISTRY_AUTH_FILE" "$repository@$index_digest" "$published_tag"
    "$tools/oras" manifest fetch --registry-config "$REGISTRY_AUTH_FILE" "$repository:$published_tag" > "$prepared/discovery-index.json"
    cmp "$prepared/index.json" "$prepared/discovery-index.json"
    {
      printf '## Published SecPal Frontend image\n\n'
      # Markdown backticks are literal output.
      # shellcheck disable=SC2016
      printf -- '- Artifact source commit: `%s`\n' "$artifact_source"
      # shellcheck disable=SC2016
      printf -- '- Publisher workflow commit: `%s`\n' "$GITHUB_SHA"
      # shellcheck disable=SC2016
      printf -- '- Discovery tag: `%s:%s`\n' "$repository" "$published_tag"
      # shellcheck disable=SC2016
      printf -- '- Canonical digest: `%s@%s`\n' "$repository" "$index_digest"
      # shellcheck disable=SC2016
      printf -- '- Build evidence: `%s@%s`\n' "$repository" "$evidence_digest"
      # shellcheck disable=SC2016
      printf -- '- Platforms: `linux/amd64`, `linux/arm64`\n'
      printf -- '- Syft, Grype, Trivy, native smoke and GitHub attestations: verified\n'
      printf 'The discovery tag is not a deployment or trust reference.\n'
    } >> "$GITHUB_STEP_SUMMARY"
    ;;
  *) echo 'Unsupported publisher stage' >&2; exit 1 ;;
esac
