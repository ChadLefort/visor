import SwiftUI
import VisorKit

/// What stands for a mention, in the @ menu and at the front of its chip.
struct MentionMark: View {
  let mention: Mention
  var inMenu = false

  var body: some View {
    switch mention {
    case .instance(let member), .remoteChat(_, on: let member): InstanceBadge(instance: member, size: 20)
    case .model(let model, _): ProviderMark(provider: model.provider, size: inMenu ? 16 : 14)
    case .agent(let agent): SubagentIcon(icon: agent.icon, role: agent.role, color: agent.color, size: 16)
    case .definition(let definition): SubagentIcon(icon: definition.icon, role: nil, color: definition.color, size: 16)
    case .newAgent: SubagentIcon(icon: nil, role: nil, color: nil, size: 16)
    case .file(let path): FileTypeIcon(path: path, size: 16)
    case .workflow: symbol("arrow.triangle.branch")
    case .council: symbol("person.2")
    case .chat: symbol("bubble.left")
    }
  }

  private func symbol(_ name: String) -> some View {
    Image(systemName: name).font(inMenu ? .body : .system(size: 13))
      .foregroundStyle(inMenu ? Palette.blue : Palette.text)
  }
}

struct MentionStatusMark: View {
  let status: String

  var body: some View {
    Image(systemName: symbol).font(.system(size: 13)).foregroundStyle(Palette.muted)
  }

  private var symbol: String {
    switch status {
    case "reported": "checkmark.circle"
    case "blocked": "pause.circle"
    default: "circle"
    }
  }
}
