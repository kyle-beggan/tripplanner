# LFG Places — Native iOS & Android Deployment Guide

LFG Places is wrapped with **Capacitor 9** as a hosted native app targeting `https://lfgplaces.com` (`appId: com.lfgplaces.app`). Because the native shell loads your live Next.js server (with an offline fallback in `mobile/www/index.html`), future web deployments to Lightsail automatically update the mobile apps without re-submitting to Apple or Google unless native plugins or binary metadata change.

---

## 1. What's Already Configured in the Repo

- **Capacitor 9 shell** (`capacitor.config.ts`, `ios/`, `android/`, `mobile/www/index.html`)
- **Native Bridge** (`src/lib/native.ts`, `src/components/native/NativeBridge.tsx`):
  - Auto-hides the native splash screen & syncs light status bar styling
  - Handles Universal Links / Android App Links (`https://lfgplaces.com/trips/...`) and the Android hardware back button
  - Safe-area viewport & CSS support (`viewport-fit=cover`, `env(safe-area-inset-bottom)`)
- **App Store & Play Store Compliance**:
  - **Native Google & Apple Sign-In** (`@capgo/capacitor-social-login` → `supabase.auth.signInWithIdToken`) so Google OAuth never hits the `403: disallowed_useragent` WebView block and Apple Guideline 4.8 (**Sign in with Apple**) is satisfied
  - **Runtime OAuth config** (`/api/auth/mobile-config`) so OAuth client IDs aren't frozen at build time
  - **Email/Password Sign-In** toggle on `/login` for Apple App Review & Google Play reviewer demo credentials
  - **Self-Service Account Deletion** (`DELETE /api/account/delete` + **Danger Zone → Delete Account** in Profile) for Apple Guideline 5.1.1(v) & Google Play Data Safety
  - **Public `/privacy` and `/terms`** routes (accessible without logging in) + community standards copy
  - **Native iOS/Android icons & splash screens** generated from `public/LFGPlaces_logo.png` (opaque 1024×1024 iOS icon with no alpha channel)
  - **iOS `Info.plist`** camera & photo library usage descriptions for avatar and trip photo uploads
  - **Android `build.gradle`** release signing config (`keystore.properties`) & ProGuard/R8 minification, plus `AndroidManifest.xml` App Links for `lfgplaces.com`

---

## 2. Server & Supabase Setup (One-Time)

### A. Production `.env.local` on Lightsail
Add these variables to `~/tripplanner/.env.local` on Lightsail and run `pm2 restart lfg-places --update-env`:

```env
# Required for in-app self-service Account Deletion (Supabase Dashboard -> Settings -> API -> service_role key)
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key

# Native Social Sign-In Client IDs (served at runtime by /api/auth/mobile-config)
GOOGLE_CLIENT_ID=your_google_web_client_id.apps.googleusercontent.com
GOOGLE_IOS_CLIENT_ID=your_google_ios_client_id.apps.googleusercontent.com
APPLE_BUNDLE_ID=com.lfgplaces.app
```

### B. Supabase Auth Providers
1. **Google Provider** (Supabase Dashboard → **Authentication → Providers → Google**):
   - Add your **iOS OAuth Client ID** (and Web Client ID) to **Authorized Client IDs** (comma-separated) so `signInWithIdToken` accepts native iOS/Android Google tokens.
2. **Apple Provider** (Supabase Dashboard → **Authentication → Providers → Apple**):
   - Enable **Apple** and add `com.lfgplaces.app` to **Client IDs** (plus your Services ID if also enabling web Sign in with Apple).
   - Note: For native iOS Sign in with Apple via `signInWithIdToken`, adding `com.lfgplaces.app` to Supabase's Apple Client IDs is all Supabase needs!
3. **App Review Demo Account**:
   - In Supabase Dashboard → **Authentication → Users → Add user → Create new user**, create an email + password reviewer account (e.g. `reviewer@lfgplaces.com`).
   - Approve that user in `/admin/users` (so it doesn't land on `/pending`) and provide those credentials in App Store Connect → **App Review Information** and Google Play Console → **App access**.

---

## 3. iOS Build & App Store Submission (Xcode)

1. **Create an iOS OAuth Client ID** in Google Cloud Console (**APIs & Services → Credentials → Create Credentials → OAuth client ID → iOS**, Bundle ID: `com.lfgplaces.app`).
2. **Add the Google iOS Client ID to `ios/App/App/Info.plist`** (right before `UIViewControllerBasedStatusBarAppearance`):
   ```xml
   <key>GIDClientID</key>
   <string>YOUR_IOS_CLIENT_ID.apps.googleusercontent.com</string>
   <key>CFBundleURLTypes</key>
   <array>
       <dict>
           <key>CFBundleTypeRole</key>
           <string>Editor</string>
           <key>CFBundleURLSchemes</key>
           <array>
               <string>com.googleusercontent.apps.YOUR_IOS_CLIENT_ID_PREFIX</string>
           </array>
       </dict>
   </array>
   ```
3. **Open Xcode**:
   ```bash
   npm run cap:sync
   npm run cap:ios
   ```
4. **Configure Signing & Capabilities** (select **App** target → **Signing & Capabilities**):
   - Set **Team** to your Apple Developer account and verify **Bundle Identifier** is `com.lfgplaces.app`.
   - Click **+ Capability** and add **Sign in with Apple**.
   - *(Optional for Universal Links)* Click **+ Capability** → **Associated Domains** → add `applinks:lfgplaces.com` (and host `public/.well-known/apple-app-site-association` with your Apple Team ID).
5. **Archive & Upload**:
   - Select **Any iOS Device (arm64)** as the destination.
   - Run **Product → Archive** → **Distribute App → App Store Connect → Upload**.
   - Complete App Store listing in App Store Connect (Privacy Policy URL: `https://lfgplaces.com/privacy`, Support URL: `https://lfgplaces.com`, demo reviewer email/password).

---

## 4. Android Build & Google Play Submission

1. **Generate a Release Upload Keystore** (keep this file backed up securely; it is gitignored):
   ```bash
   keytool -genkey -v \
     -keystore android/lfgplaces-upload.keystore \
     -alias lfgplaces \
     -keyalg RSA -keysize 2048 -validity 10000
   ```
2. **Create `android/keystore.properties`** (gitignored):
   ```properties
   storeFile=lfgplaces-upload.keystore
   storePassword=YOUR_STORE_PASSWORD
   keyAlias=lfgplaces
   keyPassword=YOUR_KEY_PASSWORD
   ```
3. **Google Sign-In SHA-1**:
   - Get your upload key SHA-1: `keytool -list -v -keystore android/lfgplaces-upload.keystore -alias lfgplaces`
   - In Google Cloud Console → **Credentials → Create Credentials → OAuth client ID → Android**, enter package `com.lfgplaces.app` and your SHA-1 fingerprint. (After enrolling in Play App Signing, also add Google Play's App Signing SHA-1 from Play Console → **Setup → App signing**.)
4. **Build Signed Release App Bundle (`.aab`)**:
   ```bash
   npm run cap:sync
   npm run cap:android
   ```
   In Android Studio: **Build → Generate Signed App Bundle / APK → Android App Bundle**, or from CLI (with JDK 21 installed):
   ```bash
   cd android && ./gradlew bundleRelease
   ```
   Output: `android/app/build/outputs/bundle/release/app-release.aab` — upload to Google Play Console.

---

## 5. Local Development Against `localhost:3000`

```bash
# 1. Start the Next.js dev server
npm run dev

# 2. Point Capacitor at localhost (or your Mac's LAN IP for physical devices)
CAPACITOR_SERVER_URL=http://localhost:3000 npm run cap:sync

# 3. Launch in Xcode or Android Studio
npm run cap:ios
npm run cap:android
```

> Remember to run `npm run cap:sync` (without `CAPACITOR_SERVER_URL`) before creating a production Archive / AAB so the bundle points back to `https://lfgplaces.com`!
