# Android app

A native app (Kotlin, Jetpack Compose) for your own Total Recall server. It lives in [`android/`](../android).

> **Honestly:** the author is a full-stack web developer, not a Kotlin developer, and this app was
> vibe-coded with an AI assistant. It is tested on a real phone and works, but its code hasn't been reviewed
> by an experienced Android developer. Issues and pull requests are welcome.

- **Share from any app** — a link from the browser, text, up to 20 photos at once, or a file (PDF, a
  document). A sheet opens over the app you're in: add a note, collections and tags, tap **Save**, and it's
  sent in the background — offline too, it goes once you're back online.
- **Feed** — your memories as cards, with filters for kinds and favorites; pull down to refresh.
- **A memory** — photos (full screen, pinch to zoom), the link, note, summary, to-do and price, the text,
  tags, collections and related memories; download its file.
- **Collections** — yours and the smart ones (Unsorted, Unread links, Photos this year, Documents).
- **Search** — by meaning and by words, `#tag`, filters by kind, recent searches.
- **Edit** — title, note, tags (accept or dismiss what AI suggests), collections, favorite; the text in a
  rich-text editor (bold, italic, headings, lists, links, quotes); a new note with **+**; delete.

Chat with your memories, to-dos and the shopping list are on the website for now.

Requires Android 8.0 or newer.

## Install

Build the APK ([below](#build)) and install it on the phone, either with `adb install` or by copying
`app-release.apk` to the phone and opening it (Android asks to allow installing apps from that source).

## Sign in

1. Enter your server's address — the one you open Total Recall at in the browser. The app checks that a
   Total Recall server answers there.
2. **Sign in** opens the sign-in page in your browser: Google or email, as on the website. Then confirm
   **Connect** for this phone, and the browser hands you back to the app.

The phone gets its own personal API token, named after it ("Android · Pixel 8"). You'll see it in
**Settings → Integrations → API tokens** on the website and can revoke it there; the app then asks you to
sign in again. **Sign out** in the app revokes the token too.

**Use an API token** instead of the browser: make a token in Settings → Integrations and paste it.

An `http://` address works (a home server, an emulator at `http://10.0.2.2:3000`), but the token then
travels unencrypted, so use it only on a network you trust.

## Privacy

- The token is stored encrypted with a key from the Android Keystore, which never leaves the phone.
- It goes only to your server: pictures from other sites (a page's cover) are loaded without it.
- What you share is kept in the app's own storage until it's sent, then removed. Signing out clears the
  image cache.
- A memory's text is shown without JavaScript. The editor runs only its own script, on a page of its own.

## Build

You need JDK 17 or newer and the Android SDK with platform `android-37.2` and build-tools 37
(`sdkmanager "platforms;android-37.2" "build-tools;37.0.0"`), and `ANDROID_HOME` pointing at the SDK.

```bash
cd android
./gradlew assembleDebug     # app/build/outputs/apk/debug/app-debug.apk — "Total Recall (debug)"
./gradlew assembleRelease   # app/build/outputs/apk/release/app-release.apk
```

The debug build is a separate app (`io.github.arialblack.totalrecall.debug`), so it can sit next to the
release one.

### Signing the release

Without signing settings the release APK is unsigned and Android won't install it. Make a key once:

```bash
keytool -genkeypair -keystore ~/total-recall-release.jks -storetype PKCS12 -alias total-recall \
  -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Total Recall"
```

and tell Gradle where it is in `android/keystore.properties` (git ignores this file and `*.jks`):

```properties
storeFile=/home/you/total-recall-release.jks
storePassword=…
keyAlias=total-recall
keyPassword=…
```

**Keep the key and its password safe.** Android installs an update only if it's signed with the same key;
with a new key you'd have to uninstall the app first.

## Tests

```bash
cd android
./gradlew testDebugUnitTest
```

Unit tests run on the computer: what a share becomes, the API client against a mock server, sign-in
(PKCE), the edit form, search highlights.

Device tests sign in, share, browse, search and edit against a real server. Run them on a phone (USB or
wireless debugging) or an emulator, with the local Docker stack on port 3000:

```bash
docker compose -f docker-compose.local.yml up -d --build    # http://localhost:3000, its database on :7433
bash android/scripts/device-test.sh
bash android/scripts/device-test.sh -Pandroid.testInstrumentationRunnerArguments.class=io.github.arialblack.totalrecall.ShareTest
```

The script makes a throwaway `@e2e.local` user with two tokens, lets the phone reach the server through
`adb reverse`, runs the tests in the debug app, and at the end deletes that user's memories (with their
files) and the user. Your own account and the release app aren't touched. The browser sign-in is the one
part checked by hand; the server side of it is covered by `e2e/connect-device.spec.ts`.

## Inside

| | |
|---|---|
| `api/` | The REST client (OkHttp + kotlinx.serialization) and the types from `ui/types.ts` |
| `auth/` | Browser sign-in: a Custom Tab to `/connect` with PKCE, the `totalrecall://auth` redirect, `POST /api/v1/auth/device` |
| `data/` | The session (DataStore; the token encrypted with a Keystore key), the server address |
| `share/` | The share sheet, the outbox on the phone and the WorkManager upload, notifications |
| `ui/` | Compose screens: sign-in, feed, memory, collections, search, editing, settings |

Memories from the app are marked **From the Android app** (`source: android`). How the sign-in works on
the server side is in [architecture](architecture.md).
