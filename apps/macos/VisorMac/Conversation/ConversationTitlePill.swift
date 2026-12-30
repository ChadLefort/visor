import SwiftUI
import VisorKit

struct ConversationTitlePill: View {
  let title: String
  let subtitle: String
  let project: Project?
  let vm: String?
  let working: Bool
  let staged: Bool
  let todos: [ConversationTodo]
  let open: Bool
  let shortcut: String?
  let toggle: () -> Void
  @Environment(\.paneModel) private var pane
  @Environment(DrawerWidths.self) private var drawers
  @State private var hovering = false

  private var done: Int { todos.filter(\.done).count }

  private var titleWidth: CGFloat {
    let room = drawers.window - 1100 - (staged ? 80 : 0) - (todos.isEmpty ? 0 : 80)

    return min(360, max(150, room))
  }

  private var tip: String {
    guard let shortcut else { return "Toggle checklist" }

    return "Toggle checklist (\(shortcut))"
  }

  var body: some View {
    Button(action: toggle) {
      if pane != nil {
        compactLabel
      } else {
        toolbarLabel
      }
    }
    .buttonStyle(.plain)
    .onHover { hovering = $0 }
    .animation(DeskMotion.hover, value: hovering)
    .animation(DeskMotion.hover, value: open)
    .help(tip)
    .accessibilityLabel(accessibilityText)
    .accessibilityValue(open ? "Shown" : "Folded")
  }

  private var toolbarLabel: some View {
    HStack(spacing: Space.sm) {
      VStack(alignment: .leading, spacing: 2) {
        Text(title)
          .font(.desk(.reading, weight: .semibold))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .truncationMode(.tail)

        if working || !subtitle.isEmpty || project != nil || vm != nil {
          HStack(spacing: 5) {
            if working { LoadingRing(size: .mini, calm: true) }

            if !subtitle.isEmpty {
              Text(subtitle)
                .font(.mono(.caption))
                .foregroundStyle(working ? Palette.accent : Palette.dim)
                .lineLimit(1)
            }

            if let project {
              if !subtitle.isEmpty { Text(verbatim: "·").font(.mono(.caption)).foregroundStyle(Palette.dim) }

              ProjectLabel(project: project, iconSize: 12, font: .mono(.caption), color: Palette.dim)
            }

            VmMark(vm: vm)
          }
        }
      }
      .frame(maxWidth: titleWidth, alignment: .leading)

      if !todos.isEmpty { progressBadge }

      Image(systemName: open ? "chevron.up" : "chevron.down")
        .font(.system(size: 11, weight: .semibold))
        .foregroundStyle(Palette.muted)
    }
    .padding(.leading, Space.lg)
    .padding(.trailing, Space.md)
    .frame(height: 46)
    .background {
      if open {
        Capsule().fill(Palette.panel)
          .overlay { Capsule().strokeBorder(Palette.border) }
      } else {
        Capsule().fill(Palette.text.opacity(hovering ? 0.06 : 0))
          .overlay { Capsule().strokeBorder(Palette.text.opacity(hovering ? 0.1 : 0)) }
      }
    }
    .contentShape(.capsule)
  }

  private var compactLabel: some View {
    HStack(spacing: 6) {
      if !todos.isEmpty {
        ChecklistProgressRing(done: done, total: todos.count)
        Text("\(done)/\(todos.count)")
          .font(.mono(.caption, weight: .medium))
          .foregroundStyle(Palette.text)
          .monospacedDigit()
      } else {
        Image(systemName: "checklist")
          .font(.system(size: 12))
          .foregroundStyle(Palette.muted)
        Text("Checklist")
          .font(.desk(.body, weight: .medium))
          .foregroundStyle(Palette.text)
      }

      Image(systemName: open ? "chevron.up" : "chevron.down")
        .font(.system(size: 10, weight: .semibold))
        .foregroundStyle(Palette.muted)
    }
    .boardChip(open: open)
  }

  private var progressBadge: some View {
    HStack(spacing: 6) {
      ChecklistProgressRing(done: done, total: todos.count)
      Text("\(done)/\(todos.count)")
        .font(.mono(.caption, weight: .medium))
        .foregroundStyle(Palette.muted)
        .monospacedDigit()
    }
    .padding(.leading, 5)
    .padding(.trailing, 8)
    .padding(.vertical, 4)
    .background(Palette.panelDark, in: .capsule)
    .fixedSize()
  }

  private var accessibilityText: String {
    let progress = todos.isEmpty ? nil : "\(done) of \(todos.count) checklist items done"

    let runsIn = vm.map { "\(VmWords.shared.runsIn) \(RunsIn.label($0))" }

    return [title, subtitle.isEmpty ? nil : subtitle, project?.name, runsIn, progress].compactMap(\.self)
      .joined(separator: ", ")
  }
}

private struct ChecklistProgressRing: View {
  let done: Int
  let total: Int

  private var share: Double {
    guard total > 0 else { return 0 }

    return min(max(Double(done) / Double(total), 0), 1)
  }

  var body: some View {
    ZStack {
      Circle().stroke(Palette.border, lineWidth: 2.2)
      Circle()
        .trim(from: 0, to: share)
        .stroke(Palette.accent, style: StrokeStyle(lineWidth: 2.2, lineCap: .round))
        .rotationEffect(.degrees(-90))
        .animation(DeskMotion.enter, value: share)
    }
    .frame(width: 14, height: 14)
    .padding(1)
    .accessibilityHidden(true)
  }
}
