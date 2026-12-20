# V2 staff Change password

Open the staff account menu and choose **Change password**, or visit `/app/v2/vendor/change-password`.

The new responsive form includes current, new and confirmation fields, show/hide controls, live password guidance, mismatch validation and a clear sign-out explanation. The minimum length comes from the existing API policy (currently 12); existing uppercase/lowercase, number and different-password requirements remain.

Staff required to replace a temporary password see **Set your new password** and cannot cancel into operational pages. Staff with full access can cancel back to My work. A successful change signs the user out; they must sign in with the new password. Password fields are cleared after submission and are not persisted by this screen.

V1 remains available. No backend, database or production changes were made. No git commit was created.

## Verification

- Targeted password and staff browser tests: 10 passed.
- Navigation policy unit tests: 5 passed.
- Required-password routing regression rerun after strengthening assertions.
- Frontend production build passed; existing bundle-size and Browserslist warnings remain.
- Desktop and 390px mobile screenshots reviewed; no horizontal overflow.

## Screenshots

- [Desktop](assets/v2-staff-password/desktop.png)
- [Mobile](assets/v2-staff-password/mobile.png)
