import SwiftUI
import Testing
import VisorKit
import WidgetKit

@testable import Visor

extension Snapshots {
  @Test(arguments: [WidgetFamily.systemSmall, .systemMedium, .systemLarge])
  func needsYouWidget(family: WidgetFamily) throws {
    try assertLook(
      widgetFrame(NeedsYouWidgetView(snapshot: .preview, family: family), family: family),
      named: family.snapshotName, screen: false)
  }

  @Test(arguments: ["small", "single", "many"])
  func workingWidget(layout: String) throws {
    let family: WidgetFamily = layout == "small" ? .systemSmall : .systemMedium
    let snapshot = layout == "many" ? Self.manyRunning : .preview

    try assertLook(
      widgetFrame(WorkingWidgetView(snapshot: snapshot, family: family), family: family),
      named: layout, screen: false)
  }

  @Test(arguments: [WidgetFamily.systemSmall, .systemMedium])
  func askVisorWidget(family: WidgetFamily) throws {
    try assertLook(
      widgetFrame(AskVisorWidgetView(snapshot: .preview, family: family), family: family),
      named: family.snapshotName, screen: false)
  }

  private static var manyRunning: WidgetSnapshot {
    let now = Date.now.timeIntervalSince1970

    return WidgetSnapshot(
      needs: [],
      needCount: 0,
      running: [
        WidgetSnapshot.Running(
          run: RunsActivity.Run(
            key: "TEST-428", title: "Fix the login loop", stage: "Implement", stageIndex: 3, stageCount: 8,
            status: .running, startedAt: now - 724),
          detail: "Running bun test src/login"),
        WidgetSnapshot.Running(
          run: RunsActivity.Run(
            key: "TEST-431", title: "Chamber board on phones", stage: "Validate", stageIndex: 4, stageCount: 8,
            status: .running, startedAt: now - 221),
          detail: "Validate"),
        WidgetSnapshot.Running(
          run: RunsActivity.Run(
            key: "chat-7f3a", title: "Turret calibration notes", stage: "Working", stageIndex: 0, stageCount: 1,
            status: .running, startedAt: now - 40, chat: true),
          detail: "Working"),
      ],
      runningCount: 4
    )
  }

  private func widgetFrame(_ content: some View, family: WidgetFamily) -> some View {
    let size: CGSize =
      switch family {
      case .systemSmall: CGSize(width: 170, height: 170)
      case .systemLarge: CGSize(width: 360, height: 376)
      default: CGSize(width: 360, height: 170)
      }

    return
      content
      .padding(16)
      .frame(width: size.width, height: size.height)
      .background(Palette.bg, in: .rect(cornerRadius: 24))
      .overlay(RoundedRectangle(cornerRadius: 24).stroke(Palette.borderSubtle, lineWidth: 1))
      .padding(12)
  }
}

extension WidgetFamily {
  fileprivate var snapshotName: String {
    switch self {
    case .systemSmall: "small"
    case .systemMedium: "medium"
    case .systemLarge: "large"
    default: "\(self)"
    }
  }
}
