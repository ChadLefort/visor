import CoreAudio
import Foundation

nonisolated enum Microphones {
  struct Microphone: Identifiable, Hashable {
    let id: String
    let name: String
  }

  private static let chosenKey = "talkMicrophone"

  static var chosen: String? {
    get { UserDefaults.standard.string(forKey: chosenKey) }
    set { UserDefaults.standard.set(newValue, forKey: chosenKey) }
  }

  static var chosenDevice: AudioDeviceID? {
    guard let uid = chosen else { return nil }

    return devices().first { $0.uid == uid }?.id
  }

  static var all: [Microphone] {
    devices().map { Microphone(id: $0.uid, name: $0.name) }
  }

  static var current: String {
    if let uid = chosen, let picked = devices().first(where: { $0.uid == uid }) { return picked.name }

    var id = AudioDeviceID(0)
    var size = UInt32(MemoryLayout<AudioDeviceID>.size)
    var address = AudioObjectPropertyAddress(
      mSelector: kAudioHardwarePropertyDefaultInputDevice, mScope: kAudioObjectPropertyScopeGlobal,
      mElement: kAudioObjectPropertyElementMain)

    guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &id) == noErr
    else { return "Default microphone" }

    return string(kAudioObjectPropertyName, of: id) ?? "Default microphone"
  }

  private static func devices() -> [(id: AudioDeviceID, uid: String, name: String)] {
    var address = AudioObjectPropertyAddress(
      mSelector: kAudioHardwarePropertyDevices, mScope: kAudioObjectPropertyScopeGlobal,
      mElement: kAudioObjectPropertyElementMain)
    var size = UInt32(0)
    let system = AudioObjectID(kAudioObjectSystemObject)

    guard AudioObjectGetPropertyDataSize(system, &address, 0, nil, &size) == noErr else { return [] }

    var ids = [AudioDeviceID](repeating: 0, count: Int(size) / MemoryLayout<AudioDeviceID>.size)

    guard AudioObjectGetPropertyData(system, &address, 0, nil, &size, &ids) == noErr else { return [] }

    return ids.compactMap { id in
      guard hasInput(id), let uid = string(kAudioDevicePropertyDeviceUID, of: id),
        let name = string(kAudioObjectPropertyName, of: id)
      else { return nil }

      return (id, uid, name)
    }
  }

  private static func hasInput(_ id: AudioDeviceID) -> Bool {
    var address = AudioObjectPropertyAddress(
      mSelector: kAudioDevicePropertyStreams, mScope: kAudioDevicePropertyScopeInput,
      mElement: kAudioObjectPropertyElementMain)
    var size = UInt32(0)

    return AudioObjectGetPropertyDataSize(id, &address, 0, nil, &size) == noErr && size > 0
  }

  private static func string(_ selector: AudioObjectPropertySelector, of id: AudioObjectID) -> String? {
    var address = AudioObjectPropertyAddress(
      mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var value: Unmanaged<CFString>?
    var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)

    guard AudioObjectGetPropertyData(id, &address, 0, nil, &size, &value) == noErr, let value else { return nil }

    return value.takeRetainedValue() as String
  }
}
