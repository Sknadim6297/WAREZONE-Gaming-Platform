import './utils/silenceExpoGoLogs';
import 'react-native-gesture-handler';
import 'react-native-reanimated';
import { Platform, UIManager } from 'react-native';
import Constants from 'expo-constants';
import { enableFreeze, enableScreens } from 'react-native-screens';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { registerRootComponent } from 'expo';

import { BRAND_COLORS } from './constants/branding';

// Prefer JS screens unless BOTH RNSScreen + RNSScreenContainer are linked.
// Missing either → "View config not found for component RNSScreenContainer".
const isExpoGo =
  Constants.appOwnership === 'expo' ||
  Constants.executionEnvironment === 'storeClient';
const viewConfig = (name) => {
  try {
    return (
      typeof UIManager.getViewManagerConfig === 'function' &&
      !!UIManager.getViewManagerConfig(name)
    );
  } catch {
    return false;
  }
};
const hasNativeScreens =
  Platform.OS !== 'web' &&
  viewConfig('RNSScreen') &&
  viewConfig('RNSScreenContainer');

if (Platform.OS === 'web' || isExpoGo || !hasNativeScreens) {
  enableScreens(false);
  enableFreeze(false);
} else {
  enableScreens(true);
}

// Import App only after screens flags are set (still after static imports resolve).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const App = require('./App').default;

// Run before React mounts so the window matches the splash/loading screen.
SplashScreen.preventAutoHideAsync().catch(() => {});
// setOptions is unsupported in Expo Go — skip to avoid the console warning
if (!isExpoGo) {
  try {
    SplashScreen.setOptions({ fade: true, duration: 280 });
  } catch (_) {
    /* Expo Go / older SDKs */
  }
}
SystemUI.setBackgroundColorAsync(BRAND_COLORS.background).catch(() => {});

registerRootComponent(App);
