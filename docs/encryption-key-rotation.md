# Applicant-key rotation

Phase 9.7 intentionally has no applicant-key rotation operation. The web and worker hold only the
active public JWK and cannot decrypt or re-encrypt applicant payloads. Do not add AES keys, private
JWKs, or a server-side conversion command to runtime configuration.

The offline, bundle-based rotation workflow is deferred to Phase 9.8; see
`docs/implementation-goal-gpt54-mini.md`. Until that phase is implemented, changing the configured
applicant JWE key is not a supported production operation.
