package com.visor.frame

import android.app.admin.DeviceAdminReceiver

/**
 * The component `adb shell dpm set-device-owner com.visor.frame/.FrameAdmin` names. It asks for no
 * policies and does nothing itself: as the device owner, the app's own updates install without the
 * owner's tap (see README.md). Without that command it's inert.
 */
class FrameAdmin : DeviceAdminReceiver()
