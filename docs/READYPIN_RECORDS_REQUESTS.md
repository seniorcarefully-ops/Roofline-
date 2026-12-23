# Readypin: public records requests for new-business emails

Drafted 2026-12-23. Not sent. Micah sends these from a Readypin address.

## How to use

- Send each one by email or the agency's online records portal (portal links below are where to look; agencies change them, so confirm on the agency's site).
- Fill in `[Readypin email]` with the Readypin address you want replies at (for example the reply-to mailbox). Don't use a personal address.
- Each request asks for a fee estimate first, so nothing gets charged without your OK. The cap is set at $50; change it if you like.
- Expect replies in 1 to 6 weeks. Some states may say they don't keep emails, or redact them. That's normal; we only need a few to say yes.
- If a state sends a file, give it to Claude: it gets imported into the email list the same way Connecticut is, checked against Google, and suppressed addresses are skipped.

## Why these five states

Large numbers of new businesses, records laws that don't require a reason for the request, and online filing systems that ask for an email address. Texas was left out on purpose: its records law makes members of the public's email addresses confidential (Gov't Code 552.137), so it would come back redacted.

| State | Agency | Law | Where to send |
|---|---|---|---|
| Florida | Department of State, Division of Corporations | Chapter 119, Florida Statutes | Division of Corporations public records contact (dos.fl.gov → Public Records) |
| Georgia | Secretary of State, Corporations Division | Open Records Act, O.C.G.A. 50-18-70 | Secretary of State open records officer (sos.ga.gov → Open Records Request) |
| Ohio | Secretary of State, Business Services | Ohio Revised Code 149.43 | Secretary of State public records request (ohiosos.gov → Public Records) |
| North Carolina | Department of the Secretary of State, Business Registration | N.C. General Statutes Chapter 132 | Secretary of State public records request (sosnc.gov → Public Records Request) |
| Colorado | Secretary of State, Business and Licensing | Colorado Open Records Act, C.R.S. 24-72-201 | Secretary of State CORA request (coloradosos.gov → CORA request) |

---

## Template (one per state; swap the bracketed parts)

**Subject:** Public records request: new business entity filings with contact email ([STATE])

To the Records Custodian, [AGENCY]:

Under [LAW], I am requesting copies of the following public records:

A list of business entities (including LLCs, corporations and other entity types) formed or registered with your office between **[START DATE, e.g. July 1, 2026]** and the date this request is processed, with these fields for each entity, to the extent your office maintains them:

1. Entity name and any assumed or trade name
2. Entity type and filing or formation date
3. Entity status
4. Principal office address and mailing address
5. Registered agent name and address
6. Name(s) of organizers, members, managers, officers or authorized persons listed on the filing
7. **Email address(es) provided on the filing or on file for the entity** (including the entity's contact or notification email)
8. Phone number, if provided
9. Business purpose, industry or NAICS code, if provided

I would like the records in an electronic, machine-readable format (CSV or Excel), sent by email or a download link. If your office already offers a bulk data extract or subscription with these fields, please let me know how to obtain it.

If you are able to, I would also like to receive the same data on a recurring basis (monthly) going forward. Please tell me whether that is possible and how.

If any fees will exceed **$50**, please send me an estimate before processing. If any part of the request is withheld or redacted, please cite the specific exemption and release the rest.

Thank you for your help.

Micah [last name]
Readypin
PO Box 2106, Woodinville, WA 98072
[Readypin email]

---

## State notes

- **Florida:** Most corporate filing data is already free on Sunbiz in bulk, but without emails. Point to that in a follow-up if they offer only the Sunbiz files: "I'm specifically asking for the email addresses on file, which are not in the public Sunbiz data files."
- **Georgia:** The law requires a response within 3 business days (often an acknowledgment and a timeline).
- **Ohio:** No reason has to be given and requests can't be refused for being for business use. Ask for the "Business Services new filings report" if they mention one.
- **North Carolina:** They may point you to their paid bulk data product. Ask whether it includes emails before paying anything.
- **Colorado:** The state's open data portal (data.colorado.gov) has entity data without emails. Ask specifically for the notification email address collected at online filing.

## After replies come in

- Yes with a file: Claude imports it (new `source` in rp_leads), runs the Google check, and the new leads appear in the HQ email list.
- Yes but ongoing costs money: bring the price to the owner before agreeing.
- No or redacted: note it here and move to the next state (Arizona, Michigan, Tennessee, Utah and Nevada are next in line).

| State | Sent | Reply | Result |
|---|---|---|---|
| Florida | | | |
| Georgia | | | |
| Ohio | | | |
| North Carolina | | | |
| Colorado | | | |
