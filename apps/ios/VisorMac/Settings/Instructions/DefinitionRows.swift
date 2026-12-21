import SwiftUI
import VisorKit

extension DefinitionKind {
  var noun: String { rawValue }
  var title: String { self == .subagent ? "Subagents" : "Councils" }
  var symbol: String { self == .subagent ? "cpu" : "person.3" }

  var placeholder: String {
    self == .subagent
      ? "Front matter between --- lines, then the subagent's prompt."
      : "Front matter with a bestOfN block between --- lines, then the shared task."
  }

  var about: String {
    self == .subagent
      ? "A helper with its own prompt and model. Agents hand it work when its description fits."
      : "Gives one task to several agents at once and keeps the best answer."
  }

  var mention: String {
    self == .subagent
      ? "Conversations mention it by this name." : "Conversations mention it as @council: and this name."
  }

  func directoryLabel(scope: String, folder: String) -> String {
    switch (self, scope == "project", folder == "visor") {
    case (.subagent, false, true): "Profile directory"
    case (.subagent, false, false): "Agents directory"
    case (.subagent, true, true): ".visor/agents"
    case (.subagent, true, false): ".pi/agents"
    case (.council, false, true): "Profile directory"
    case (.council, false, false): "Pi prompts"
    case (.council, true, true): ".visor/councils"
    case (.council, true, false): ".pi/prompts"
    }
  }

  func toneColor(for color: String?) -> Color {
    Palette.named(StageAgent.tone(self == .subagent ? color : nil))
  }
}

struct DefinitionGlyph: View {
  let kind: DefinitionKind
  let icon: String?
  let color: String?
  var size: CGFloat = 14

  var body: some View {
    if kind == .subagent {
      SubagentIcon(icon: icon, role: nil, color: color, size: size)
    } else {
      Image(systemName: kind.symbol)
        .font(.system(size: size * 0.9, weight: .medium))
        .foregroundStyle(kind.toneColor(for: nil))
        .accessibilityHidden(true)
    }
  }
}

struct InstructionsFileRow: View {
  let symbol: String
  let name: String
  let detail: String

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      HStack(spacing: Space.xs) {
        Image(systemName: symbol)
          .font(.system(size: 13.5))
          .foregroundStyle(Palette.muted)
        Text(name)
          .font(.system(size: 13.5, weight: .medium))
          .foregroundStyle(Palette.text)
      }

      Text(detail)
        .font(.system(size: 12))
        .foregroundStyle(Palette.muted)
    }
    .lineLimit(1)
    .truncationMode(.tail)
    .padding(.horizontal, Space.xs)
    .padding(.vertical, Space.xs)
  }
}

struct DefinitionRow: View {
  let kind: DefinitionKind
  let file: DefinitionFile

  var body: some View {
    HStack(alignment: .center, spacing: Space.xs) {
      VStack(alignment: .leading, spacing: 2) {
        HStack(spacing: Space.xs) {
          DefinitionGlyph(kind: kind, icon: file.look?.icon, color: file.look?.color, size: 14)

          Text(file.name)
            .font(.system(size: 13.5, weight: .medium))
            .foregroundStyle(file.replaced == true ? Palette.muted : kind.toneColor(for: file.look?.color))
            .strikethrough(file.replaced == true)
        }

        Text(kind.directoryLabel(scope: file.scope, folder: file.folder))
          .font(.system(size: 12))
          .foregroundStyle(Palette.muted)
      }
      .lineLimit(1)
      .truncationMode(.tail)

      Spacer(minLength: 0)

      if let badge {
        Text(badge.label)
          .font(.system(size: 11, weight: .medium))
          .foregroundStyle(badge.danger ? Palette.red : Palette.muted)
          .padding(.horizontal, 6)
          .padding(.vertical, 2)
          .background(
            (badge.danger ? Palette.red : Palette.text).opacity(badge.danger ? 0.14 : 0.08),
            in: .capsule
          )
      }
    }
    .padding(.horizontal, Space.xs)
    .padding(.vertical, Space.xs)
    .opacity(file.off || file.replaced == true ? 0.65 : 1)
    .help(file.error ?? file.look?.description ?? file.name)
  }

  private var badge: (label: String, danger: Bool)? {
    if file.error != nil { return ("Has a mistake", true) }

    if file.replaced == true { return ("Replaced", false) }

    if file.off { return ("Off", false) }

    if file.replaces == true { return ("Replaces", false) }

    return nil
  }
}

struct DefinitionEmpty: View {
  let kind: DefinitionKind
  let inProject: Bool

  var body: some View {
    Text(inProject ? "None of its own yet." : "None yet.")
      .font(.system(size: 12.5))
      .foregroundStyle(Palette.muted)
      .padding(.horizontal, Space.xs)
      .padding(.vertical, Space.xxs)
  }
}
