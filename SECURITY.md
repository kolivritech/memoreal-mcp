# Security Policy

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 1.1.x   | :white_check_mark: |
| < 1.1.0 | :x:                |

## Security Architecture & Guarantees

- **Credential Isolation**: Local authentication keys and tokens are stored in `~/.memoreal/config.env` (and legacy `~/.memoria/config.env`) with strict file mode `0600` (read/write restricted exclusively to the owning operating system user).
- **Transport Security**: All remote communications with Memoreal Cloud require TLS 1.2+ (`https://`). Insecure `http://` transport is restricted strictly to local loopback addresses (`127.0.0.1` / `localhost`).
- **Zero Secret Logging**: Authentication tokens and device pairing credentials are never printed to stdout, logged to telemetry, or committed to repositories.
- **Privacy & Zero PII**: The plugin does not collect, log, or expose personal identifiable information (PII).

## Reporting a Vulnerability

We take the security of Memoreal MCP seriously. If you discover a security vulnerability, please do NOT create a public issue.

Please report vulnerabilities privately using GitHub Private Vulnerability Reporting:
👉 **[Report a Security Vulnerability](https://github.com/kolivritech/memoreal-mcp/security/advisories/new)**

Security reports will receive a response within 48 hours with an assessment and remediation timeline.
