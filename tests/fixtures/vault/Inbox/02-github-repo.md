---
title: "example-org/cluster-audit-lite"
url: https://github.com/example-org/cluster-audit-lite
created: 2026-11-29
tags: [clippings]
---

# example-org/cluster-audit-lite

Lightweight cluster RBAC and pod-security auditor written in Go. 1.2k stars, MIT licence.

## README

cluster-audit-lite scans a live cluster or a directory of manifests and reports risky RBAC bindings, privileged pods, hostPath mounts and missing network policies. It runs as a single static binary with no cluster-side install.

### Install

```sh
go install github.com/example-org/cluster-audit-lite@latest
```

### Usage

```sh
cluster-audit-lite scan --context prod --format sarif > report.sarif
```

Outputs SARIF, JSON or a table. Ships a GitHub Action for pull-request checks.
