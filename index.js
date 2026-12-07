import './utils/silenceExpoGoLogs';
import 'react-native-gesture-handler';
import 'react-native-reanimated';
import * as ReactNativeScreens from 'react-native-screens';
import { Platform, UIManager } from 'react-native';
import Constants from 'expo-constants';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { registerRootComponent } from 'expo';

import App from './App';
import { BRAND_COLORS } from './constants/branding';

if (__DEV__) {
  const hasScreenContainerConfig =
    typeof UIManager.hasViewManagerConfig === 'function'
      ? UIManager.hasViewManagerConfig('RNSScreenContainer')
      : null;
  console.info('[Native Screens Runtime]', {
    executionEnvironment: Constants.executionEnvironment,
    appOwnership: Constants.appOwnership,
    expoVersion: Constants.expoVersion,
    sdkVersion: Constants.expoConfig?.sdkVersion,
    reactNativeVersion: Platform.constants.reactNativeVersion,
    screensEnabled: ReactNativeScreens.screensEnabled(),
    hasRNSScreenContainer: hasScreenContainerConfig,
    stackDetachInactiveScreens: Platform.OS !== 'web',
  });
}

// Run before React mounts so the window matches the splash/loading screen.
SplashScreen.preventAutoHideAsync().catch(() => {});
// setOptions is unsupported in Expo Go — skip to avoid the console warning
if (Constants.appOwnership !== 'expo') {
  try {
    SplashScreen.setOptions({ fade: true, duration: 280 });
  } catch (_) {
    /* Expo Go / older SDKs */
  }
}
SystemUI.setBackgroundColorAsync(BRAND_COLORS.background).catch(() => {});

registerRootComponent(App);
