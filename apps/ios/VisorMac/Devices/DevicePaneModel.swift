import Observation
import VisorKit

@Observable
final class DevicePaneModel {
  var conversation: String?
  var deviceId: String?
  var deviceName: String?

  init(conversation: String? = nil, deviceId: String? = nil) {
    self.conversation = conversation
    self.deviceId = deviceId
  }

  var stored: PaneContent { .device(conversation: conversation, deviceId: deviceId) }

  func detachConversation() { conversation = nil }
}
