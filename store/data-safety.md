# Google Play Data safety answers

Use this table in **Play Console → App content → Data safety**. Check the final answers
against the deployed production build before submitting.

## Data collection and sharing

| Data type | Collected | Shared | Purpose | Optional? |
|-----------|-----------|--------|---------|-----------|
| Name | Yes | Yes, with delivery counterpart | Account, delivery coordination | Required |
| Email address | Yes | No | Account, login, support | Required |
| Phone number | Yes | Yes, with assigned delivery counterpart | Pickup/delivery contact | Required |
| Address | Yes | Yes, with delivery counterpart | Pickup and delivery | Required |
| Approximate location | Yes | Yes, assigned NGO/donor/admin | Nearby volunteer discovery | Required for volunteers |
| Precise location | Yes | Yes, assigned NGO/donor/admin | Live delivery tracking | Required while online |
| Photos | Yes | No, only authorised users see donation photos | Food listing | Optional |
| User IDs and account role | Yes | No | Authentication and authorisation | Required |
| Device or other IDs (FCM token) | Yes | Yes, with Firebase | Push notifications | Optional; permission can be denied |
| App logs and diagnostics | Yes | No | Security and error handling | Required |

## Security practices

- Data is encrypted in transit with HTTPS.
- Users can request deletion at support@foodshare.community.
- The app provides an in-app privacy policy at `/privacy`.
- Account data is protected by JWT authentication and server-side role checks.
- Background location is used only while a volunteer is online and is shown by a
  foreground-service notification.

## Data deletion

Deletion request URL: https://freebuff-roan.vercel.app/privacy

Account deletion is available by email. Verify ownership and delete or anonymise within
30 days, excluding records required by law.

## Ads and analytics

- No advertising SDK.
- No third-party analytics SDK.
- No sale of personal data.
