# Android permissions declaration

| Permission | Where it is used | User-facing reason | Required? |
|------------|------------------|--------------------|-----------|
| `INTERNET` | API, Socket.IO, maps, images | Connect to FreeBuff | Yes |
| `ACCESS_NETWORK_STATE` | Network plugin | Show offline state | Yes |
| `ACCESS_COARSE_LOCATION` | Geolocation plugin | Find nearby pickups | Volunteer and location buttons |
| `ACCESS_FINE_LOCATION` | Background geolocation plugin | Live delivery tracking and distance | Volunteer and location buttons |
| `ACCESS_BACKGROUND_LOCATION` | Delivery tracking while app is in background | Keep an active delivery visible while the volunteer moves | Volunteer only |
| `FOREGROUND_SERVICE` | Background geolocation plugin | Show ongoing tracking notification | Volunteer only |
| `FOREGROUND_SERVICE_LOCATION` | Android 14+ foreground location service | Run the tracking service | Volunteer only |
| `POST_NOTIFICATIONS` | Push notifications plugin | Delivery offers and status updates | Optional; user can deny |
| `CAMERA` | Camera plugin | Take an optional food photo | Optional; only when tapping Take photo |

No contacts, SMS, call log, microphone, body sensors or broad external-storage
permissions are requested.

## Background location declaration

In Play Console, declare background location for the volunteer delivery use case.
Explain that tracking runs only while a volunteer is online, with a visible ongoing
notification, and stops when the volunteer taps **Go offline**.

## Prominent disclosure text

> FreeBuff uses your location while you are online to find nearby food pickups and show
> your live delivery position to the assigned NGO and administrators. Tracking stops when
> you go offline. Android shows a notification while background tracking is active.
