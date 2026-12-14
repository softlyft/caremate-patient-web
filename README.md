# CareMate patient web

Public SMART on FHIR client for a patient's own chart. It runs at http://localhost:3002 and matches the client registered in the hospital:

- Launch: `http://localhost:3002/launch`
- Redirect: `http://localhost:3002/redirect`
- Client id: the `VITE_MEDPLUM_CLIENT_ID` in `.env`

```bash
npm install
npm run dev
```

Sign in asks Medplum for `launch/patient`, `openid`, `fhirUser`, and `patient/*.rs`, using PKCE. The Apps tab on a chart opens `/launch` with the hospital launch context instead.

## License

Apache License 2.0. See [LICENSE](LICENSE).
