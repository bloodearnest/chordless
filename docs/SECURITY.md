# Security notes

How secrets are held and replaced, and what is still to do. How a person signs in is ACCOUNT.md, "Signing in"; who may do what is CHURCHES.md, "Roles".

## The secrets, and replacing one

| Secret | What replacing it does |
|---|---|
| `SESSION_SIGNING_KEY` | Access tokens signed with it stop working at once. They last 15 minutes and only an old page uses one; the session is the cookie, which is unaffected, so nobody signs in again. Replace it with a deploy, with no overlap |
| A session's secret (D1 `sessions`, as a hash; the session cookie on the device) | Not a key of ours: one for each session. It is not replaced when it is used (replacing it signed out devices that lost an answer), so a stolen one is good until the session is ended or goes 400 days unused. The cookie is `HttpOnly` and `SameSite=Strict`, so script on the page cannot read it, and a leak of the table gives nothing that can be presented |
| Emailed codes and links (D1 `login_codes`) | Keyed hashes for checking, with the address and code in the clear for up to three days, so that the link's page can show the code. Six digits can be guessed, so a code has five tries, and five go to an address in an hour; the link's id is 128 random bits |
| `GOOGLE_CLIENT_SECRET` | Used only to exchange a sign-in code. Add a new one at Google, deploy, remove the old one |
| `JWE_ENCRYPTION_KEY` | Encrypted Google tokens, which are no longer kept. It only opens the one an old device may still hold from before sessions (`POST /session/upgrade`), to sign it in without asking. Replacing it means that such a device signs in again. **To do:** take the key, `blob.ts` and that route out once no device needs them |
| `OTLP_HEADERS` | Honeycomb's ingest key: reports are lost until the new one is set (OBSERVABILITY.md) |

## Asking for things that are not yours

- Who is asking is settled before the database is read, and a stranger is told the same as for something that is not there (404), so an answer does not say which ids exist.
- An object's key or a record's id is never permission (CENTRAL_STORAGE.md).
- **What can be asked without signing in** is few: a share by its 128-bit id; what an invitation is for, by its code, which is rate limited by sender (`INVITE_LOOKUP`), as the short codes are 40 bits; and the start of a sign-in, limited by sender, by address and in all.
- **To do:** limit how much one signed-in account can ask for.
