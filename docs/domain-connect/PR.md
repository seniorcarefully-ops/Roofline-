# Description

New template for Roofline Websites (rooflinewebsites.com), a website service for local contractors. It points the customer's domain and its www subdomain at the website we host for them. Two fixed records, no variables. Signed with `syncPubKeyDomain` (key `_dck1`), and `syncRedirectDomain` is set for the dashboard return URL.

## Type of change

- [x] New template
- [ ] Bug fix (non-breaking change which fixes an issue in the template)
- [ ] New feature (non-breaking change which adds functionality to the template)
- [ ] Breaking change (fix or feature that would cause existing template behavior to be not backward compatible)

# How Has This Been Tested?

- [x] Template functionality checked using [Online Editor](https://domainconnect.paulonet.eu/dc/free/templateedit)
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

**Editor test link(s):**

[Test rooflinewebsites.com/website example.com/@](https://domainconnect.paulonet.eu/dc/free/templateedit?token=H4sIAAsjD2sC%2F%2B1UUW%2BbMBD%2BK8gveygQoIQEpEnLlkqrulZV1GmTqgg5%2BJJ4ApvZJlka5b%2FvnEDSaun22oc9YY7vO9%2F33R1bYqCqS2qAZFtSK7niDNQ1IxlRUs5LLmANM80NaL%2BQFXGPmDtaIYdMWpTzrYUhRINa8QL2WVr2Kfoaz1lKbYA5J8IKlOZSkCx0SSkX8qsqkbg0ptZZr3euvB6t6x4vpPD6YeTXYoFZGOhC8drsM5F7yYXRjlmCw2RFuXCoYA7H0Hq9dnQz66JmjykabWQF6p3u6urKnG2cPyT4VuVGFPfN7AY2430mvJMV%2FiteWvAEGFdQmCP8FSxipGKaZI9bYja19XCEYVsOHj%2FYzuy1PUh8jcLEj2K%2FP%2FBD%2FGCMNe4yCQKyc4%2FsT3ej26tTBtT%2FMkdXh9dPytCXQoHAtrfVPE853bnkSQrITyVO0fdOD%2FyiOGHQEtvb8LRQsqlz3uFrqmil7RR2zMcX1GnHfSTE3sgXQirINT6paRQqMqoBl1RNaXhO1%2FQUYkWOg1FusECNXzHFSw%2FFYSSth4waet4%2Fq9UlOStsidyO9iCJin46TDxg874XQxx7FKg9JQlNw%2FRyAMNnC%2FO3pTq%2FMSevQGsQhlNr%2Bqhc040muzOtbIUcWtlK%2BXcb356yqYsT8b9Hb7tHuJCaroDl1MKiIEq8MPKC8CFMszjKgks%2FGaTDtH8RBBn%2BJlAIaHMQvMX9fb65JE5%2FBhfDH6FaTDhcf7x5YsNbKVP1XV9df%2F6S1GEsxnq%2BMuPl6D3Z%2FQZ4MGIWtQYAAA%3D%3D)

[Test rooflinewebsites.com/website example.com/www2](https://domainconnect.paulonet.eu/dc/free/templateedit?token=H4sIABcjD2sC%2F%2B1UXW%2FTMBT9K5FfeFiSJiEtbSQkykB8bWOaNiaYqsi171qLxA6206yr%2Bt%2B57ppmFR28gsRTkutzrs%2B5H1kRC2VVUAskW5FKq4XgoD9wkhGt1G0hJDQwNcKCCZkqib%2FDnNESOeRii%2FKutzCEGNALwWCTZcvuok%2FxvLkyFrjXERagjVCSZLFPCjVTV7pA4tzaymS93iF5PVpVPcGUDPpxElZyhlk4GKZFZTeZyLkS0hrPzsHjqqRCelRyT2CoaRrP1NM2ajcYVhurStDPTKurlTlder9YCJ3LpWTn9fQTLN9sMuGdnIVP1NKBL4ALDczu4E9gEaM0NyS7WRG7rFwNxxh2cvD1levMxtulws8kHoRJGvZfhDEeWOsK93wQRWTt79jHZ%2BPTt10G9L%2Bfo9UR9AdFHCqpQWLbt2oep5ysfXKvJOSdxAnWvfUDdxQnDLbE7rYEv2Za1VUuWk5FNS2Nm8SWfbNHn7T8m4cE7mYxk0pDbvBJba3RmdU1%2BKSsCyty2tAuxFmOA1IsUajBU0yzX0v5MJpbbZxaeriUzrZPcs6cUuGmPGF9SCLOgxFLaZAmAxoM4XYQxMNokMSjGM%2Bmj3bnd%2Ft1eHn2ywbGgLSCuh6Mi4YuDVkf6GznJ9z39OfW%2Fp0WJz5Oyf%2Be%2FVs9w6U1dAE8pw6aRAnenwRRfBmPsjTJ4n4Yj4ajdHgURRn%2BTtAMGPtgeoX7%2FXizib3ufR5%2F56%2FPo8vj4dwcNT%2FS90LesY%2B2uUpP5btv1cmX%2Br5Qi%2FrrS7L%2BCT3oMPjdBgAA)

Linter: `dc-template-linter -merge-or-fail` and `-tolerate warn` both exit 0; `-logos` exit 0.
