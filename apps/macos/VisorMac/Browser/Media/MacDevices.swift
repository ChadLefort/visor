import AVFoundation
import VisorKit

enum MacDevices {
  #if DEBUG
    // oxlint-disable-next-line visor/comments -- a test that reaches the real devices makes macOS ask for them
    /// What a test has macOS refuse, while pages get Chromium's made-up devices and macOS is never asked.
    static var fakeRefusals: Set<PageDevice>? = UserDefaults.standard.bool(forKey: "VisorFakeMedia") ? [] : nil

    static var areFake: Bool { fakeRefusals != nil }
  #else
    static let areFake = false
  #endif

  static func refused(askingFor devices: Set<PageDevice>) async -> Set<PageDevice> {
    #if DEBUG
      if let fakeRefusals { return devices.intersection(fakeRefusals) }
    #endif

    var refused: Set<PageDevice> = []

    for device in PageDevice.allCases where devices.contains(device) {
      if await !AVCaptureDevice.requestAccess(for: device.kind) { refused.insert(device) }
    }

    return refused
  }
}

extension PageDevice {
  fileprivate var kind: AVMediaType {
    switch self {
    case .camera: .video
    case .microphone: .audio
    }
  }

  var name: String {
    switch self {
    case .camera: "Camera"
    case .microphone: "Microphone"
    }
  }

  var symbol: String {
    switch self {
    case .camera: "video.fill"
    case .microphone: "mic.fill"
    }
  }

  var systemSettings: URL? {
    URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_\(name)")
  }
}
