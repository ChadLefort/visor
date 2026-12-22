import SwiftUI
import VisorKit

struct RexPickerGroup: Identifiable {
  struct SessionGroup: Identifiable {
    struct WindowEntry: Identifiable {
      let entry: PanePickerEntry
      let window: RexSessions.Window
      let name: String

      var id: String { entry.id }
    }

    let session: RexSessions.Session
    let windows: [WindowEntry]

    var id: String { session.id }
  }

  let machine: MacRexMachine
  let sessions: [SessionGroup]

  var id: String { machine.id }

  var entries: [PanePickerEntry] { sessions.flatMap { $0.windows.map(\.entry) } }
}

struct PanePickerRexSection: View {
  let groups: [RexPickerGroup]
  let query: String
  let results: PaletteResults
  let selected: String?
  @Binding var hovered: String?
  let creating: String?
  let open: (PanePickerEntry) -> Void
  let newSession: (MacRexMachine) -> Void
  let newWindow: (MacRexMachine, RexSessions.Session) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 8) {
        Text("REX")
          .font(.system(size: 11.5, weight: .semibold))
          .tracking(0.46)
          .foregroundStyle(Palette.dim)
          .accessibilityAddTraits(.isHeader)

        Spacer(minLength: 8)

        if query.isEmpty {
          Text("type rex to filter")
            .font(.mono(11))
            .foregroundStyle(Palette.dim)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(Palette.text.opacity(0.06), in: RoundedRectangle(cornerRadius: 5, style: .continuous))
        }
      }
      .padding(.horizontal, 18)

      VStack(alignment: .leading, spacing: 0) {
        ForEach(groups) { group in
          machineRow(group.machine)

          ForEach(group.sessions) { sessionGroup in
            sessionRow(group.machine, sessionGroup.session)

            ForEach(sessionGroup.windows) { item in
              Button {
                open(item.entry)
              } label: {
                RexWindowPickerRow(
                  window: item.window, title: results.lit(item.name),
                  lit: item.id == selected || item.id == hovered)
              }
              .buttonStyle(.plain)
              .onHover { hovered = $0 ? item.id : hovered == item.id ? nil : hovered }
              .id(item.id)
            }
          }
        }
      }
      .padding(.horizontal, 10)
      .padding(.vertical, 2)
    }
  }

  private func machineRow(_ machine: MacRexMachine) -> some View {
    let busyID = "session:\(machine.id)"

    return HStack(spacing: 6) {
      Image(systemName: "terminal")
        .font(.system(size: 12.5, weight: .medium))
        .foregroundStyle(Palette.dim)
        .accessibilityHidden(true)

      Text(machine.name)
        .font(.system(size: 12, weight: .medium))
        .foregroundStyle(Palette.dim)
        .lineLimit(1)

      Spacer(minLength: 8)

      RexPickerAddButton(title: "New session", busy: creating == busyID, disabled: creating != nil) {
        newSession(machine)
      }
    }
    .padding(.top, 8)
    .padding(.bottom, 2)
    .padding(.horizontal, 10)
  }

  private func sessionRow(_ machine: MacRexMachine, _ session: RexSessions.Session) -> some View {
    let busyID = "window:\(machine.id):\(session.id)"

    return HStack(spacing: 8) {
      Text(session.name)
        .font(.system(size: 13, weight: .semibold))
        .foregroundStyle(Palette.text)
        .lineLimit(1)

      Spacer(minLength: 8)

      RexPickerAddButton(title: "New window", busy: creating == busyID, disabled: creating != nil) {
        newWindow(machine, session)
      }
    }
    .padding(.leading, 30)
    .padding(.trailing, 10)
    .frame(height: 30)
  }
}

private struct RexPickerAddButton: View {
  let title: String
  let busy: Bool
  let disabled: Bool
  let action: () -> Void
  @State private var hovered = false

  var body: some View {
    Button(action: action) {
      Group {
        if busy {
          LoadingRing(size: .small)
        } else {
          Image(systemName: "plus")
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(hovered && !disabled ? Palette.text : Palette.muted)
        }
      }
      .frame(width: 26, height: 26)
      .background(Palette.text.opacity(hovered && !disabled ? 0.08 : 0), in: Circle())
      .contentShape(Circle())
    }
    .buttonStyle(.plain)
    .disabled(disabled)
    .opacity(disabled && !busy ? 0.45 : 1)
    .onHover { hovered = $0 }
    .animation(DeskMotion.hover, value: hovered)
    .hint(title)
  }
}

private struct RexWindowPickerRow: View {
  let window: RexSessions.Window
  let title: AttributedString
  let lit: Bool

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
    let programs = Array(window.runningPrograms.prefix(3))

    HStack(spacing: 10) {
      RexSplitThumbnail(window: window).frame(width: 30, height: 20)

      Text(title)
        .font(.system(size: 13.5))
        .foregroundStyle(Palette.text)
        .frame(minWidth: 60, maxWidth: .infinity, alignment: .leading)

      if !programs.isEmpty {
        HStack(spacing: 4) {
          ForEach(programs, id: \.self) { RexProgramBadge(program: $0) }
        }
        .fixedSize()
      }

      Text(window.paneCount)
        .font(.system(size: 12.5))
        .foregroundStyle(Palette.dim)
        .frame(minWidth: 56, alignment: .trailing)
        .fixedSize()
    }
    .lineLimit(1)
    .padding(.leading, 30)
    .padding(.trailing, 10)
    .frame(height: PanePickerRow.height)
    .background(Palette.text.opacity(lit ? 0.06 : 0), in: shape)
    .contentShape(shape)
    .animation(DeskMotion.hover, value: lit)
    .accessibilityElement(children: .combine)
  }
}

private struct RexSplitThumbnail: View {
  let window: RexSessions.Window

  var body: some View {
    Canvas { context, size in
      let room = CGRect(origin: .zero, size: size).insetBy(dx: 1, dy: 1)
      let frames = window.resolvedFrames(in: room, gap: 1.5)

      for pane in window.stacked {
        guard let rect = frames[pane.id], rect.width > 1, rect.height > 1 else { continue }

        let shape = Path(roundedRect: rect, cornerRadius: 2, style: .continuous)

        context.fill(shape, with: .color(Palette.text.opacity(0.06)))
        context.stroke(shape, with: .color(Palette.dim), lineWidth: 1)
      }
    }
    .accessibilityHidden(true)
  }
}

private struct RexProgramBadge: View {
  let program: String

  var body: some View {
    let tint = Self.tint(for: program)

    Text(program)
      .font(.mono(11, weight: .medium))
      .foregroundStyle(tint)
      .padding(.horizontal, 6)
      .frame(height: 18)
      .background(tint.opacity(0.14), in: Capsule())
  }

  private static func tint(for program: String) -> Color {
    switch program.lowercased() {
    case "claude", "codex", "opencode", "amp": Palette.orange
    case "bun", "bunx", "node", "npm", "pnpm", "yarn", "deno": Palette.accent
    case "nvim", "vim", "vi", "hx", "helix", "emacs": Palette.green
    case "docker", "lazydocker", "kubectl", "k9s", "ssh": Palette.blue
    case "gemini", "pi", "python", "python3", "cargo", "go": Palette.purple
    default: Palette.muted
    }
  }
}
