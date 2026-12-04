// Forwarder — see harness-rung.sh in this directory. The suites import `probe` from
// `$HERE/harness-rung.mjs` through a shell-substituted specifier, so this re-exports the
// library module rather than wrapping it.
export * from '../../_shared/harness-rung.mjs';
