# WAREZONE — Cross-Platform Gaming Platform

WAREZONE is a cross-platform gaming application developed using React Native, Expo, and JavaScript. The project includes an Android application, a Progressive Web App (PWA), a responsive website, and backend integration.

The platform is designed to provide a consistent experience across supported mobile and web environments.

## Key Features

- **Cross-Platform Application:** React Native and Expo-based application architecture.
- **Android Application:** Installable Android APK.
- **Progressive Web App:** Browser-based experience with PWA support.
- **Responsive Website:** Web interface for supported devices.
- **Backend Integration:** Dedicated backend and application service layer.
- **APK Distribution:** Website-based Android application download.
- **Modular Architecture:** Organized screens, components, hooks, context, services, and utilities.

## Technology Stack

- **Mobile:** React Native, Expo
- **Frontend:** JavaScript, HTML, CSS
- **Web:** Progressive Web App (PWA)
- **Backend:** Dedicated backend services
- **Android Build:** Expo Application Services (EAS)
- **Deployment:** Render configuration

## Project Structure

- `screens/` — Application screens
- `components/` — Reusable UI components
- `context/` — Shared application state
- `hooks/` — Custom React hooks
- `services/` — Application services
- `backend/` — Backend implementation
- `website/` — Website implementation
- `download-site/` — Application download website
- `assets/` — Images and other static resources

## Version

Latest version indicated by the repository: **v1.0.6**

## Project Status

Under active development. The repository includes Android APK distribution, PWA support, and website-related release work.

## Native development

Use the development client for native testing so its iOS and Android binaries include the project's installed native modules (including `react-native-screens`):

```sh
npx eas-cli build --profile development --platform ios
npx expo start --dev-client --lan
```

Install the EAS build on the iPhone before starting Metro. Physical iOS installation requires an Apple Developer account and device provisioning. Expo Go is not a substitute for this project-specific native runtime.

During local mobile development, a configured loopback API URL (`localhost` or `127.0.0.1`) is resolved to the Expo dev server's LAN host when available. Put both devices on the same Wi-Fi and run the backend on port `5000`; use the public HTTPS API URL in `EXPO_PUBLIC_API_URL` when testing over cellular. Production API configuration is unchanged.

## Security

Keep environment variables, API credentials, signing keys, and sensitive backend configuration out of version control.

## License

All rights reserved unless a separate license is provided.
