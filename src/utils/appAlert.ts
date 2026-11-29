import { Alert, AlertButton, Platform } from 'react-native';

/**
 * Cross-platform alert helper.
 * React Native Web's Alert.alert is a no-op, so on web we bridge to
 * window.confirm / window.alert and invoke the matching button callback.
 */
export const showAppAlert = (
  title: string,
  message?: string,
  buttons?: AlertButton[]
): void => {
  if (Platform.OS !== 'web') {
    Alert.alert(title, message, buttons);
    return;
  }

  if (typeof window === 'undefined') {
    return;
  }

  const text = message ? `${title}\n\n${message}` : title;
  const actionButtons = (buttons || []).filter((b) => b.style !== 'cancel');
  const cancelButton = (buttons || []).find((b) => b.style === 'cancel');

  if (actionButtons.length > 0 && cancelButton) {
    const confirmed = window.confirm(text);
    if (confirmed) {
      actionButtons[0]?.onPress?.();
    } else {
      cancelButton.onPress?.();
    }
    return;
  }

  window.alert(text);
  if (actionButtons.length === 1) {
    actionButtons[0]?.onPress?.();
  }
};
