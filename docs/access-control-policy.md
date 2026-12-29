# Access-control policy

Access is a role **plus** a geographic area. `UserTenantRole` binds a user to a role and optionally to a state, district, ULB, or ward.

## Who is global

Only an **active `ADMIN` assignment with every geography field empty** is platform-wide. Surveyors, field supervisors, QC supervisors, department roles, and pending users with missing geography receive an empty scope and cannot read surveys.

Never auto-assign a field user to an arbitrary ULB or ward. Assignment goes through the existing `assignTenantRole` path, which validates allotments and the geography hierarchy, and writes a `ConfigAuditLog` row.

`GET /users/field-access-audit` and `scripts/ops/audit-field-staff-geo.mjs` list active field roles with missing State, District, or ULB. Both are read-only.

## Survey ownership

| Actor            | Drafts                                                                                                  | Submitted / returned / reopened                                | Approved  |
| ---------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------- |
| Surveyor         | Create, edit, submit only records they created or are assigned, including photos, floors, and co-owners | Follow existing submit/resubmit rules                          | Read-only |
| Field supervisor | Monitor in-scope drafts and reassign through the audited assign workflow                                | Same monitoring rules as today                                 | Read-only |
| QC supervisor    | Does not take draft ownership or silently edit another surveyor's draft                                 | May correct submitted, rejected, and reopened records in scope | Read-only |
| Administrator    | May correct in-scope non-approved surveys, with audit history                                           | Same                                                           | Read-only |

PATCH survey, photo/floor/co-owner writes, and workbook imports use that rule. A concurrent PATCH that loses the `serverVersion` race returns 409.

## Photos

Interactive clients load photos with a Clerk JWT at `GET /photos/:id/file`. Excel Parcel Images use a short-lived HMAC URL `GET /photos/access/:id?token=`. `GET /api/storage/*` always returns 404. Object keys never appear in export URLs.

## Metrics

`/live`, `/ready`, `/health`, and web `/healthz` stay public. `/metrics` requires `Authorization: Bearer <METRICS_BEARER_TOKEN>`. Traefik does not route `/metrics` on the public API host.
