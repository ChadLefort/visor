import Foundation

public enum VoiceRole: String, Sendable {
  case reply, listen
}

public struct VoiceRoles: Equatable, Sendable {
  public static let none = VoiceRoles(roles: [:], reply: nil)

  public let roles: [String: VoiceRole]
  public let reply: String?

  private init(roles: [String: VoiceRole], reply: String?) {
    self.roles = roles
    self.reply = reply
  }

  public init(_ messages: [Message], settled: Bool) {
    var roles: [String: VoiceRole] = [:]
    var reply: String?
    var spoken = false
    var last: String?

    func answer() {
      guard spoken, let last else { return }

      roles[last] = .reply
      reply = last
    }

    for message in messages where !message.isReport {
      if message.role == .user {
        answer()
        spoken = VoiceNote(message.text) != nil
        last = nil
      } else if message.role == .assistant, !message.failed,
        !message.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
      {
        roles[message.id] = .listen
        last = message.id
      }
    }

    if settled { answer() }

    self.init(roles: roles, reply: reply)
  }

  public subscript(id: String) -> VoiceRole? { roles[id] }
}
