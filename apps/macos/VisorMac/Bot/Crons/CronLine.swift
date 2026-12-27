import SwiftUI
import VisorKit

struct CronLines<Content: View>: View {
  private static var wide: CGFloat { 940 }

  @ViewBuilder let content: Content
  @State private var width: CGFloat = 0

  var body: some View {
    VStack(spacing: 0) {
      Group(subviews: content) { lines in
        ForEach(lines) { line in line.cardHairline(line.id != lines.first?.id) }
      }
    }
    .boardCard()
    .environment(\.cronsWide, width >= Self.wide)
    .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
  }
}

extension EnvironmentValues {
  @Entry fileprivate var cronsWide = false
}

struct CronLineShell<Name: View, Runs: View, Actions: View>: View {
  @Environment(\.cronsWide) private var wide
  let title: String
  let prompt: String?
  @Binding var enabled: Bool
  let when: String
  let next: String
  @ViewBuilder let name: Name
  @ViewBuilder let runs: Runs
  @ViewBuilder let actions: Actions

  var body: some View {
    HStack(spacing: Space.lg) {
      Toggle("Run \(title) on schedule", isOn: $enabled).labelsHidden().toggleStyle(BoardSwitchStyle())

      VStack(alignment: .leading, spacing: 3) {
        HStack(spacing: Space.xs) { name }
          .font(.desk(.row, weight: .medium)).foregroundStyle(enabled ? Palette.text : Palette.muted)

        if let prompt, !prompt.isEmpty {
          Text(Self.plain(prompt)).font(.desk(.body)).foregroundStyle(Palette.muted)
        }

        if !wide { Text("\(when) · \(next)").font(.desk(.body)).foregroundStyle(Palette.dim) }
      }
      .lineLimit(1)
      .frame(maxWidth: .infinity, alignment: .leading)

      if wide {
        Text(when).foregroundStyle(enabled ? Palette.text : Palette.dim).frame(width: 156, alignment: .leading)
        Text(next).foregroundStyle(Palette.muted).frame(width: 130, alignment: .leading)
        VStack(alignment: .leading, spacing: Space.xxs) { runs }.frame(width: 118, alignment: .leading)
      }

      HStack(spacing: Space.xxs) { actions }.fixedSize()
    }
    .font(.desk(.body))
    .lineLimit(2)
    .padding(.horizontal, SettingsCard.sides)
    .padding(.vertical, Space.sm)
    .frame(maxWidth: .infinity, minHeight: 76, alignment: .leading)
  }

  private static func plain(_ prompt: String) -> String {
    String(InlineMarkdown.read(prompt).characters).split(whereSeparator: \.isNewline)
      .map { $0.trimmingPrefix(/\s*(#+|[-*>]|\d+\.)\s+/) }
      .filter { !$0.isEmpty }
      .joined(separator: " ")
  }
}

struct CronLine: View {
  private static let shownRuns = 7

  let cron: Cron
  @Binding var enabled: Bool
  let edit: () -> Void
  let details: () -> Void
  let delete: () -> Void

  var body: some View {
    CronLineShell(
      title: cron.title, prompt: cron.prompt, enabled: $enabled, when: cron.scheduleText(),
      next: Self.next(cron, enabled: enabled)
    ) {
      Button(cron.title, action: details).buttonStyle(.plain).pointerStyle(.link)
      ForEach(cron.notes, id: \.self) { CronNoteMark(note: $0) }
    } runs: {
      lastRuns
    } actions: {
      CronRunButton(cron: cron).labelStyle(QuietIconLabel()).buttonStyle(QuietButtonStyle()).hint("Run now")

      Menu {
        CronActions(edit: edit, details: details, delete: delete)
      } label: {
        Image(systemName: "ellipsis").frame(width: 28, height: 28)
      }
      .menuStyle(.button)
      .buttonStyle(QuietButtonStyle())
      .menuIndicator(.hidden)
      .accessibilityLabel("More for \(cron.title)")
    }
    .contextMenu { CronActions(edit: edit, details: details, delete: delete) }
  }

  static func next(_ cron: Cron, enabled: Bool) -> String {
    guard enabled else { return "Off" }

    return cron.nextRunAt.map(time) ?? (cron.runs?.isEmpty == false ? "Done" : "Nothing scheduled")
  }

  private static func time(_ iso: String) -> String {
    guard let date = ISO8601.date(iso) else { return iso }

    let calendar = Calendar.current
    let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: .now), to: calendar.startOfDay(for: date))
    let day =
      switch abs(days.day ?? 0) {
      case 0: "Today"
      case ..<7: date.formatted(.dateTime.weekday(.abbreviated))
      default: date.formatted(.dateTime.month(.abbreviated).day())
      }

    return "\(day), \(date.formatted(date: .omitted, time: .shortened))"
  }

  @ViewBuilder private var lastRuns: some View {
    let shown = Array((cron.runs ?? []).prefix(Self.shownRuns))

    if let last = shown.first {
      HStack(spacing: 3) {
        ForEach(Array(shown.reversed().enumerated()), id: \.offset) { _, run in
          DaySwatch(state: run.mark).frame(width: 12, height: 12)
            .help("\(BotTime.text(run.at)): \(run.error ?? run.label)")
        }
      }
      .accessibilityElement()
      .accessibilityLabel("Last runs: \(shown.map { $0.label.lowercased() }.joined(separator: ", "))")

      Text(Self.time(last.at)).foregroundStyle(Palette.dim)
    } else {
      Text("No runs yet").foregroundStyle(Palette.dim)
    }
  }
}

private struct CronActions: View {
  let edit: () -> Void
  let details: () -> Void
  let delete: () -> Void

  var body: some View {
    Button("Edit", systemImage: "pencil", action: edit)
    Button("Runs and details", systemImage: "list.bullet", action: details)
    Divider()
    Button("Delete", systemImage: "trash", role: .destructive, action: delete)
  }
}

struct CronNoteMark: View {
  let note: CronNote

  var body: some View {
    Group {
      switch note.kind {
      case .project: Image(systemName: "folder")
      case .script: Image(systemName: "doc.text")
      case .discord:
        Image("Brand-Discord").renderingMode(.template).resizable().scaledToFit().frame(width: 14, height: 14)
      case .vm: Image(systemName: "shield")
      }
    }
    .font(.desk(.caption))
    .foregroundStyle(Palette.dim)
    .help(note.text)
    .accessibilityLabel(note.text)
  }
}
