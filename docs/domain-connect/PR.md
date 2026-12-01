# Description

New template for Roofline Websites (rooflinewebsites.com), a website service for local contractors. It points the customer's domain and its www subdomain at the website we host for them. Two fixed records, no variables. Signed with `syncPubKeyDomain` (key `_dck1`), and `syncRedirectDomain` is set for the dashboard return URL.

## Type of change

- [x] New template
- [ ] Bug fix (non-breaking change which fixes an issue in the template)
- [ ] New feature (non-breaking change which adds functionality to the template)
- [ ] Breaking change (fix or feature that would cause existing template behavior to be not backward compatible)

# How Has This Been Tested?

- [ ] Template functionality checked using [Online Editor](https://domainconnect.paulonet.eu/dc/free/templateedit)  <!-- TODO before submitting -->
- [x] Template file name follows the pattern `<providerId>.<serviceId>.json`
- [x] resource URL provided with `logoUrl` is actually served by a webserver

# Checklist of common problems

- [x] `syncPubKeyDomain` is set
- [x] `warnPhishing` is **not** set alongside `syncPubKeyDomain`
- [x] `syncRedirectDomain` is set whenever the template uses `redirect_uri` in the synchronous flow
- [x] no TXT record contains SPF content (no TXT records)
- [x] `txtConflictMatchingMode` is set on every TXT record that must be unique (no TXT records)
- [x] no variable is used as a bare full record value (no variables)
- [x] no bare variable is used as the full `host` label (no variables)
- [x] no variable is used in the `host` field to create a subdomain
- [x] `%host%` does not appear explicitly in any `host` attribute
- [x] `essential` is set to `OnApply` on records the end user may need to modify (not applicable: both records are required for the site)

## Online Editor test results

**Editor test link(s):** TODO (apex test + subdomain test)
