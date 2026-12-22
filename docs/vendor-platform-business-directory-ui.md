# V2 business directory UI polish — 9 December 2026

Presentation-only update based on the supplied screenshot:

- Compact 18px directory heading, 14px business names and 12–13px supporting text.
- Smaller status badges, aligned table columns and lighter dividers.
- Consistent secondary View details and tinted Set up meals controls, with subdued Sign-in help.
- On phones, each table row stacks into a readable vendor section with labelled owner/access/invitation information. Actions retain comfortable touch targets; no horizontal page overflow at 390px.
- Existing details modal, setup preselection, invitations/resend and recovery behaviour are retained. V1, APIs, database and business rules are unchanged.

Verification: six business-details and sign-in-help browser checks passed; frontend build passed (existing bundle-size/Browserslist warnings). Live fictional January directory captured and visually inspected at 1440px and 390px. No page-level horizontal overflow in either capture. Physical-device and production testing are not included.

[Desktop](assets/vendor-business-directory/directory-1440.png) · [Mobile](assets/vendor-business-directory/directory-390.png)

Review: http://127.0.0.1:5198/app/v2/vendor-admin (company leadership session from the January walkthrough).
