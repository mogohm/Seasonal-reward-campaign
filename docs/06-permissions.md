# Proposed least-privilege matrix (confirm with owner)
All grants campaign-scoped. Deny by default; EXPORTER is additive, not automatic for CS.
| Action | Owner | Operation | CS | Auditor | Exporter |
|---|---|---|---|---|---|
| Dashboard | Yes | Yes | Limited | Yes | No |
| Import / adjust chances | Yes | Yes | No | No | No |
| Edit rewards / stock / lock | Yes | Yes | No | No | No |
| Search winner / claim detail | Yes | Masked | Yes | Masked | No |
| Update claim | Yes | No | Yes | No | No |
| Cancel claim with reason | Yes | No | No | No | No |
| Campaign publish / approve settings | Yes (after evidence) | Draft only | No | No | No |
| Manage admin grants | Yes | No | No | No | No |
| Audit log | Yes | Own actions | Own actions | Yes | No |
| Export PII | Explicit EXPORTER plus base read role | Same | Same | Same | Additive only |
